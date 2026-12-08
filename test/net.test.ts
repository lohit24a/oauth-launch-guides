// Hardening tests for the promoted network layer (Phase 2A): cancellation, DNS deadline, trailing-dot hosts.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { DISCOVERY_RULES, validateUrl, type LaneRules } from "../src/lib/net/policy.ts";
import { transportFetch, NetworkPolicyError, type TransportDeps } from "../src/lib/net/transport.ts";

const testRules: LaneRules = { ...DISCOVERY_RULES, schemes: ["http:"], ports: "any" };
const loopOnly: TransportDeps = { resolve: async () => ["127.0.0.1"], addressAllowed: (ip) => ip === "127.0.0.1" };

async function fixture(handler: http.RequestListener) {
  let hits = 0;
  const s = http.createServer((q, r) => { hits++; handler(q, r); });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return { port: (s.address() as AddressInfo).port, hits: () => hits, close: () => new Promise<void>((r) => { s.closeAllConnections(); s.close(() => r()); }) };
}

test("trailing-dot spellings of internal hostnames are rejected", () => {
  for (const u of ["https://localhost./", "https://printer.local./", "https://intranet.internal./", "https://foo.localhost./", "https://LOCALHOST./x"]) {
    assert.equal(validateUrl(u, DISCOVERY_RULES).ok, false, u);
  }
  assert.equal(validateUrl("https://example.com./docs", DISCOVERY_RULES).ok, true);
});

test("an already-aborted signal rejects before any connection", async () => {
  const f = await fixture((_q, r) => r.end("x"));
  try {
    const ac = new AbortController(); ac.abort();
    await assert.rejects(
      transportFetch(`http://p.test:${f.port}/`, { signal: ac.signal }, testRules, loopOnly),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "cancelled",
    );
    assert.equal(f.hits(), 0);
  } finally { await f.close(); }
});

test("aborting mid-request destroys the connection and rejects as cancelled", { timeout: 5000 }, async () => {
  const f = await fixture(() => { /* never answers */ });
  try {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 60);
    const t0 = performance.now();
    await assert.rejects(
      transportFetch(`http://p.test:${f.port}/`, { signal: ac.signal, timeoutMs: 4000 }, testRules, loopOnly),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "cancelled",
    );
    assert.ok(performance.now() - t0 < 1500, "cancel must not wait for the timeout");
  } finally { await f.close(); }
});

test("a DNS lookup that never answers is bounded by the request deadline", { timeout: 4000 }, async () => {
  const hang: TransportDeps = { resolve: () => new Promise<string[]>(() => { /* never */ }), addressAllowed: () => true };
  await assert.rejects(
    transportFetch("http://hang.test/", { timeoutMs: 150 }, testRules, hang),
    (e: unknown) => e instanceof NetworkPolicyError && e.reason === "timeout",
  );
});

test("a DNS lookup is also interrupted by cancellation", { timeout: 4000 }, async () => {
  const hang: TransportDeps = { resolve: () => new Promise<string[]>(() => { /* never */ }), addressAllowed: () => true };
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 50);
  await assert.rejects(
    transportFetch("http://hang.test/", { timeoutMs: 3000, signal: ac.signal }, testRules, hang),
    (e: unknown) => e instanceof NetworkPolicyError && e.reason === "cancelled",
  );
});

// The redirect target is an https URL whose name resolves to a private address. The fixtures have no TLS, so the first
// hop is plain http; the address check on the second hop is the same code and runs before any connection.
test("a redirect to an https host that resolves to a private address is refused before connecting", async () => {
  const f = await fixture((_q, r) => { r.statusCode = 302; r.setHeader("location", "https://internal.test/secret"); r.end(); });
  const resolved: string[] = [];
  const deps: TransportDeps = { resolve: async (h) => { resolved.push(h); return h === "internal.test" ? ["10.0.0.5"] : ["127.0.0.1"]; }, addressAllowed: (ip) => ip === "127.0.0.1" };
  try {
    await assert.rejects(
      transportFetch(`http://public.test:${f.port}/start`, { timeoutMs: 2000 }, { ...DISCOVERY_RULES, schemes: ["http:", "https:"], ports: "any" }, deps),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "address_not_allowed",
    );
    assert.deepEqual(resolved, ["public.test", "internal.test"], "the target was resolved, rejected and never contacted");
    assert.equal(f.hits(), 1);
  } finally { await f.close(); }
});
