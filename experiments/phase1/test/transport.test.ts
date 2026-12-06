import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { DISCOVERY_RULES, SERVICE_RULES, type LaneRules, type ServiceRoute } from "../src/net/policy.ts";
import { transportFetch, checkRedirect, NetworkPolicyError, type TransportDeps } from "../src/net/transport.ts";

// Fixture servers bind to loopback only. 127.0.0.1 plays the "public" host,
// 127.0.0.2 plays an "internal" host that the policy must never contact.
interface Fixture {
  port: number;
  hits: Array<{ url: string; headers: http.IncomingHttpHeaders }>;
  close: () => Promise<void>;
}
async function startFixture(
  host: string,
  handler: (req: http.IncomingMessage, res: http.ServerResponse, port: number) => void,
): Promise<Fixture> {
  const hits: Fixture["hits"] = [];
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url ?? "", headers: req.headers });
    handler(req, res, (server.address() as AddressInfo).port);
  });
  await new Promise<void>((r) => server.listen(0, host, r));
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    hits,
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

const testRules: LaneRules = { ...DISCOVERY_RULES, schemes: ["http:"], ports: "any" };
function deps(map: Record<string, string[]>, counter?: { n: number }): TransportDeps {
  return {
    resolve: async (h) => {
      if (counter) counter.n++;
      const v = map[h];
      if (!v) throw new Error(`no fixture mapping for ${h}`);
      return v;
    },
    addressAllowed: (ip) => ip === "127.0.0.1",
  };
}

test("blocked internal host is never contacted", async () => {
  const b = await startFixture("127.0.0.2", (_q, r) => r.end("secret"));
  try {
    await assert.rejects(
      transportFetch(`http://internal.test:${b.port}/`, {}, testRules, deps({ "internal.test": ["127.0.0.2"] })),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "address_not_allowed",
    );
    assert.equal(b.hits.length, 0);
  } finally { await b.close(); }
});

test("non-public IP literal is rejected before any connection", async () => {
  const b = await startFixture("127.0.0.2", (_q, r) => r.end("secret"));
  try {
    await assert.rejects(
      transportFetch(`http://127.0.0.2:${b.port}/`, {}, testRules, deps({})),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "non_public_ip_literal",
    );
    assert.equal(b.hits.length, 0);
  } finally { await b.close(); }
});

test("public-looking host redirecting to an internal host is blocked; internal host gets zero connections", async () => {
  const b = await startFixture("127.0.0.2", (_q, r) => r.end("secret"));
  const a = await startFixture("127.0.0.1", (_q, r) => {
    r.statusCode = 302;
    r.setHeader("location", `http://internal.test:${b.port}/secret`);
    r.end();
  });
  try {
    await assert.rejects(
      transportFetch(`http://public.test:${a.port}/start`, {}, testRules,
        deps({ "public.test": ["127.0.0.1"], "internal.test": ["127.0.0.2"] })),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "address_not_allowed",
    );
    assert.equal(a.hits.length, 1);
    assert.equal(b.hits.length, 0);
  } finally { await a.close(); await b.close(); }
});

test("redirect to a metadata-style IP literal is blocked", async () => {
  const a = await startFixture("127.0.0.1", (_q, r) => {
    r.statusCode = 301;
    r.setHeader("location", "http://169.254.169.254/latest/meta-data/");
    r.end();
  });
  try {
    await assert.rejects(
      transportFetch(`http://public.test:${a.port}/`, {}, testRules, deps({ "public.test": ["127.0.0.1"] })),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "non_public_ip_literal",
    );
  } finally { await a.close(); }
});

test("redirect loops stop after maxRedirects", async () => {
  const a = await startFixture("127.0.0.1", (_q, r, port) => {
    r.statusCode = 302;
    r.setHeader("location", `http://public.test:${port}/again`);
    r.end();
  });
  try {
    await assert.rejects(
      transportFetch(`http://public.test:${a.port}/`, {}, testRules, deps({ "public.test": ["127.0.0.1"] })),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "too_many_redirects",
    );
    assert.equal(a.hits.length, 4); // initial + 3 followed redirects
  } finally { await a.close(); }
});

test("relative redirect is followed and final URL is reported (positive path)", async () => {
  const a = await startFixture("127.0.0.1", (q, r) => {
    if (q.url === "/a") { r.statusCode = 302; r.setHeader("location", "/b"); r.end(); }
    else r.end("hello");
  });
  try {
    const res = await transportFetch(`http://public.test:${a.port}/a`, {}, testRules, deps({ "public.test": ["127.0.0.1"] }));
    assert.equal(res.status, 200);
    assert.equal(res.body.toString("utf8"), "hello");
    assert.ok(res.finalUrl.endsWith("/b"));
    assert.equal(res.redirectChain.length, 1);
  } finally { await a.close(); }
});

