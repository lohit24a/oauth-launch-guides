import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { DISCOVERY_RULES, type LaneRules } from "../src/lib/net/policy.ts";
import type { TransportDeps } from "../src/lib/net/transport.ts";
import { LimitError } from "../src/lib/net/governor.ts";
import { SourceStore, extractLinks, htmlToText, markdownHtmlTables } from "../src/lib/sources/store.ts";
import { segment } from "../src/lib/evidence/passages.ts";

const rules: LaneRules = { ...DISCOVERY_RULES, schemes: ["http:"], ports: "any" };
const deps: TransportDeps = { resolve: async () => ["127.0.0.1"], addressAllowed: (ip) => ip === "127.0.0.1" };

async function fixture(handler: (q: http.IncomingMessage, r: http.ServerResponse) => void) {
  let hits = 0;
  const s = http.createServer((q, r) => { hits++; handler(q, r); });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return { port: (s.address() as AddressInfo).port, hits: () => hits, close: () => new Promise<void>((r) => { s.closeAllConnections(); s.close(() => r()); }) };
}
const html = (body: string) => (_q: http.IncomingMessage, r: http.ServerResponse) => { r.setHeader("content-type", "text/html"); r.end(`<html><head><title>T</title></head><body>${body}</body></html>`); };

test("classification comes from the verified identity scope, not from the hostname", async () => {
  const f = await fixture(html("hello"));
  try {
    const store = new SourceStore({ rules, deps, scope: { officialHosts: [], officialApexes: ["provider.test"], officialPathPrefixes: [] } });
    const a = await store.fetch(`http://docs.provider.test:${f.port}/x`);
    const b = await store.fetch(`http://other.test:${f.port}/x`);
    assert.deepEqual([a.classification.class, a.classification.basis], ["official", "verified_apex"]);
    assert.deepEqual([b.classification.class, b.classification.basis], ["unverified", "host_not_verified"]);
    const noScope = new SourceStore({ rules, deps });
    assert.equal((await noScope.fetch(`http://docs.provider.test:${f.port}/y`)).classification.basis, "no_verified_identity");
  } finally { await f.close(); }
});

test("a redirect alias resolves to ONE retained record and is not fetched again", async () => {
  const f = await fixture((q, r) => { if (q.url === "/a") { r.statusCode = 302; r.setHeader("location", "/b"); r.end(); } else html("content B")(q, r); });
  try {
    const store = new SourceStore({ rules, deps });
    const a = await store.fetch(`http://p.test:${f.port}/a`);
    const b = await store.fetch(`http://p.test:${f.port}/b`);
    assert.equal(a.id, b.id);
    assert.equal(f.hits(), 2, "one request for /a plus its redirect hop; /b itself was not fetched again");
    assert.equal(store.stats.networkCalls, 1);
    assert.equal(store.stats.dedupHits, 1);
    assert.ok(a.aliases.some((x) => x.endsWith("/b")));
    assert.equal(store.get(a.id)?.text.includes("content B"), true);
    assert.equal(store.all().length, 1);
  } finally { await f.close(); }
});

test("failures are cached for the run so a broken source is not hammered", async () => {
  const f = await fixture((_q, r) => { r.destroy(); });
  try {
    const store = new SourceStore({ rules, deps });
    await assert.rejects(store.fetch(`http://p.test:${f.port}/x`));
    const hits = f.hits();
    await assert.rejects(store.fetch(`http://p.test:${f.port}/x`));
    assert.equal(f.hits(), hits);
    assert.equal(store.stats.dedupHits, 1);
  } finally { await f.close(); }
});

test("links are extracted, resolved, de-duplicated and restricted to http(s)", () => {
  const base = new URL("https://docs.example.com/guide/start");
  const links = extractLinks(`<a href="/docs/oauth">a</a><a href='https://x.test/a#frag'>b</a><a href="mailto:a@b.c">m</a><a href="javascript:alert(1)">j</a><a href="#top">t</a><a href="/docs/oauth">dup</a><a href="../ref">r</a>`, base, "html");
  assert.deepEqual(links, ["https://docs.example.com/docs/oauth", "https://x.test/a", "https://docs.example.com/ref"]);
  const md = extractLinks("See [OAuth](https://a.test/oauth) and https://b.test/x, then (https://c.test/y).", base, "markdown");
  assert.deepEqual(md, ["https://a.test/oauth", "https://b.test/x", "https://c.test/y"]);
});

