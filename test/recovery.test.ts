// Recovery of official documentation that arrives as an empty JavaScript shell (R1, owner decisions 2026-12-10):
// the page's own embedded data, else one rendered read of the SAME verified URL through a loopback reader on the
// service lane. Everything runs against the loopback site: nothing leaves the machine, no paid call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { embeddedPageText, parseRendered } from "../src/lib/sources/reader.ts";
import { runResearch } from "../src/lib/research/run.ts";
import { startSite, page, serviceRoutesFor, type Site } from "./helpers/site.ts";
import { buildProvider, scriptedModel, HOST } from "./helpers/provider.ts";
import { FakeLlm } from "./helpers/llm.ts";

const DOC = "Apps are registered in the developer console. Each app receives a client identifier and a client secret. ".repeat(6);
const rendered = (url: string, content = `## Authentication\n\n${DOC}\n\nSee [the console](https://lichessish.test/console) for details.`, extra = "") =>
  `Title: Authentication\n\nURL Source: ${url}\n${extra}\nMarkdown Content:\n${content}`;
const SHELL = `<html><head><title>Docs</title><script src="/static/app.js"></script>${"<meta name=x content=y>".repeat(150)}</head><body><div id="root"></div></body></html>`;

test("a reader reply is accepted only for exactly the URL sent, without a warning, as a document", () => {
  const url = "https://docs.acme.test/api/authentication";
  const ok = parseRendered(rendered(url), url);
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.ok(ok.text.includes("See the console for details."), "link syntax is reduced to its text, so quotes match");
    assert.ok(!ok.text.includes("]("));
    assert.deepEqual(ok.links, ["https://lichessish.test/console"]);
  }
  assert.deepEqual(parseRendered(rendered(url, undefined, "\nWarning: Target URL returned error 404: Not Found\n"), url), { ok: false, reason: "reader_warning" });
  assert.deepEqual(parseRendered(rendered("https://docs.acme.test/api/other"), url), { ok: false, reason: "unexpected_source_url" }, "another page is not this page");
  assert.deepEqual(parseRendered(rendered("https://evil.test/api/authentication"), url), { ok: false, reason: "unexpected_source_url" });
  assert.deepEqual(parseRendered(rendered(url, "Just a moment... Verify you are human. ".repeat(20)), url), { ok: false, reason: "not_a_document" });
  assert.deepEqual(parseRendered(rendered(url, Array.from({ length: 40 }, (_, i) => `[Page ${i}](https://docs.acme.test/p${i})`).join(" ")), url).ok, false, "navigation only");
  assert.deepEqual(parseRendered(rendered(url, "Too short."), url), { ok: false, reason: "too_little_text" });
  assert.deepEqual(parseRendered("Some error text", url), { ok: false, reason: "no_content_marker" });
});

test("embedded page data: only documentation strings are taken, never configuration", () => {
  const data = (props: unknown) => `<html><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: props }, page: "/x" })}</script></body></html>`;
  assert.equal(embeddedPageText(data({})), null, "an empty page-data object (as on developer.vimeo.com) gives nothing");
  assert.equal(embeddedPageText(data({ config: { apiKeyName: "x".repeat(400) }, buildId: "y".repeat(400) })), null, "configuration values are never documentation");
  const text = embeddedPageText(data({ doc: { title: "Auth", content: `<h2>Tokens</h2><p>${DOC}</p>` } }));
  assert.ok(text && text.includes("client identifier") && !text.includes("<p>"));
  assert.equal(embeddedPageText("<html><body>no data</body></html>"), null);
});

async function shellSite(o: { reader?: (site: Site, url: string) => string | undefined; nextData?: boolean } = {}) {
  const site = await startSite();
  const { origin } = buildProvider(site);
  // the API page is an empty JavaScript shell; its text only exists once rendered (or in its embedded data)
  const body = o.nextData
    ? SHELL.replace("</body>", `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { content: `<p>${DOC} Use the Lichessish API to read games.</p>` } } })}</script></body>`)
    : SHELL;
  site.set(HOST, "/docs/api", { body });
  const apiUrl = `${origin}/docs/api`;
  const readerPath = `/${apiUrl}`;
  const reply = o.reader?.(site, apiUrl);
  if (reply !== undefined) site.set("reader.test", readerPath, { headers: { "content-type": "text/plain" }, body: reply });
  return { site, origin, apiUrl };
}
const readerOpts = (site: Site) => ({ enabled: true, baseUrl: site.url("reader.test", "").replace(/\/$/, ""), rules: site.serviceRules, routes: serviceRoutesFor("reader.test", /^\/https?:\/\/.+$/) });

