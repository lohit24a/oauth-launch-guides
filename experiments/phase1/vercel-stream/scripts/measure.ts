// Client-side measurement of the NDJSON stream: arrival timestamps, first byte, buffering and concurrency.
// Usage: node scripts/measure.ts <base-url> <label> [query] [extra-header-name:value]
import fs from "node:fs";
import path from "node:path";

const [base, label, query = "", extraHeader] = process.argv.slice(2);
if (!base || !label) throw new Error("usage: measure.ts <base-url> <label> [query] [header:value]");
const headers: Record<string, string> = {};
if (extraHeader) { const i = extraHeader.indexOf(":"); headers[extraHeader.slice(0, i)] = extraHeader.slice(i + 1); }
const share = process.env["VERCEL_SHARE"]; // access token for a protected deployment; never printed or stored
const url = `${base.replace(/\/$/, "")}/api/stream${query ? `?${query}` : ""}`;
const fetchUrl = share ? `${url}${query ? "&" : "?"}_vercel_share=${encodeURIComponent(share)}` : url;
const jar: string[] = [];

interface Row { type: string; task?: string; serverT: number; arrivalMs: number; lagMs: number }
const rows: Row[] = [];
const sentAt = performance.now();
// Protected deployments answer the share link with a redirect that sets an auth cookie: follow manually with a tiny cookie jar.
let res = await fetch(fetchUrl, { headers, redirect: "manual" });
let hops = 0;
while (res.status >= 300 && res.status < 400 && hops++ < 4) {
  for (const c of res.headers.getSetCookie()) jar.push(c.split(";")[0]!);
  const loc = new URL(res.headers.get("location")!, fetchUrl);
  res = await fetch(loc, { headers: { ...headers, ...(jar.length ? { cookie: jar.join("; ") } : {}) }, redirect: "manual" });
}
const ttfbMs = Math.round(performance.now() - sentAt);
let buf = "";
let firstByteBytes = 0;
const decoder = new TextDecoder();
const reader = res.body!.getReader();
let chunks = 0;
let firstServerT: number | null = null;
let firstArrival: number | null = null;
let streamError: string | null = null;
for (;;) {
  let value: Uint8Array | undefined;
  let done = false;
  try { ({ value, done } = await reader.read()); } catch (e) { streamError = String((e as Error).message ?? e).slice(0, 200); break; }
  if (done || !value) break;
  chunks++;
  if (!firstByteBytes) firstByteBytes = value.length;
  const arrival = performance.now() - sentAt;
  buf += decoder.decode(value, { stream: true });
  let nl: number;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
    if (!line.trim()) continue;
    const ev = JSON.parse(line) as { type: string; task?: string; tMs: number };
    if (firstServerT === null) { firstServerT = ev.tMs; firstArrival = arrival; }
    // lag relative to the first event removes connection-setup offset
    rows.push({ type: ev.type, task: ev.task, serverT: ev.tMs, arrivalMs: Math.round(arrival), lagMs: Math.round((arrival - firstArrival!) - (ev.tMs - firstServerT)) });
  }
}
const totalMs = Math.round(performance.now() - sentAt);
const finishes = rows.filter((r) => r.type === "task_finished");
const lastTaskFinish = Math.max(...finishes.map((r) => r.serverT));
const lags = rows.map((r) => r.lagMs);
const summary = {
  label, url: url.replace(/\?.*$/, ""), query, redirectsFollowed: hops - (res.status >= 300 && res.status < 400 ? 0 : 0), shareLinkUsed: !!share, status: res.status, contentType: res.headers.get("content-type"),
  platformHeaders: Object.fromEntries(["server", "x-vercel-id", "x-vercel-cache", "cache-control"].map((h) => [h, res.headers.get(h)])),
  ttfbMs, firstEventArrivalMs: rows[0]?.arrivalMs, events: rows.length, networkChunks: chunks,
  firstEventBeforeFirstTaskFinishesMs: finishes.length ? finishes[0]!.arrivalMs - rows[0]!.arrivalMs : null,
  taskFinishArrivals: finishes.map((r) => ({ task: r.task, serverT: r.serverT, arrivalMs: r.arrivalMs })),
  lastTaskFinishServerMs: lastTaskFinish, sumOfTaskDurationsMs: 32000,
  concurrencyRatio: Math.round((32000 / lastTaskFinish) * 100) / 100,
  maxLagMs: Math.max(...lags), p50LagMs: lags.slice().sort((a, b) => a - b)[Math.floor(lags.length / 2)],
  bufferedUntilEnd: chunks <= 2 && rows.length > 3, totalMs,
  completeEventSeen: rows.some((r) => r.type === "complete"), heartbeats: rows.filter((r) => r.type === "heartbeat").length,
  streamError, lastEventServerMs: rows.length ? rows[rows.length - 1]!.serverT : null,
};
console.log(JSON.stringify(summary, null, 1));
const dir = path.join(import.meta.dirname, "..", "..", "evidence", "vercel");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, `E-4-${label}.json`), JSON.stringify({ summary, events: rows }, null, 1));