test("records carry links and retention metadata; restricted hosts are flagged", async () => {
  const f = await fixture(html(`<a href="/oauth/docs">o</a>`));
  try {
    const store = new SourceStore({ rules, deps, restrictedHosts: ["restricted.test"] });
    const a = await store.fetch(`http://docs.test:${f.port}/`);
    const b = await store.fetch(`http://api.restricted.test:${f.port}/`);
    assert.ok(a.links.some((l) => l.endsWith("/oauth/docs")));
    assert.deepEqual(a.retention, { purpose: "verification", republish: "review-required", restricted: false });
    assert.equal(b.retention.restricted, true);
  } finally { await f.close(); }
});

test("source-count and retained-text caps are enforced", async () => {
  const f = await fixture(html("x".repeat(5000)));
  try {
    const s1 = new SourceStore({ rules, deps, maxSources: 2 });
    await s1.fetch(`http://a.test:${f.port}/1`);
    await s1.fetch(`http://a.test:${f.port}/2`);
    await assert.rejects(s1.fetch(`http://a.test:${f.port}/3`), (e: unknown) => e instanceof LimitError && e.code === "sources");
    await s1.fetch(`http://a.test:${f.port}/1`); // a deduplicated request never counts again
    const s2 = new SourceStore({ rules, deps, maxTotalChars: 7000 });
    const one = await s2.fetch(`http://a.test:${f.port}/1`);
    const two = await s2.fetch(`http://a.test:${f.port}/2`);
    assert.equal(one.truncated, false);
    assert.equal(two.truncated, true);
    assert.ok(one.text.length + two.text.length <= 7000);
  } finally { await f.close(); }
});

test("an injected fetcher (governor) is the only network path and receives the content-negotiation header", async () => {
  const calls: Array<{ url: string; accept?: string }> = [];
  const store = new SourceStore({
    fetcher: async (url, o) => {
      calls.push({ url, accept: o.headers?.["accept"] });
      return { status: 200, headers: { "content-type": "text/markdown" }, body: Buffer.from("# Title\n[x](https://q.test/z)"), truncated: false, finalUrl: url, redirectChain: [], elapsedMs: 3, remoteAddress: "93.184.216.34" };
    },
  });
  const r = await Promise.all([store.fetch("https://docs.example.com/a"), store.fetch("https://docs.example.com/a#x")]);
  assert.equal(calls.length, 1);
  assert.match(calls[0]!.accept ?? "", /text\/markdown/);
  assert.equal(r[0].id, r[1].id);
  assert.deepEqual(r[0].links, ["https://q.test/z"]);
});

// A long OpenAPI description must not lose its security scheme to the retention cap (live: Lichess scopes at 533k of 1.2M).
const filler = (n: number) => Array.from({ length: n }, (_, i) => `  /path${i}:\n    get:\n      summary: filler operation number ${i}`).join("\n");
const SCHEME = `  securitySchemes:\n    OAuth2:\n      type: oauth2\n      flows:\n        authorizationCode:\n          authorizationUrl: https://acme.test/oauth\n          scopes:\n            games:read: Read your games\n            games:write: Create and change games`;

test("a cut OpenAPI source keeps its security scheme verbatim, within the same cap", async () => {
  const spec = `openapi: 3.1.0\ninfo:\n  title: Acme\npaths:\n${filler(400)}\ncomponents:\n${SCHEME}\n  schemas:\n    Game:\n      type: object\n`;
  const f = await fixture((_q, r) => { r.setHeader("content-type", "text/yaml"); r.end(spec); });
  try {
    const rec = await new SourceStore({ rules, deps, maxTextBytes: 6_000 }).fetch(`http://p.test:${f.port}/openapi.yaml`);
    assert.equal(rec.truncated, true);
    assert.ok(rec.textBytes <= 6_000, `stays within the cap (${rec.textBytes})`);
    assert.ok(rec.text.startsWith("openapi: 3.1.0"), "the beginning is still retained");
    assert.ok(rec.text.includes(SCHEME), "the security scheme is retained exactly as published");
    assert.ok(!rec.text.includes("type: object"), "only the security scheme is appended, not what follows it");
  } finally { await f.close(); }
});