test("DNS answer with any non-public address is rejected (rebinding mix)", async () => {
  const a = await startFixture("127.0.0.1", (_q, r) => r.end("x"));
  try {
    await assert.rejects(
      transportFetch(`http://mixed.test:${a.port}/`, {}, testRules, deps({ "mixed.test": ["127.0.0.1", "127.0.0.2"] })),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "address_not_allowed",
    );
    assert.equal(a.hits.length, 0);
  } finally { await a.close(); }
});

test("connection is pinned to the validated address; resolver is consulted once per hop", async () => {
  const a = await startFixture("127.0.0.1", (_q, r) => r.end("pinned"));
  const b = await startFixture("127.0.0.2", (_q, r) => r.end("rebound"));
  const counter = { n: 0 };
  let call = 0;
  const d: TransportDeps = {
    resolve: async () => { counter.n++; return [call++ === 0 ? "127.0.0.1" : "127.0.0.2"]; },
    addressAllowed: (ip) => ip === "127.0.0.1",
  };
  try {
    const res = await transportFetch(`http://rebind.test:${a.port}/`, {}, testRules, d);
    assert.equal(res.body.toString("utf8"), "pinned");
    assert.equal(counter.n, 1);
    assert.equal(b.hits.length, 0);
  } finally { await a.close(); await b.close(); }
});

test("body is capped while streaming and flagged truncated", async () => {
  const a = await startFixture("127.0.0.1", (_q, r) => r.end(Buffer.alloc(5_000_000, 97)));
  try {
    const res = await transportFetch(`http://public.test:${a.port}/`, { maxBytes: 1000 }, testRules, deps({ "public.test": ["127.0.0.1"] }));
    assert.equal(res.truncated, true);
    assert.equal(res.body.length, 1000);
  } finally { await a.close(); }
});

test("request timeout is enforced", async () => {
  const a = await startFixture("127.0.0.1", () => { /* never respond */ });
  try {
    await assert.rejects(
      transportFetch(`http://public.test:${a.port}/`, { timeoutMs: 200 }, testRules, deps({ "public.test": ["127.0.0.1"] })),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "timeout",
    );
  } finally { await a.close(); }
});

test("discovery lane refuses credential headers and non-GET methods without connecting", async () => {
  const a = await startFixture("127.0.0.1", (_q, r) => r.end("x"));
  try {
    await assert.rejects(
      transportFetch(`http://public.test:${a.port}/`, { headers: { "x-api-key": "k" } }, testRules, deps({ "public.test": ["127.0.0.1"] })),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "credential_header_not_allowed",
    );
    await assert.rejects(
      transportFetch(`http://public.test:${a.port}/`, { method: "POST", body: "{}" }, testRules, deps({ "public.test": ["127.0.0.1"] })),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "method_not_allowed",
    );
    assert.equal(a.hits.length, 0);
  } finally { await a.close(); }
});

const svcRules: LaneRules = { ...SERVICE_RULES, schemes: ["http:"], ports: "any" };
const svcRoutes: ServiceRoute[] = [{ host: "svc.test", method: "GET", path: /^\/ok$/ }];

test("service lane: non-allowlisted path is rejected before connecting", async () => {
  const a = await startFixture("127.0.0.1", (_q, r) => r.end("x"));
  try {
    await assert.rejects(
      transportFetch(`http://svc.test:${a.port}/admin`, { headers: { "x-api-key": "SECRET" } }, svcRules, deps({ "svc.test": ["127.0.0.1"] }), svcRoutes),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "route_not_allowed",
    );
    assert.equal(a.hits.length, 0);
  } finally { await a.close(); }
});

test("service lane: credential is sent to the approved route only and redirects are never followed", async () => {
  const b = await startFixture("127.0.0.1", (_q, r) => r.end("elsewhere"));
  const a = await startFixture("127.0.0.1", (_q, r) => {
    r.statusCode = 302;
    r.setHeader("location", `http://other.test:${b.port}/steal`);
    r.end();
  });
  try {
    await assert.rejects(
      transportFetch(`http://svc.test:${a.port}/ok`, { headers: { "x-api-key": "SECRET" } }, svcRules,
        deps({ "svc.test": ["127.0.0.1"], "other.test": ["127.0.0.1"] }), svcRoutes),
      (e: unknown) => e instanceof NetworkPolicyError && e.reason === "redirect_not_allowed",
    );
    assert.equal(a.hits.length, 1);
    assert.equal(a.hits[0]!.headers["x-api-key"], "SECRET");
    assert.equal(b.hits.length, 0);
  } finally { await a.close(); await b.close(); }
});

test("checkRedirect rejects https to http downgrade and re-validates the target", () => {
  const r1 = checkRedirect(new URL("https://example.com/a"), "http://example.com/b", DISCOVERY_RULES);
  assert.equal(r1.ok, false);
  const r2 = checkRedirect(new URL("https://example.com/a"), "/b", DISCOVERY_RULES);
  assert.equal(r2.ok, true);
  const r3 = checkRedirect(new URL("https://example.com/a"), "https://127.0.0.1/", DISCOVERY_RULES);
  assert.equal(r3.ok, false);
});
