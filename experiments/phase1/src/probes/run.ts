// Deterministic probe runner (discovery lane only: GET, no credentials, bounded). The model never selects URLs here.
import fs from "node:fs";
import path from "node:path";
import { DISCOVERY_RULES } from "../net/policy.ts";
import { NetworkPolicyError, transportFetch } from "../net/transport.ts";
import { excerpt, istTimestamp, redact, safeHeaders } from "../evidence/sanitize.ts";
import { sourceIdFor } from "../packet/source.ts";
import { TARGETS, type ProbeKind, type ProbeTarget } from "./targets.ts";

export interface ProbeRecord {
  id: string;
  provider: string;
  kind: ProbeKind;
  target: string;
  method: "GET";
  sanitizedInputs: Record<string, string>;
  timestampUtc: string;
  timestampIst: string;
  elapsedMs: number;
  status: number | string;
  responseExcerpt: string;
  outcome: string;
  stoppingPoint: string;
  nextHumanAction: string;
  evidenceRef: string; // retained documentation source id (+ doc URL)
  skipped?: boolean;
  skipReason?: string;
  finalUrl?: string;
  redirectChain?: string[];
  headers?: Record<string, string>;
  metadata?: Record<string, unknown>;
}

function docEvidence(t: ProbeTarget, packetDir: string): { ok: boolean; ref: string } {
  const id = sourceIdFor(t.docUrl);
  const file = path.join(packetDir, `${id}.json`);
  if (!fs.existsSync(file)) return { ok: false, ref: `${id} (documentation not retained)` };
  const text = (JSON.parse(fs.readFileSync(file, "utf8")) as { text: string }).text;
  return { ok: text.includes(t.docMustContain), ref: `${id} ${t.docUrl}` };
}

function summarizeJson(body: string): Record<string, unknown> | null {
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    const pick = ["issuer", "authorization_endpoint", "token_endpoint", "registration_endpoint", "revocation_endpoint", "jwks_uri", "userinfo_endpoint"];
    const out: Record<string, unknown> = {};
    for (const k of pick) if (k in j) out[k] = j[k];
    for (const k of ["scopes_supported", "response_types_supported", "grant_types_supported", "code_challenge_methods_supported", "token_endpoint_auth_methods_supported"]) if (Array.isArray(j[k])) out[`${k}_count`] = (j[k] as unknown[]).length;
    if (Array.isArray(j["scopes_supported"])) out["scopes_supported_sample"] = (j["scopes_supported"] as string[]).slice(0, 12);
    if ("registration_endpoint" in j) out["registration_endpoint_advertised"] = true;
    out["keys"] = Object.keys(j).slice(0, 40);
    return out;
  } catch { return null; }
}

function classify(t: ProbeTarget, status: number, ctype: string, body: string, finalUrl: string, meta: Record<string, unknown> | null): Pick<ProbeRecord, "outcome" | "stoppingPoint" | "nextHumanAction"> {
  const low = body.toLowerCase();
  if (t.kind === "rfc8414" || t.kind === "oidc" || t.kind === "rfc9728") {
    if (status === 200 && meta) {
      const issuerOk = typeof meta["issuer"] === "string" ? ` issuer=${meta["issuer"]}` : "";
      return { outcome: `observed: metadata document returned (${Object.keys(meta).length} summarized fields).${issuerOk}${meta["registration_endpoint_advertised"] ? " registration_endpoint advertised (not invoked)." : " no registration_endpoint advertised."}`, stoppingPoint: "none for discovery; registration/approval not established by this probe", nextHumanAction: "Use the advertised endpoints for human setup planning; verify scope and approval requirements in official docs." };
    }
    return { outcome: `observed: HTTP ${status} (${ctype || "no content-type"}); no parseable metadata. Absence of metadata is not evidence that OAuth is unsupported.`, stoppingPoint: "no discovery metadata at this documented/derived URL", nextHumanAction: "Rely on provider documentation for endpoints and registration steps." };
  }
  if (t.kind === "authorize-dummy") {
    const hint = low.length === 0 ? "visible text is EMPTY (JavaScript-rendered or blank page: the actual rejection message is not retrievable browser-free)" : /invalid[_ ]client|unknown client|application not found|not found|error 400|bad request|invalid_request/.test(low) ? "visible text reports an error/invalid request" : /sign in|log in|login/.test(low) ? "visible text is a sign-in page (no client validation message shown before sign-in)" : "no recognizable client error text in visible text";
    return { outcome: `observed: HTTP ${status} final=${finalUrl.split("?")[0]}; ${hint}. This proves only this response with a dummy client id; it does not prove registration, approval or a working flow.`, stoppingPoint: "dummy client rejected or routed to sign-in; real client registration is required", nextHumanAction: "Register an application in the provider console (human), then repeat only with that client's public client_id if approved." };
  }
  if (t.kind === "console") {
    const login = /sign in|log in|login|signin|accounts\.google\.com|\/login/.test(`${finalUrl.toLowerCase()} ${low}`);
    return { outcome: `observed: HTTP ${status} final=${finalUrl.split("?")[0]}; ${login ? "stops at a sign-in page" : "content returned without an obvious sign-in prompt"}.`, stoppingPoint: login ? "sign-in required before the developer console is usable" : "console reachable; no authenticated steps attempted", nextHumanAction: "Sign in with the provider test account and create/configure the OAuth application (human)." };
  }
  return { outcome: `observed: HTTP ${status}`, stoppingPoint: "n/a", nextHumanAction: "n/a" };
}