test("a verified official shell is recovered through the reader: same id and classification, labelled rendered, assessed", async () => {
  const { site, apiUrl } = await shellSite({ reader: (_s, url) => rendered(url, `## Lichessish API\n\n${DOC} Use the Lichessish API to read games.`) });
  try {
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [apiUrl] }));
    const p = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps }, reader: readerOpts(site) });
    const src = p.sources.find((s) => s.url === apiUrl);
    assert.ok(src, "the recovered page is retained");
    assert.equal(src!.classification.class, "official", "classified from the official URL, never from the reader");
    assert.equal(src!.provenance.recovery?.method, "rendered_reader");
    assert.ok(src!.text.includes("client identifier"));
    assert.equal(site.log.filter((l) => l.host === "reader.test").length, 1, "one rendered read");
    const entry = p.metrics.diagnostics?.discovery.flatMap((s) => s.entries).find((e) => e.url.endsWith("/docs/api"));
    assert.equal(entry?.outcome, "recovered_rendered");
    assert.equal(entry?.state, "retained+assessed", "the recovered page was retained and shown to the assessor");
    const shown = p.metrics.diagnostics?.assessments?.[0];
    assert.ok(shown?.chosen.some((c) => c.id === src!.id), "the assessment diagnostics name it");
  } finally { await site.close(); }
});

test("a reader error, an unexpected destination or a disabled reader never becomes evidence; the shell stays excluded", async () => {
  for (const reply of [(url: string) => rendered(url, undefined, "\nWarning: Target URL returned error 404: Not Found\n"), () => rendered("https://lichessish.test/elsewhere")]) {
    const { site, apiUrl } = await shellSite({ reader: (_s, url) => reply(url) });
    try {
      const llm = new FakeLlm(scriptedModel(site, { resultUrls: [apiUrl] }));
      const p = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps }, reader: readerOpts(site) });
      assert.ok(!p.sources.some((s) => s.url === apiUrl), "not retained");
      const entry = p.metrics.diagnostics?.discovery.flatMap((s) => s.entries).find((e) => e.url.endsWith("/docs/api"));
      assert.match(entry?.outcome ?? "", /^recovery_failed:(reader_warning|unexpected_source_url)$/);
      assert.equal(entry?.state, "excluded:shell", "fetched with HTTP 200 but not retained, and that is recorded");
    } finally { await site.close(); }
  }
  const { site, apiUrl } = await shellSite();
  try {
    const p = await runResearch("Lichessish", { llm: new FakeLlm(scriptedModel(site, { resultUrls: [apiUrl] })), http: { rules: site.rules, deps: site.deps } });
    assert.ok(!p.sources.some((s) => s.url === apiUrl));
    assert.equal(site.log.filter((l) => l.host === "reader.test").length, 0, "no reader unless composed");
    const entry = p.metrics.diagnostics?.discovery.flatMap((s) => s.entries).find((e) => e.url.endsWith("/docs/api"));
    assert.match(entry?.outcome ?? "", /^recovery_skipped:reader_off|^retrieved_shell:/);
  } finally { await site.close(); }
});

test("embedded documentation is recovered with no extra request; a readable page never triggers recovery", async () => {
  const { site, apiUrl } = await shellSite({ nextData: true, reader: (_s, url) => rendered(url) });
  try {
    const p = await runResearch("Lichessish", { llm: new FakeLlm(scriptedModel(site, { resultUrls: [apiUrl] })), http: { rules: site.rules, deps: site.deps }, reader: readerOpts(site) });
    const src = p.sources.find((s) => s.url === apiUrl);
    assert.equal(src?.provenance.recovery?.method, "embedded_page_data");
    assert.equal(site.log.filter((l) => l.host === "reader.test").length, 0, "embedded data needs no reader");
    const readable = p.sources.find((s) => s.url.endsWith("/docs/oauth"));
    assert.equal(readable?.provenance.recovery, undefined, "a readable page is untouched");
  } finally { await site.close(); }
});

