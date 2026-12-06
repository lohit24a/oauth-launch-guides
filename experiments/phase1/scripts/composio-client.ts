// Thin service-lane client for Composio REST v3.1. Credentialed: goes through the shared transport
// with the service allowlist, HTTPS only, no redirects. Never logs the key.
import fs from "node:fs";
import path from "node:path";
import { SERVICE_ROUTES, SERVICE_RULES } from "../src/net/policy.ts";
import { transportFetch, NetworkPolicyError } from "../src/net/transport.ts";
import { excerpt, redact, safeHeaders } from "../src/evidence/sanitize.ts";
import { EVIDENCE_DIR, emit, secrets } from "./lib.ts";

const BASE = "https://backend.composio.dev";
const CAP = 120;
const DIR = path.join(EVIDENCE_DIR, "composio");
const COUNTER = path.join(DIR, "_counter.json");

function nextCount(): number {
  fs.mkdirSync(DIR, { recursive: true });
  const n = fs.existsSync(COUNTER) ? (JSON.parse(fs.readFileSync(COUNTER, "utf8")) as { n: number }).n : 0;
  if (n >= CAP) throw new Error(`Composio request cap (${CAP}) reached`);
  fs.writeFileSync(COUNTER, JSON.stringify({ n: n + 1 }));
  return n + 1;
}
export function composioRequestCount(): number {
  return fs.existsSync(COUNTER) ? (JSON.parse(fs.readFileSync(COUNTER, "utf8")) as { n: number }).n : 0;
}

export interface CallResult {
  status: number | string;
  elapsedMs: number;
  headers: Record<string, string>;
  json: unknown;
  rawText: string;
  policyError?: string;
}

export async function composio(evId: string, experiment: string, method: "GET" | "POST", pathAndQuery: string, body?: unknown, note?: string): Promise<CallResult> {
  const key = process.env["COMPOSIO_API_KEY"];
  if (!key) throw new Error("COMPOSIO_API_KEY is not set in the environment");
  const count = nextCount();
  const url = `${BASE}${pathAndQuery}`;
  const headers: Record<string, string> = { "x-api-key": key, accept: "application/json" };
  let payload: string | undefined;
  if (body !== undefined) { payload = JSON.stringify(body); headers["content-type"] = "application/json"; }
  const started = performance.now();
  let result: CallResult;
  try {
    const res = await transportFetch(url, { method, headers, body: payload, timeoutMs: 30_000, maxBytes: 3_000_000 }, SERVICE_RULES, undefined, SERVICE_ROUTES);
    const rawText = res.body.toString("utf8");
    let json: unknown = null;
    try { json = JSON.parse(rawText); } catch { /* non-JSON */ }
    result = { status: res.status, elapsedMs: res.elapsedMs, headers: safeHeaders(res.headers), json, rawText };
  } catch (e) {
    const reason = e instanceof NetworkPolicyError ? e.reason : "error";
    result = { status: `policy:${reason}`, elapsedMs: Math.round(performance.now() - started), headers: {}, json: null, rawText: "", policyError: reason };
  }
  // keep sanitized raw metadata responses locally (not committed): shapes are the evidence
  fs.writeFileSync(path.join(DIR, `${evId}.json`), redact(JSON.stringify({ request: { method, path: pathAndQuery, body }, status: result.status, headers: result.headers, response: result.json ?? excerpt(result.rawText, 2000) }, null, 2).slice(0, 600_000), secrets) + "\n");
  emit({
    id: evId, experiment, provider: "composio", target: `${BASE}${pathAndQuery}`, method,
    sanitizedInput: body ?? {}, elapsedMs: result.elapsedMs, status: result.status,
    responseExcerpt: excerpt(result.rawText, 500), outcome: `request #${count} of ${CAP}`, notes: note,
    data: { rateLimitHeaders: Object.fromEntries(Object.entries(result.headers).filter(([k]) => k.includes("ratelimit") || k === "retry-after")) },
  });
  return result;
}

/** Structural summary of a JSON value: key names, array lengths, primitive types (no long values). */
export function shape(v: unknown, depth = 2): unknown {
  if (Array.isArray(v)) return { array: v.length, first: v.length ? shape(v[0], depth - 1) : null };
  if (v && typeof v === "object") {
    if (depth <= 0) return { keys: Object.keys(v).slice(0, 25) };
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v).slice(0, 30)) o[k] = shape(x, depth - 1);
    return o;
  }
  return typeof v === "string" ? `string(${v.length})` : typeof v;
}