export async function runProbe(t: ProbeTarget, opts: { packetDir: string; secrets: readonly string[] }): Promise<ProbeRecord> {
  const now = new Date();
  const base = { id: `E-3-${t.id}`, provider: t.provider, kind: t.kind, target: t.url, method: "GET" as const, timestampUtc: now.toISOString(), timestampIst: istTimestamp(now) };
  const doc = docEvidence(t, opts.packetDir);
  if (t.skipReason) {
    return { ...base, sanitizedInputs: {}, elapsedMs: 0, status: "skipped", responseExcerpt: "", outcome: "skipped", stoppingPoint: "human step", nextHumanAction: t.skipReason, evidenceRef: doc.ref, skipped: true, skipReason: t.skipReason };
  }
  if (!doc.ok) {
    return { ...base, sanitizedInputs: {}, elapsedMs: 0, status: "skipped", responseExcerpt: "", outcome: "skipped: target not verified in retained documentation", stoppingPoint: "n/a", nextHumanAction: "Retrieve and read the provider documentation before probing.", evidenceRef: doc.ref, skipped: true, skipReason: `documented string "${t.docMustContain}" not found in retained documentation` };
  }
  const started = performance.now();
  try {
    const res = await transportFetch(t.url, { timeoutMs: 10_000, maxBytes: 1_048_576, headers: { accept: "application/json, text/html;q=0.8, */*;q=0.5" } }, DISCOVERY_RULES);
    const body = res.body.toString("utf8");
    const ctype = res.headers["content-type"] ?? "";
    const meta = ctype.includes("json") || body.trimStart().startsWith("{") ? summarizeJson(body) : null;
    const text = meta ? JSON.stringify(meta) : body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, " ").replace(/\s+/g, " ").trim();
    const c = classify(t, res.status, ctype, text, res.finalUrl, meta); // classify on VISIBLE text only (scripts excluded)
    return { ...base, sanitizedInputs: Object.fromEntries(new URL(t.url).searchParams.entries()), elapsedMs: res.elapsedMs, status: res.status, responseExcerpt: excerpt(redact(text, opts.secrets), 500), ...c, evidenceRef: doc.ref, finalUrl: res.finalUrl, redirectChain: res.redirectChain, headers: safeHeaders(res.headers), metadata: meta ?? undefined };
  } catch (e) {
    const reason = e instanceof NetworkPolicyError ? e.reason : "error";
    return { ...base, sanitizedInputs: {}, elapsedMs: Math.round(performance.now() - started), status: `error:${reason}`, responseExcerpt: String((e as Error).message).slice(0, 300), outcome: `observed: request failed (${reason}); nothing inferred about OAuth support`, stoppingPoint: "request blocked or failed", nextHumanAction: "Check the documented URL manually in a browser.", evidenceRef: doc.ref };
  }
}

export function allTargets(): ProbeTarget[] { return TARGETS; }
