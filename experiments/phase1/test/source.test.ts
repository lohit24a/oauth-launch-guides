import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { DISCOVERY_RULES, type LaneRules } from "../src/net/policy.ts";
import type { TransportDeps } from "../src/net/transport.ts";
import { SourceStore, normalizeUrl, sourceIdFor, htmlToText } from "../src/packet/source.ts";

const rules: LaneRules = { ...DISCOVERY_RULES, schemes: ["http:"], ports: "any" };
const deps: TransportDeps = { resolve: async () => ["127.0.0.1"], addressAllowed: (ip) => ip === "127.0.0.1" };

async function server(body: string, type = "text/html") {
  let hits = 0;
  const s = http.createServer((_q, r) => { hits++; setTimeout(() => { r.setHeader("content-type", type); r.end(body); }, 50); });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return { port: (s.address() as AddressInfo).port, hits: () => hits, close: () => new Promise<void>((r) => { s.closeAllConnections(); s.close(() => r()); }) };
}

test("source ids are stable, URL-normalised and prefixed", () => {
  assert.equal(sourceIdFor("https://Example.com/a#frag"), sourceIdFor("https://example.com/a"));
  assert.notEqual(sourceIdFor("https://example.com/a"), sourceIdFor("https://example.com/b"));
  assert.match(sourceIdFor("https://example.com/a"), /^src_[0-9a-f]{12}$/);
  assert.equal(normalizeUrl("HTTPS://Example.com:443/a/?b=1#x"), "https://example.com/a/?b=1");
});

test("htmlToText drops scripts/styles and decodes entities", () => {
  const t = htmlToText("<html><head><style>p{}</style><script>var x=1</script></head><body><h1>Title</h1><p>A&nbsp;&amp; B &lt;ok&gt;</p></body></html>");
  assert.ok(t.includes("Title"));
  assert.ok(t.includes("A & B <ok>"));
  assert.ok(!t.includes("var x"));
});

test("concurrent fetches of the same URL make ONE network call and return the same id (dedup)", async () => {
  const s = await server("<html><body>Hello retained text</body></html>");
  try {
    const store = new SourceStore({ rules, deps });
    const url = `http://docs.test:${s.port}/page`;
    const [a, b, c] = await Promise.all([store.fetch(url), store.fetch(url + "#frag"), store.fetch(url)]);
    assert.equal(s.hits(), 1);
    assert.equal(a.id, b.id);
    assert.equal(a.id, c.id);
    assert.ok(a.text.includes("Hello retained text"));
    assert.equal(a.httpStatus, 200);
    assert.equal(store.stats.networkCalls, 1);
    assert.equal(store.stats.dedupHits, 2);
    // a second store (a "rerun") derives the same id
    const store2 = new SourceStore({ rules, deps });
    assert.equal((await store2.fetch(url)).id, a.id);
  } finally { await s.close(); }
});

test("JSON sources keep raw text and are typed json", async () => {
  const s = await server(JSON.stringify({ a: 1 }), "application/json");
  try {
    const store = new SourceStore({ rules, deps });
    const r = await store.fetch(`http://api.test:${s.port}/x.json`);
    assert.equal(r.sourceType, "json");
    assert.equal(r.text, '{"a":1}');
  } finally { await s.close(); }
});