test("a cut JSON OpenAPI source keeps its securitySchemes object verbatim", async () => {
  const scheme = '"securitySchemes":{"OAuth2":{"type":"oauth2","flows":{"authorizationCode":{"scopes":{"games:read":"Read your games"}}}}}';
  const spec = `{"openapi":"3.0.0","paths":{${Array.from({ length: 300 }, (_, i) => `"/p${i}":{"get":{"summary":"filler ${i}"}}`).join(",")}},"components":{${scheme},"schemas":{}}}`;
  const f = await fixture((_q, r) => { r.setHeader("content-type", "application/json"); r.end(spec); });
  try {
    const rec = await new SourceStore({ rules, deps, maxTextBytes: 4_000 }).fetch(`http://p.test:${f.port}/openapi.json`);
    assert.ok(rec.textBytes <= 4_000);
    assert.ok(rec.text.includes(scheme));
  } finally { await f.close(); }
});

// ---- 2026-12-10, from the live Miro benchmark: permission tables keep their columns ----
test("an HTML permission table keeps its columns as pipe rows; content removed before (scripts, comments) is never retained", () => {
  const text = htmlToText(`<h2>Scopes</h2><table><thead><tr><th>Scope</th><th>Description</th></tr></thead><tbody>
    <tr><td><code>boards:read</code></td><td><p>Read boards</p><p>and their items</p></td></tr>
    <tr><td><code>boards:write</code></td><td>Modify boards<br>and items<script>alert("x")</script><!-- note --></td></tr>
  </tbody></table><p>After the table.</p>`);
  assert.match(text, /^\| Scope \| Description \|$/m);
  assert.match(text, /^\| --- \| --- \|$/m);
  assert.match(text, /^\| boards:read \| Read boards and their items \|$/m);
  assert.match(text, /^\| boards:write \| Modify boards and items \|$/m);
  assert.doesNotMatch(text, /alert|note/);
  const rows = segment(text).filter((s) => s.kind === "row");
  assert.equal(rows[0]!.header, true);
  assert.equal(rows[1]!.tableHeader, "| Scope | Description |");
  assert.doesNotMatch(htmlToText(`<table><tr><th colspan="2">Limits</th></tr><tr><td>Tier 1</td><td>100 per minute</td></tr></table>`), /\|/, "a table with merged cells keeps the existing extraction");
});

