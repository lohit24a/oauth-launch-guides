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
    const entry = p.metrics.diagnostics?.discovery.flatMap((s) => s.entries).find((e) => e.url.endsWith("/docs/api") && e.outcome !== "dedup");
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
      const entry = p.metrics.diagnostics?.discovery.flatMap((s) => s.entries).find((e) => e.url.endsWith("/docs/api") && e.outcome !== "dedup");
      assert.match(entry?.outcome ?? "", /^recovery_failed:(reader_warning|unexpected_source_url)$/);
      assert.equal(entry?.state, "excluded:shell", "fetched with HTTP 200 but not retained, and that is recorded");
    } finally { await site.close(); }
  }
  const { site, apiUrl } = await shellSite();
  try {
    const p = await runResearch("Lichessish", { llm: new FakeLlm(scriptedModel(site, { resultUrls: [apiUrl] })), http: { rules: site.rules, deps: site.deps } });
    assert.ok(!p.sources.some((s) => s.url === apiUrl));
    assert.equal(site.log.filter((l) => l.host === "reader.test").length, 0, "no reader unless composed");
    const entry = p.metrics.diagnostics?.discovery.flatMap((s) => s.entries).find((e) => e.url.endsWith("/docs/api") && e.outcome !== "dedup");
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

// ---- concurrent recovery under synchronized, gated reader requests (deterministic; no network, no timers) ----
const READER = "https://reader.test";
const shellUrl = (i: number) => `https://docs.acme.test/guide-${i}`;
/** A run state whose reader requests each wait on a gate the test opens, so every interleaving is chosen by the test. */
async function gatedRun(maxReads = 4) {
  const { SourceStore } = await import("../src/lib/sources/store.ts");
  const { makeRecovery } = await import("../src/lib/research/discovery.ts");
  const { DISCOVERY_RULES } = await import("../src/lib/net/policy.ts");
  const gates: Array<{ url: string; open: () => void }> = [];
  const t = { active: 0, peak: 0, reads: [] as string[], pageFetches: [] as string[] };
  const gov = {
    rules: DISCOVERY_RULES, remainingToHardMs: () => 60_000, elapsedMs: () => 0,
    fetch: async (url: string) => {
      const page = url.slice(READER.length + 1);
      t.reads.push(page); t.active++; t.peak = Math.max(t.peak, t.active);
      await new Promise<void>((open) => gates.push({ url: page, open }));
      t.active--;
      return { status: 200, headers: { "content-type": "text/plain" }, body: Buffer.from(rendered(page)), truncated: false, finalUrl: url, redirectChain: [], elapsedMs: 1, remoteAddress: "203.0.113.9" };
    },
  };
  const state = { gov, reader: { enabled: true, baseUrl: READER, maxReads, maxConcurrent: 2 } } as never as Parameters<typeof makeRecovery>[0];
  const recover = makeRecovery(state);
  const store = new SourceStore({
    classify: () => ({ class: "official", basis: "verified_apex" }) as never,
    // /old/* addresses redirect to the matching /guide-* page; every page is an empty JavaScript shell
    fetcher: async (url) => { t.pageFetches.push(url); const final = url.replace("/old/", "/"); return { status: 200, headers: { "content-type": "text/html" }, body: Buffer.from(SHELL), truncated: false, finalUrl: final, redirectChain: final === url ? [] : [url], elapsedMs: 1, remoteAddress: "203.0.113.9" }; },
    recover,
  });
  (state as { store: unknown }).store = store;
  const settle = async () => { for (let i = 0; i < 200; i++) await Promise.resolve(); };
  return { store, gates, t, settle };
}

test("synchronized reader requests: a recovery arriving at ANY microtask offset as a slot frees never makes a third read active", async () => {
  // the hypothesised race: a slot freed by a finishing read is taken by a newcomer before the queued waiter resumes.
  // Sweep the newcomer's arrival from the same synchronous turn as the release through 60 microtasks after it.
  for (let offset = 0; offset <= 60; offset++) {
    const { store, gates, t, settle } = await gatedRun();
    const first = [0, 1, 2].map((i) => store.fetch(shellUrl(i), { requestedBy: "crawl" }));
    await settle();
    assert.equal(t.active, 2, "two reads active, the third waits for a slot");
    gates.shift()!.open(); // one read finishes...
    for (let k = 0; k < offset; k++) await Promise.resolve();
    const late = store.fetch(shellUrl(3), { requestedBy: "crawl" }); // ...and a newcomer arrives offset ticks later
    await settle();
    assert.ok(t.peak <= 2, `offset ${offset}: ${t.peak} reads active at once`);
    while (gates.length) { gates.shift()!.open(); await settle(); }
    await Promise.all([...first, late]);
    assert.equal(t.peak, 2, `offset ${offset}`);
    assert.equal(t.active, 0);
  }
});

test("synchronized reader requests: concurrent recovery stays within 4 reads per run and never renders one document twice", async () => {
  const { store, gates, t, settle } = await gatedRun();
  // 8 distinct shells, each requested twice at once, plus redirecting addresses of two of them, all in one turn
  const urls = Array.from({ length: 8 }, (_, i) => shellUrl(i));
  const calls = [...urls, ...urls, "https://docs.acme.test/old/guide-0", "https://docs.acme.test/old/guide-1"].map((u) => store.fetch(u, { requestedBy: "crawl" }));
  await settle();
  assert.equal(t.active, 2);
  // release reads one at a time, each time firing another shell in the same synchronous turn as the release
  let extra = 8;
  while (gates.length) {
    gates.shift()!.open();
    calls.push(store.fetch(shellUrl(extra++), { requestedBy: "crawl" }));
    await settle();
    assert.ok(t.active <= 2 && t.peak <= 2, `${t.active} active, peak ${t.peak}`);
  }
  const recs = await Promise.all(calls);
  assert.equal(t.reads.length, 4, "the per-run cap of rendered reads holds under concurrency");
  assert.equal(new Set(t.reads).size, 4, `no document rendered twice: ${t.reads.join(", ")}`);
  const recovered = new Set(recs.filter((r) => r.provenance.recovery?.method === "rendered_reader" && !r.provenance.recovery.failed).map((r) => r.id));
  assert.equal(recovered.size, 4, "four distinct recovered records");
  // simultaneous requests of one page share one record; a redirecting address of a recovered page aliases it
  for (let i = 0; i < 8; i++) assert.equal(recs[i]!.id, recs[i + 8]!.id, `duplicate request of ${urls[i]} shares one record`);
  const aliasOf = (i: number) => recs[16 + i]!;
  for (const i of [0, 1]) {
    if (recovered.has(recs[i]!.id)) assert.equal(aliasOf(i).id, recs[i]!.id, `redirect to recovered guide-${i} is an alias, not a second read`);
  }
  const capped = recs.filter((r) => r.provenance.recovery?.skipped === "reader_cap");
  assert.ok(capped.length > 0 && capped.every((r) => !recovered.has(r.id)), "beyond the cap, shells stay excluded with the reason recorded");
});

test("synchronized reader requests: a redirecting address that arrives while its page is still being rendered waits for that read", async () => {
  const { store, gates, t, settle } = await gatedRun();
  const a = store.fetch(shellUrl(0), { requestedBy: "crawl" });
  await settle();
  assert.equal(t.active, 1);
  const b = store.fetch("https://docs.acme.test/old/guide-0", { requestedBy: "crawl" }); // same page, read in flight
  await settle();
  assert.equal(t.reads.length, 1, "no second read of the same document while the first is in flight");
  while (gates.length) { gates.shift()!.open(); await settle(); }
  const [ra, rb] = await Promise.all([a, b]);
  assert.deepEqual(t.reads, [shellUrl(0)]);
  assert.equal(rb.id, ra.id, "the redirecting address becomes an alias of the one recovered record");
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

test("a page skipped for its first requester's reason can still be recovered once by an eligible address, never twice", async () => {
  const { SourceStore } = await import("../src/lib/sources/store.ts");
  const final = "https://docs.acme.test/api/auth";
  const tries: string[] = [];
  const store = new SourceStore({
    fetcher: async (url) => ({ status: 200, headers: { "content-type": "text/html" }, body: Buffer.from(SHELL), truncated: false, finalUrl: final, redirectChain: url === final ? [] : [url], elapsedMs: 1, remoteAddress: "203.0.113.9" }),
    recover: async (d) => { tries.push(d.requestedBy); return d.requestedBy === "identity" ? { kind: "skipped", reason: "requested_by_identity" } : { kind: "recovered", text: `${DOC} Rendered.`, method: "rendered_reader", via: "reader.test", links: [] }; },
  });
  const id = await store.fetch(final, { requestedBy: "identity" });
  assert.equal(id.provenance.recovery?.skipped, "requested_by_identity");
  // two eligible addresses of the same page arrive together: exactly one of them tries
  const [a, b] = await Promise.all([store.fetch("https://docs.acme.test/old/auth", { requestedBy: "crawl" }), store.fetch("https://docs.acme.test/v1/auth", { requestedBy: "crawl" })]);
  assert.deepEqual(tries, ["identity", "crawl"]);
  assert.equal(a.provenance.recovery?.method, "rendered_reader");
  assert.equal(b.id, a.id, "the second address aliases the one recovered record");
});

// ---- 2026-12-11: documentation inside a same-site frame, and text decoding (D12, D15) ----
import { contentFrame, htmlToText } from "../src/lib/sources/store.ts";

const framing = (src: string) => SHELL.replace("</body>", `<iframe src="https://www.googletagmanager.com/ns.html" height="0" width="0" style="display:none;visibility:hidden"></iframe><iframe title="Developer documentation" src="${src}" style="width: 100vw; border: 0"></iframe></body>`);

test("documentation inside a same-site frame is read as its own page, with no rendered read (D12)", async () => {
  const site = await startSite();
  try {
    const { origin } = buildProvider(site);
    site.set(HOST, "/docs/api", { body: framing("/docs/content/api") });
    site.set(HOST, "/docs/content/api", { body: page("API", `<h2>Authentication</h2><p>${DOC} Use the Lichessish API to read games.</p>`) });
    const apiUrl = `${origin}/docs/api`;
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [apiUrl] }));
    const p = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps }, reader: readerOpts(site) });
    const inner = p.sources.find((s) => s.url === `${origin}/docs/content/api`);
    assert.ok(inner, "the framed page is a source under its own address");
    assert.equal(inner!.classification.class, "official");
    assert.equal(inner!.provenance.framedBy, apiUrl);
    assert.ok(inner!.text.includes("client identifier"));
    assert.equal(site.log.filter((l) => l.path === "/docs/content/api").length, 1);
    assert.equal(site.log.filter((l) => l.host === "reader.test" && l.path.endsWith("/docs/api")).length, 0, "no rendered read was needed");
    assert.ok(!p.sources.some((s) => s.url === apiUrl), "the empty outer page is not evidence");
  } finally { await site.close(); }
});