test("rendered reads are capped per run, and a shell fetched twice is recovered once", async () => {
  const site = await startSite();
  try {
    const { origin } = buildProvider(site);
    const urls = Array.from({ length: 7 }, (_, i) => `${origin}/docs/guide-${i}`);
    for (const u of urls) { site.set(HOST, new URL(u).pathname, { body: SHELL }); site.set("reader.test", `/${u}`, { headers: { "content-type": "text/plain" }, body: rendered(u) }); }
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [...urls, urls[0]!] }));
    await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps }, reader: readerOpts(site) });
    const reads = site.log.filter((l) => l.host === "reader.test").map((l) => l.path);
    assert.ok(reads.length >= 1 && reads.length <= 4, `${reads.length} reads`);
    assert.equal(new Set(reads).size, reads.length, "no URL is rendered twice");
  } finally { await site.close(); }
});

test("only an https official page discovered by research is ever sent to the reader; identity and non-official pages never are", async () => {
  const { renderedRead } = await import("../src/lib/sources/reader.ts");
  const { RunGovernor } = await import("../src/lib/net/governor.ts");
  const { defaultLimits } = await import("../src/lib/research/limits.ts");
  const { SERVICE_ROUTES } = await import("../src/lib/net/policy.ts");
  const gov = new RunGovernor(defaultLimits());
  try {
    assert.deepEqual(await renderedRead("http://docs.acme.test/x", gov, { enabled: true }), { ok: false, reason: "not_https" });
    const route = SERVICE_ROUTES.find((r) => r.host === "r.jina.ai")!;
    assert.ok(route.path.test("/https://developer.acme.com/api/authentication"));
    for (const p of ["/http://developer.acme.com/x", "/https://user:pw@developer.acme.com/x", "/https://developer.acme.com:8443/x", "/file:///etc/passwd"]) assert.ok(!route.path.test(p), p);
  } finally { gov.dispose(); }
  // the entered address (identity) is never rendered, and an unofficial page is never rendered
  const { makeRecovery } = await import("../src/lib/research/discovery.ts");
  const fake = { gov: { rules: {}, remainingToHardMs: () => 60_000 }, store: { all: () => [] }, reader: { enabled: true } } as never;
  const recover = makeRecovery(fake);
  const draft = (over: Record<string, unknown>) => ({ requested: "https://acme.test/x", finalUrl: "https://acme.test/x", requestedBy: "discovery", classification: { class: "official", basis: "verified_apex" }, raw: "<html></html>", text: "", bodyBytes: 5000, ...over }) as never;
  assert.deepEqual(await recover(draft({ requestedBy: "identity" })), { kind: "skipped", reason: "requested_by_identity" });
  assert.deepEqual(await recover(draft({ classification: { class: "unverified", basis: "host_not_verified" } })), { kind: "skipped", reason: "not_official" });
});

test("at most the allowed number of rendered reads run at once, even when a new read arrives as one finishes", async () => {
  const { Limiter } = await import("../src/lib/sources/reader.ts");
  const lim = new Limiter(2);
  let active = 0, peak = 0;
  const gates: Array<() => void> = [];
  const task = () => lim.run(async () => { active++; peak = Math.max(peak, active); await new Promise<void>((r) => gates.push(r)); active--; });
  const all = [task(), task(), task()];
  await new Promise((r) => setTimeout(r, 5));
  gates.shift()!(); // the first finishes; a new caller arrives in the same turn
  all.push(task());
  for (let i = 0; i < 20 && gates.length + 0 < 10; i++) { await new Promise((r) => setTimeout(r, 2)); while (gates.length) gates.shift()!(); }
  await Promise.all(all);
  assert.equal(peak, 2);
});

test("a second address that redirects to a page already recovered reuses that recovery: one rendered read, one record", async () => {
  const { SourceStore } = await import("../src/lib/sources/store.ts");
  const final = "https://docs.acme.test/api/auth";
  let recoveries = 0;
  const store = new SourceStore({
    fetcher: async (url) => ({ status: 200, headers: { "content-type": "text/html" }, body: Buffer.from(SHELL), truncated: true, finalUrl: final, redirectChain: url === final ? [] : [url], elapsedMs: 1, remoteAddress: "127.0.0.1" }),
    recover: async () => { recoveries++; return { kind: "recovered", text: `${DOC} Rendered.`, method: "rendered_reader", via: "reader.test", links: [] }; },
  });
  const a = await store.fetch(final, { requestedBy: "discovery" });
  const b = await store.fetch("https://docs.acme.test/old/auth", { requestedBy: "crawl" });
  assert.equal(recoveries, 1, "the redirecting address is not rendered again");
  assert.equal(b.id, a.id, "it becomes an alias of the recovered record");
  assert.equal(a.truncated, false, "a rendered page is complete; the shell's truncation no longer applies");
});
