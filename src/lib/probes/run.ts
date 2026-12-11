// Probe execution (GET only, uncredentialed, governed) and the model's selection from the typed probe catalog.
import { NetworkPolicyError } from "../net/transport.ts";
import { LimitError, type RunGovernor } from "../net/governor.ts";
import { excerpt, istTimestamp, redact, safeHeaders } from "../evidence/sanitize.ts";
import type { ProbeCandidate, ProbeObservation } from "../research/types.ts";
import { describeOutcome, summarizeMetadata, visibleText } from "./observe.ts";

const trimSlash = (s: string) => s.replace(/\/+$/, "");

export function confirmIssuer(meta: Record<string, unknown>, issuerUsed: string, officialTexts: string[], documented = false): { issuerStatus: "confirmed" | "unconfirmed"; issuerMatch: "exact" | "trailing-slash" | "mismatch" } {
  const issuer = typeof meta["issuer"] === "string" ? (meta["issuer"] as string) : "";
  const match = issuer === issuerUsed ? "exact" : trimSlash(issuer) === trimSlash(issuerUsed) && issuer !== "" ? "trailing-slash" : "mismatch";
  if (match === "mismatch") return { issuerStatus: "unconfirmed", issuerMatch: match }; // RFC 8414 §3.3: issuer must equal the issuer used
  if (documented) return { issuerStatus: "confirmed", issuerMatch: match };
  const endpoints = [meta["authorization_endpoint"], meta["token_endpoint"]].filter((x): x is string => typeof x === "string");
  const supported = endpoints.some((e) => officialTexts.some((t) => t.includes(e)));
  return { issuerStatus: supported ? "confirmed" : "unconfirmed", issuerMatch: match };
}

export interface RunProbeCtx { gov: RunGovernor; secrets: readonly string[]; officialTexts: string[]; obsId: string }

export async function runProbe(c: ProbeCandidate, ctx: RunProbeCtx): Promise<ProbeObservation> {
  const now = new Date();
  const started = performance.now();
  const isMeta = c.kind === "rfc8414" || c.kind === "oidc" || c.kind === "rfc9728";
  const base = {
    id: ctx.obsId, candidateId: c.id, kind: c.kind, target: c.url, method: "GET" as const, basis: c.basis, documentedIn: c.documentedIn,
    timestampUtc: now.toISOString(), timestampIst: istTimestamp(now), purpose: c.purpose, ...(c.issuer ? { issuer: c.issuer } : {}),
  };
  let inputs: Record<string, string> = {};
  try { inputs = Object.fromEntries(new URL(c.url).searchParams.entries()); } catch { /* reported by transport */ }
  try {
    const res = await ctx.gov.fetch(c.url, { kind: "probe", headers: { accept: "application/json, text/html;q=0.8, */*;q=0.5" } });
    const body = res.body.toString("utf8");
    const ctype = res.headers["content-type"] ?? "";
    const meta = isMeta && (ctype.includes("json") || body.trimStart().startsWith("{")) ? summarizeMetadata(body) : null;
    const text = meta ? JSON.stringify(meta) : visibleText(body);
    const d = describeOutcome(c.kind, res.status, ctype, text, res.finalUrl, meta);
    let issuerStatus: ProbeObservation["issuerStatus"] = c.issuerStatus;
    let extra = "";
    if (isMeta && c.kind !== "rfc9728") {
      let raw: Record<string, unknown> | null = null;
      try { raw = JSON.parse(body) as Record<string, unknown>; } catch { raw = null; }
      if (res.status === 200 && raw && c.issuer) {
        const cf = confirmIssuer(raw, c.issuer, ctx.officialTexts, c.issuerStatus === "documented");
        issuerStatus = cf.issuerStatus;
        extra = cf.issuerStatus === "confirmed" ? ` Issuer ${cf.issuerMatch === "exact" ? "matches" : "matches (trailing slash normalized)"} and is supported by official text or documentation.` : cf.issuerMatch === "mismatch" ? " Issuer in the document does not equal the issuer used: invalid per RFC 8414 §3.3." : " Issuer matches but no official text supports it as the provider's issuer: unconfirmed.";
      } else if (c.issuerStatus === "candidate-origin") issuerStatus = "unconfirmed";
    }
    return {
      ...base, issuerStatus, sanitizedInputs: inputs, elapsedMs: res.elapsedMs, status: res.status,
      responseExcerpt: excerpt(redact(text, ctx.secrets), 500), outcome: `${d.outcome}${extra}`, stoppingPoint: d.stoppingPoint, nextHumanAction: d.nextHumanAction,
      finalUrl: res.finalUrl, redirectChain: res.redirectChain, ...(meta ? { metadata: meta } : {}),
    };
  } catch (e) {
    const reason = e instanceof NetworkPolicyError ? e.reason : e instanceof LimitError ? `limit_${e.code}` : "error";
    void safeHeaders;
    return {
      ...base, issuerStatus: isMeta ? "unconfirmed" : "not_applicable", sanitizedInputs: inputs, elapsedMs: Math.round(performance.now() - started), status: `error:${reason}`,
      responseExcerpt: excerpt(redact(String((e as Error).message), ctx.secrets), 300), outcome: `observed: request failed or was refused (${reason}); nothing inferred about OAuth support`,
      stoppingPoint: "request blocked or failed", nextHumanAction: "Check the documented URL manually in a browser.",
    };
  }
}

/** Re-evaluate metadata observations once more official text is available (probes can finish before discovery does). */
export function reconfirmObservations(observations: ProbeObservation[], officialTexts: string[]): void {
  for (const o of observations) {
    if ((o.kind !== "rfc8414" && o.kind !== "oidc") || o.issuerStatus === "confirmed" || o.issuerStatus === "documented" || !o.metadata || !o.issuer) continue;
    const cf = confirmIssuer(o.metadata as Record<string, unknown>, o.issuer, officialTexts, false);
    if (cf.issuerStatus === "confirmed") o.issuerStatus = "confirmed";
  }
}

/** A developer console and the authorization endpoint show where a person must step in; metadata comes next. */
const KIND_ORDER = ["console", "authorize-dummy", "rfc8414", "oidc", "rfc9728"];

export interface SelectedProbe { candidate: ProbeCandidate; purpose: string }

/**
 * Which offered probes run, decided by code from the catalog code built: all of them when they fit the limits;
 * otherwise one of each kind before a second of any kind, within the per-host limit.
 */
export function selectProbes(offered: ProbeCandidate[], caps: { maxProbes: number; maxPerHost: number }): { selected: SelectedProbe[]; dropped: string[] } {
  const kinds = [...KIND_ORDER, ...new Set(offered.map((c) => c.kind).filter((k) => !KIND_ORDER.includes(k)))];
  const queues = kinds.map((k) => offered.filter((c) => c.kind === k));
  const order: ProbeCandidate[] = [];
  for (let i = 0; queues.some((q) => i < q.length); i++) for (const q of queues) if (q[i]) order.push(q[i]!);
  const perHost = new Map<string, number>();
  const selected: SelectedProbe[] = [];
  const dropped: string[] = [];
  for (const candidate of order) {
    let host = "";
    try { host = new URL(candidate.url).hostname; } catch { /* skip */ }
    if (selected.length >= caps.maxProbes || (perHost.get(host) ?? 0) >= caps.maxPerHost) { dropped.push(candidate.id); continue; }
    perHost.set(host, (perHost.get(host) ?? 0) + 1);
    selected.push({ candidate, purpose: candidate.purpose });
  }
  return { selected, dropped };
}
