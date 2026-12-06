// Deterministic probe runner (discovery lane only: GET, no credentials, bounded). The model never selects URLs here.
import fs from "node:fs";
import path from "node:path";
import { DISCOVERY_RULES } from "../net/policy.ts";
import { NetworkPolicyError, transportFetch } from "../net/transport.ts";
import { excerpt, istTimestamp, redact, safeHeaders } from "../evidence/sanitize.ts";
import { sourceIdFor } from "../packet/source.ts";
import { TARGETS, type ProbeKind, type ProbeTarget } from "./targets.ts";
import { summarizeMetadata as summarizeJson, describeOutcome, visibleText } from "../../../../src/lib/probes/observe.ts";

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
    const text = meta ? JSON.stringify(meta) : visibleText(body);
    const c = describeOutcome(t.kind, res.status, ctype, text, res.finalUrl, meta); // classify on VISIBLE text only (scripts excluded)
    return { ...base, sanitizedInputs: Object.fromEntries(new URL(t.url).searchParams.entries()), elapsedMs: res.elapsedMs, status: res.status, responseExcerpt: excerpt(redact(text, opts.secrets), 500), ...c, evidenceRef: doc.ref, finalUrl: res.finalUrl, redirectChain: res.redirectChain, headers: safeHeaders(res.headers), metadata: meta ?? undefined };
  } catch (e) {
    const reason = e instanceof NetworkPolicyError ? e.reason : "error";
    return { ...base, sanitizedInputs: {}, elapsedMs: Math.round(performance.now() - started), status: `error:${reason}`, responseExcerpt: String((e as Error).message).slice(0, 300), outcome: `observed: request failed (${reason}); nothing inferred about OAuth support`, stoppingPoint: "request blocked or failed", nextHumanAction: "Check the documented URL manually in a browser.", evidenceRef: doc.ref };
  }
}

export function allTargets(): ProbeTarget[] { return TARGETS; }