test("only a visible frame of the same site is followed", () => {
  const base = new URL("https://docs.acme.test/guides/a");
  const of = (html: string) => contentFrame(html, base);
  assert.equal(of(`<iframe title="docs" src="/content/a" style="width: 100vw"></iframe>`), "https://docs.acme.test/content/a");
  assert.equal(of(`<iframe src="https://evil.test/content/a"></iframe>`), null, "another origin");
  assert.equal(of(`<iframe src="/guides/a#top"></iframe>`), null, "the page itself");
  assert.equal(of(`<iframe src="/content/a" style="display:none"></iframe>`), null);
  assert.equal(of(`<iframe src="/content/a" hidden></iframe>`), null);
  assert.equal(of(`<iframe src="/content/a" width="0" height="0"></iframe>`), null);
  assert.equal(of(`<noscript><iframe src="/content/a"></iframe></noscript><!-- <iframe src="/content/b"></iframe> -->`), null);
  assert.equal(of(`<iframe src="javascript:alert(1)"></iframe>`), null);
});

test("two pages that frame each other are each requested once", async () => {
  const site = await startSite();
  try {
    const { origin } = buildProvider(site);
    site.set(HOST, "/docs/api", { body: framing("/docs/loop") });
    site.set(HOST, "/docs/loop", { body: framing("/docs/api") });
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [`${origin}/docs/api`] }));
    await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    assert.equal(site.log.filter((l) => l.path === "/docs/api").length, 1);
    assert.equal(site.log.filter((l) => l.path === "/docs/loop").length, 1);
  } finally { await site.close(); }
});

