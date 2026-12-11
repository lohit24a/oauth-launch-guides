import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { DISCOVERY_RULES, type LaneRules } from "../src/lib/net/policy.ts";
import type { TransportDeps } from "../src/lib/net/transport.ts";
import { RunGovernor, LimitError } from "../src/lib/net/governor.ts";
import { defaultLimits, type RunLimits } from "../src/lib/research/limits.ts";

const rules: LaneRules = { ...DISCOVERY_RULES, schemes: ["http:"], ports: "any" };
const deps: TransportDeps = { resolve: async () => ["127.0.0.1"], addressAllowed: (ip) => ip === "127.0.0.1" };

function limits(over: Partial<RunLimits["http"]> = {}, hardMs = 5000, targetMs = 3000): RunLimits {
  const l = defaultLimits();
  return { ...l, deadlineHardMs: hardMs, deadlineTargetMs: targetMs, http: { ...l.http, ...over } };
}
async function fixture(handler: (q: http.IncomingMessage, r: http.ServerResponse, n: number) => void) {
  let hits = 0, inflight = 0, maxInflight = 0;
  const s = http.createServer((q, r) => {
    hits++; inflight++; maxInflight = Math.max(maxInflight, inflight);
    r.on("close", () => { inflight--; });
    handler(q, r, hits);
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return { port: (s.address() as AddressInfo).port, hits: () => hits, maxInflight: () => maxInflight, close: () => new Promise<void>((r) => { s.closeAllConnections(); s.close(() => r()); }) };
}
const url = (port: number, path = "/") => `http://host-a.test:${port}${path}`;

test("global request cap is enforced before any connection is made", async () => {
  const f = await fixture((_q, r) => r.end("ok"));
  const g = new RunGovernor(limits({ maxRequests: 3, maxPerHost: 99 }), { rules, deps });
  try {
    for (let i = 0; i < 3; i++) await g.fetch(url(f.port, `/${i}`), { kind: "docs" });
    await assert.rejects(g.fetch(url(f.port, "/4"), { kind: "docs" }), (e: unknown) => e instanceof LimitError && e.code === "http_requests");
    assert.equal(f.hits(), 3);
    assert.equal(g.counters().http.total, 3);
  } finally { g.dispose(); await f.close(); }
});

test("per-host cap is enforced", async () => {
  const f = await fixture((_q, r) => r.end("ok"));
  const g = new RunGovernor(limits({ maxRequests: 50, maxPerHost: 2 }), { rules, deps });
  try {
    await g.fetch(url(f.port, "/a"), { kind: "docs" });
    await g.fetch(url(f.port, "/b"), { kind: "docs" });
    await assert.rejects(g.fetch(url(f.port, "/c"), { kind: "docs" }), (e: unknown) => e instanceof LimitError && e.code === "http_per_host");
    assert.equal(f.hits(), 2);
  } finally { g.dispose(); await f.close(); }
});

test("concurrency is bounded by the semaphore", { timeout: 8000 }, async () => {
  const f = await fixture((_q, r) => { setTimeout(() => r.end("ok"), 80); });
  const g = new RunGovernor(limits({ maxRequests: 50, maxPerHost: 50, maxConcurrent: 2 }), { rules, deps });
  try {
    await Promise.all(Array.from({ length: 8 }, (_v, i) => g.fetch(url(f.port, `/${i}`), { kind: "docs" })));
    assert.equal(f.hits(), 8);
    assert.ok(f.maxInflight() <= 2, `max in flight ${f.maxInflight()}`);
  } finally { g.dispose(); await f.close(); }
});

test("the hard deadline aborts in-flight work and blocks new work", { timeout: 6000 }, async () => {
  const f = await fixture(() => { /* never answers */ });
  const g = new RunGovernor(limits({}, 250, 150), { rules, deps });
  try {
    const t0 = performance.now();
    await assert.rejects(g.fetch(url(f.port), { kind: "docs", timeoutMs: 5000 }));
    assert.ok(performance.now() - t0 < 1500);
    assert.equal(g.abortReason(), "deadline");
    await assert.rejects(g.fetch(url(f.port, "/again"), { kind: "docs" }), (e: unknown) => e instanceof LimitError && e.code === "deadline");
  } finally { g.dispose(); await f.close(); }
});

test("external cancellation aborts in-flight requests and queued waiters", { timeout: 6000 }, async () => {
  const f = await fixture(() => { /* never answers */ });
  const ac = new AbortController();
  const g = new RunGovernor(limits({ maxConcurrent: 1 }), { rules, deps, signal: ac.signal });
  try {
    const first = g.fetch(url(f.port, "/1"), { kind: "docs", timeoutMs: 4000 });
    const queued = g.fetch(url(f.port, "/2"), { kind: "docs", timeoutMs: 4000 });
    setTimeout(() => ac.abort(), 60);
    await assert.rejects(first);
    await assert.rejects(queued);
    assert.equal(g.abortReason(), "cancelled");
    assert.equal(f.hits(), 1, "the queued request must never reach the network");
  } finally { g.dispose(); await f.close(); }
});

test("GET docs retry once on 5xx and count against the cap; probes never retry", async () => {
  const f = await fixture((_q, r, n) => { if (n === 1) { r.statusCode = 503; r.end("down"); } else r.end("ok"); });
  const g = new RunGovernor(limits({ maxRequests: 10, maxPerHost: 10, maxRetries: 1 }), { rules, deps });
  try {
    const res = await g.fetch(url(f.port, "/x"), { kind: "docs" });
    assert.equal(res.status, 200);
    assert.equal(g.counters().http.total, 2);
    assert.equal(g.counters().http.retries, 1);
  } finally { g.dispose(); await f.close(); }
  const f2 = await fixture((_q, r) => { r.statusCode = 503; r.end("down"); });
  const g2 = new RunGovernor(limits({ maxRequests: 10, maxPerHost: 10, maxRetries: 1 }), { rules, deps });
  try {
    const res = await g2.fetch(url(f2.port, "/p"), { kind: "probe" });
    assert.equal(res.status, 503);
    assert.equal(f2.hits(), 1);
    assert.equal(g2.counters().http.retries, 0);
  } finally { g2.dispose(); await f2.close(); }
});

test("a retry that would exceed the request cap is not attempted", async () => {
  const f = await fixture((_q, r) => { r.statusCode = 503; r.end("down"); });
  const g = new RunGovernor(limits({ maxRequests: 1, maxPerHost: 10, maxRetries: 1 }), { rules, deps });
  try {
    const res = await g.fetch(url(f.port), { kind: "docs" });
    assert.equal(res.status, 503);
    assert.equal(f.hits(), 1);
  } finally { g.dispose(); await f.close(); }
});

test("the intended target is reported as time remaining", () => {
  let now = 0;
  const g = new RunGovernor(limits({}, 110_000, 85_000), { rules, deps, now: () => now });
  try {
    now = 60_000;
    assert.equal(g.remainingToTargetMs(), 25_000);
  } finally { g.dispose(); }
});

test("a verified official host shares the run's request total; any other host keeps the per-host limit", async () => {
  const f = await fixture((_q, r) => { r.statusCode = 200; r.end("ok"); });
  const g = new RunGovernor(limits({ maxRequests: 6, maxPerHost: 2 }), { rules, deps });
  try {
    await g.fetch(url(f.port), { kind: "docs" });
    await g.fetch(url(f.port), { kind: "docs" });
    await assert.rejects(g.fetch(url(f.port), { kind: "docs" }), /per_host/);
    g.trust(() => true);
    for (let i = 0; i < 4; i++) await g.fetch(url(f.port), { kind: "docs" });
    await assert.rejects(g.fetch(url(f.port), { kind: "docs" }), /http_requests/, "the run total still binds");
  } finally { g.dispose(); await f.close(); }
});