test("an HTML table inside Markdown becomes pipe rows, never inside a code sample; the rest of the Markdown is unchanged", () => {
  const md = ["# Scopes", "", "<table><tr><th>Scope</th><th>Description</th></tr><tr><td>boards:read</td><td>Read boards <!-- hidden --></td></tr></table>", "", "```html", "<table><tr><th>A</th><th>B</th></tr></table>", "```", "Plain *markdown* stays."].join("\n");
  const out = markdownHtmlTables(md);
  assert.match(out, /^\| boards:read \| Read boards \|$/m);
  assert.match(out, /```html\n<table><tr><th>A<\/th><th>B<\/th><\/tr><\/table>\n```/, "a code sample is left as written");
  assert.match(out, /^# Scopes$/m);
  assert.match(out, /Plain \*markdown\* stays\./);
  assert.doesNotMatch(out, /hidden/);
  assert.equal(markdownHtmlTables("# No tables here\nText."), "# No tables here\nText.");
});

test("requests ask for English, and a Markdown page's embedded table is retained as pipe rows", async () => {
  const calls: Array<Record<string, string> | undefined> = [];
  const store = new SourceStore({
    fetcher: async (url, o) => {
      calls.push(o.headers);
      return { status: 200, headers: { "content-type": "text/markdown" }, body: Buffer.from("# Scopes\n<table><tr><th>Scope</th><th>Description</th></tr><tr><td>boards:read</td><td>Read boards</td></tr></table>"), truncated: false, finalUrl: url, redirectChain: [], elapsedMs: 3, remoteAddress: "93.184.216.34" };
    },
  });
  const rec = await store.fetch("https://docs.example.com/scopes.md");
  assert.equal(calls[0]?.["accept-language"], "en");
  assert.match(calls[0]?.["accept"] ?? "", /text\/markdown/);
  assert.match(rec.text, /^\| boards:read \| Read boards \|$/m);
});

// ---- 2026-12-10: two addresses that redirect to one readable page keep one retained copy ----
test("a second address redirecting to an already retained, readable, identical page becomes an alias: no second copy, no new id", async () => {
  const f = await fixture((q, r) => {
    if (q.url === "/ea/scopes" || q.url === "/v2/scopes") { r.statusCode = 302; r.setHeader("location", "/reference/scopes"); r.end(); }
    else html("<p>Scopes: boards:read lets an app read boards. boards:write lets an app change boards. Each scope is requested on the authorization screen.</p>")(q, r);
  });
  try {
    const store = new SourceStore({ rules, deps, scope: { officialHosts: [], officialApexes: ["p.test"], officialPathPrefixes: [] } });
    const first = await store.fetch(`http://p.test:${f.port}/reference/scopes`, { requestedBy: "search" });
    const second = await store.fetch(`http://p.test:${f.port}/ea/scopes`, { requestedBy: "crawl" });
    assert.equal(second.id, first.id, "the retained record, under its own historical id");
    assert.equal(store.all().length, 1);
    assert.equal(store.stats.networkCalls, 2, "the redirect could only be known by asking: that request is still counted");
    assert.ok(first.aliases.includes(`http://p.test:${f.port}/ea/scopes`));
    assert.deepEqual(first.provenance.redirectAliases?.map((a) => [a.url, a.requestedBy]), [[`http://p.test:${f.port}/ea/scopes`, "crawl"]]);
    assert.ok(first.provenance.redirectAliases?.[0]!.redirectChain.length, "its own redirect hops are kept for verification");
    const hits = f.hits();
    const again = await store.fetch(`http://p.test:${f.port}/ea/scopes`);
    assert.equal(again.id, first.id);
    assert.equal(f.hits(), hits, "a later lookup by the aliased address makes no request");
  } finally { await f.close(); }
});

test("a failed, cut-off or different first copy is never the target of an alias: the later copy is retained as before", async () => {
  let body = "<p>Old text of the page, long enough to be read as documentation by the store and the run.</p>";
  const f = await fixture((q, r) => {
    if (q.url === "/missing") { r.statusCode = 404; r.end("no"); return; }
    if (q.url === "/to-missing") { r.statusCode = 302; r.setHeader("location", "/missing"); r.end(); return; }
    if (q.url === "/alias") { r.statusCode = 302; r.setHeader("location", "/page"); r.end(); return; }
    html(body)(q, r);
  });
  try {
    const store = new SourceStore({ rules, deps });
    const failed = await store.fetch(`http://p.test:${f.port}/missing`);
    const viaRedirect = await store.fetch(`http://p.test:${f.port}/to-missing`);
    assert.notEqual(viaRedirect.id, failed.id, "a failed page is never aliased");
    const page = await store.fetch(`http://p.test:${f.port}/page`);
    body = "<p>New text: the page changed between the two requests, so the copies differ and both are kept.</p>";
    const changed = await store.fetch(`http://p.test:${f.port}/alias`);
    assert.notEqual(changed.id, page.id, "different content is never merged");
    const small = new SourceStore({ rules, deps, maxTextBytes: 20 });
    const cut = await small.fetch(`http://p.test:${f.port}/page`);
    assert.equal(cut.truncated, true);
    const cut2 = await small.fetch(`http://p.test:${f.port}/alias`);
    assert.notEqual(cut2.id, cut.id, "a cut-off copy is never aliased");
  } finally { await f.close(); }
});