test("a shell on a documentation host designated after it arrived is fetched once more and recovered", async () => {
  const docs = "docs.lichessishapi.test";
  const site = await startSite();
  try {
    buildProvider(site);
    const shell = SHELL.replace("</body>", `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { content: `<p>${DOC} Use the Lichessish API to read games.</p>` } } })}</script></body>`);
    site.set(HOST, "/docs/reference", { location: site.url(docs, "/api/reference") });
    site.set(HOST, "/docs/oauth-guide", { location: site.url(docs, "/api/oauth") });
    site.set(docs, "/api/reference", { body: page("API reference", "<p>Lichessish API reference: apps must register a redirect URL.</p>") });
    site.set(docs, "/api/oauth", { body: shell });
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [site.url(HOST, "/docs/oauth"), site.url(HOST, "/docs/reference"), site.url(HOST, "/docs/oauth-guide")] }));
    const p = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    const got = p.sources.find((x) => new URL(x.finalUrl).pathname === "/api/oauth");
    assert.ok(got, "recovered once its host became official");
    assert.equal(got!.classification.class, "official");
    assert.equal(got!.provenance.recovery?.method, "embedded_page_data");
    assert.equal(site.log.filter((l) => l.host === docs && l.path === "/api/oauth").length, 2);
  } finally { await site.close(); }
});

test("HTML entities are decoded once and hidden e-mail addresses are read as addresses (D15)", () => {
  assert.equal(htmlToText("<p>5 &times; 2 &hellip; &amp;lt; &#x26; &#99999999; &#xD800; &unknown;</p>"), "5 × 2 … &lt; & &#99999999; &#xD800; &unknown;");
  const hidden = (value: string, key = 0x5a) => key.toString(16).padStart(2, "0") + [...Buffer.from(value)].map((b) => (b ^ key).toString(16).padStart(2, "0")).join("");
  const span = (hex: string) => `<a href="/cdn-cgi/l/email-protection#00"><span class="__cf_email__" data-cfemail="${hex}">[email&#160;protected]</span></a>`;
  assert.equal(htmlToText(`<p>Write to ${span(hidden("api@acme.test"))} today</p>`), "Write to api@acme.test today");
  assert.match(htmlToText(`<p>${span(hidden("<script>x</script>"))}</p>`), /\[email protected\]/, "anything that is not an address is left hidden");
});
