// A homepage that refuses automated requests (Tesla and WHOOP, 2026-12-12) no longer ends the run when the same provider
// can be proven from another official public page; a refused documentation page may be read once through the reader.
// Everything runs on the loopback site; the "reader" is a loopback host.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveIdentity } from "../src/lib/research/identity.ts";
import { makeRecovery } from "../src/lib/research/discovery.ts";
import { runResearch } from "../src/lib/research/run.ts";
import { normalizeInput } from "../src/lib/research/input.ts";
import { EventSink } from "../src/lib/research/events.ts";
import { RunGovernor } from "../src/lib/net/governor.ts";
import { SourceStore } from "../src/lib/sources/store.ts";
import { parseRendered } from "../src/lib/sources/reader.ts";
import { classifySource } from "../src/lib/sources/classify.ts";
import { defaultLimits } from "../src/lib/research/limits.ts";
import { startSite, page, serviceRoutesFor, type Route, type Site } from "./helpers/site.ts";
import { FakeLlm, reply, fence } from "./helpers/llm.ts";
import { buildProvider, scriptedModel, HOST } from "./helpers/provider.ts";

const HOME = "www.acmeish.test";
const DEV = "developers.acmeish.test";
const DOC = "Register your app in the Acmeish developer portal to receive a client id and client secret for OAuth. The Acmeish API uses access tokens. ".repeat(4);
const BLOCK: Route = { status: 403, body: page("Access Denied", "<p>You don't have permission to access this page on this server.</p><a href='https://cdn-block.test/help'>help</a>") };
const DEVPAGE: Route = { body: page("Acmeish for Developers", `<p>${DOC}</p>`) };
const SHELL: Route = { body: `<html><head><title>Acmeish for Developers</title><script src="/a.js"></script>${"<meta name=x content=y>".repeat(150)}</head><body><div id="root"></div></body></html>` };
const rendered = (source: string, title = "Acmeish", body = `Acmeish makes wearables. ${DOC}`, extra = "") => `Title: ${title}\n\nURL Source: ${source}\n${extra}\nMarkdown Content:\n${body}`;

async function env(o: { routes?: (site: Site) => Array<[string, string, Route]>; docsUrls?: (site: Site) => string[]; results?: (site: Site) => string[]; reader?: boolean; reads?: (site: Site) => Array<[string, string]>; candidates?: (site: Site) => unknown[] } = {}) {
  const site = await startSite();
  const home = site.url(HOME, "/");
  site.set(HOME, "/", BLOCK);
  for (const [h, p, r] of o.routes?.(site) ?? []) site.set(h, p, r);
  for (const [url, body] of o.reads?.(site) ?? []) site.set("reader.test", `/${url}`, { headers: { "content-type": "text/plain" }, body });
  const gov = new RunGovernor(defaultLimits(), { rules: site.rules, deps: site.deps });
  const reader = o.reader === false ? undefined : { enabled: true, baseUrl: site.url("reader.test", "").replace(/\/$/, ""), rules: site.serviceRules, routes: serviceRoutesFor("reader.test", /^\/https?:\/\/.+$/) };
  const events = new EventSink();
  const cand = { name: "Acmeish", provider: "Acmeish", homepageUrl: home, docsUrls: o.docsUrls?.(site) ?? [], apiProduct: "Acmeish API", matchStrength: "exact" };
  const llm = new FakeLlm(() => reply({ text: fence({ candidates: o.candidates?.(site) ?? [cand] }), searchResultUrls: [home, ...(o.results?.(site) ?? [])] }));
  let recovery: ReturnType<typeof makeRecovery>;
  const store = new SourceStore({ fetcher: (url, x) => gov.fetch(url, { kind: "docs", timeoutMs: x.timeoutMs, maxBytes: x.maxBytes, headers: x.headers }), recover: (d) => recovery(d) });
  const ctx = { gov, store, llm, events, secrets: [] as string[], leads: [], failures: [], skipped: [], agentReadable: [], identity: { officialHosts: [], officialApexes: [], officialPathPrefixes: [] } as never, ...(reader ? { reader } : {}) };
  recovery = makeRecovery(ctx as never);
  const resolve = async (input = "Acmeish") => { const n = normalizeInput(input, site.rules); assert.ok(n.ok); return resolveIdentity(n, input, ctx); };
  const asked = (host: string) => site.log.filter((l) => l.host === host);
  return { site, home, store, ctx, events, resolve, asked, done: async () => { gov.dispose(); await site.close(); } };
}
const reason = (e: { events: EventSink }) => e.events.events().filter((x) => x.kind === "identity_candidate").map((x) => x.message).join(" | ");

test("a blocked homepage is verified on the provider's own developer page; the homepage stays the homepage", async () => {
  for (const kind of ["name", "website"]) {
    const e = await env({ routes: () => [[DEV, "/", DEVPAGE]], docsUrls: (s) => [s.url(DEV, "/")] });
    try {
      const r = await e.resolve(kind === "name" ? "Acmeish" : e.home);
      assert.equal(r.status, "resolved", `${kind}: ${reason(e)}`);
      assert.equal(r.canonicalName, "Acmeish", kind);
      assert.equal(r.homepageUrl, e.home, "the canonical homepage is kept");
      assert.ok(r.officialHosts[0] === HOME && r.officialHosts.includes(DEV), JSON.stringify(r.officialHosts));
      assert.deepEqual(r.officialApexes, ["acmeish.test"]);
      assert.equal(e.store.get(r.evidence[0]!)!.finalUrl, e.site.url(DEV, "/"), "the page that verified is the evidence");
      assert.match(reason(e), /homepage_blocked_verified_via_docs/);
      assert.ok(r.assumptions.some((a) => /refused our request \(HTTP 403\)/.test(a)), JSON.stringify(r.assumptions));
      assert.equal(e.asked("reader.test").length, 0, "no rendered read was needed");
    } finally { await e.done(); }
  }
});

test("without docsUrls the developer page is found in the search results, or on the developer host of the same domain", async () => {
  const fromSearch = await env({ routes: () => [[HOME, "/docs/start", DEVPAGE]], results: (s) => [s.url(HOME, "/docs/start")] });
  try { assert.equal((await fromSearch.resolve()).status, "resolved", reason(fromSearch)); } finally { await fromSearch.done(); }
  const guessed = await env({ routes: () => [["developer.acmeish.test", "/", DEVPAGE]] });
  try {
    const r = await guessed.resolve(guessed.home);
    assert.equal(r.status, "resolved", reason(guessed));
    assert.ok(r.officialHosts.includes("developer.acmeish.test"));
  } finally { await guessed.done(); }
});

test("a rate-limited homepage may use the developer page, never the reader", async () => {
  const limited: Route = { status: 429, body: page("Too many requests") };
  const ok = await env({ routes: () => [[HOME, "/", limited], [DEV, "/", DEVPAGE]] });
  try { assert.equal((await ok.resolve()).status, "resolved", reason(ok)); } finally { await ok.done(); }
  const none = await env({ routes: () => [[HOME, "/", limited]], reads: (s) => [[s.url(HOME, "/"), rendered(s.url(HOME, "/"))]] });
  try {
    assert.equal((await none.resolve()).status, "unresolved");
    assert.equal(none.asked("reader.test").length, 0);
  } finally { await none.done(); }
});

test("a rendered read verifies the homepage when no developer page can, asking the reader for the final address", async () => {
  const e = await env({ reads: (s) => [[s.url(HOME, "/"), rendered(s.url(HOME, "/"))]] });
  try {
    const r = await e.resolve();
    assert.equal(r.status, "resolved", reason(e));
    const rec = e.store.get(r.evidence[0]!)!;
    assert.equal(rec.httpStatus, 200);
    assert.equal(rec.provenance.recovery?.originalStatus, 403);
    assert.equal(rec.provenance.recovery?.method, "rendered_reader");
    assert.equal(rec.pageMeta.title, "Acmeish", "title from the rendered page");
    assert.equal(rec.pageMeta.h1, undefined, "nothing of the block page is kept");
    assert.ok(!rec.links.some((l) => l.includes("cdn-block")), JSON.stringify(rec.links));
    assert.equal(e.asked("reader.test").length, 1);
    assert.equal(e.asked("reader.test")[0]!.headers["x-base"], "final");
    assert.match(reason(e), /homepage_blocked_verified_via_reader/);
  } finally { await e.done(); }
});

test("nothing unproven establishes an identity", async () => {
  const devAt = (route: Route, host = DEV, path = "/") => ({ routes: () => [[host, path, route]] as Array<[string, string, Route]>, docsUrls: (s: Site) => [s.url(host, path)], reader: false });
  const read = (title: string, body: string, source?: (s: Site) => string, extra = "") => ({ reads: (s: Site) => [[s.url(HOME, "/"), rendered(source?.(s) ?? s.url(HOME, "/"), title, body, extra)]] as Array<[string, string]> });
  const cases: Array<[string, Parameters<typeof env>[0]]> = [
    ["developer page on another domain", devAt(DEVPAGE, "developers.other.test")],
    ["developer page that redirects off the domain", { ...devAt({ location: "http://developers.other.test/" }), routes: (s: Site) => [[DEV, "/", { location: s.url("developers.other.test", "/") }], ["developers.other.test", "/", DEVPAGE]] }],
    ["forum path", devAt(DEVPAGE, HOME, "/forum/acmeish")],
    ["wrong brand", devAt({ body: page("Other for Developers", "<p>The Other API uses OAuth for developers.</p>") })],
    ["title-only shell", devAt(SHELL)],
    ["sign-in wall", devAt({ body: page("Sign in | Acmeish", "<p>Acmeish developer API. Sign in to continue.</p>") })],
    ["parked page without developer content", devAt({ body: page("acmeish.test is for sale", "<p>Buy the acmeish domain today.</p>") })],
    ["reader warning", read("Acmeish", `Acmeish. ${DOC}`, undefined, "\nWarning: Target URL returned error 403: Forbidden\n")],
    ["reader followed a redirect elsewhere", read("Acmeish", `Acmeish. ${DOC}`, () => "http://parking.other.test/acmeish")],
    ["challenge under a normal title", read("Acmeish", "Acmeish. Verify you are human to continue. ".repeat(10))],
    ["soft not-found page", read("Page not found | Acmeish", `Acmeish. ${DOC}`)],
  ];
  for (const [name, over] of cases) {
    const e = await env(over);
    try { assert.equal((await e.resolve()).status, "unresolved", `${name}: ${reason(e)}`); } finally { await e.done(); }
  }
});

test("a neighbour on an unlisted country suffix never verifies a blocked homepage", async () => {
  const e = await env({ routes: () => [["www.acmeish.com.ar", "/", BLOCK], ["developer.com.ar", "/", DEVPAGE], ["developers.other.com.ar", "/", DEVPAGE]], candidates: (s) => [{ name: "Acmeish", provider: "Acmeish", homepageUrl: s.url("www.acmeish.com.ar", "/"), docsUrls: [s.url("developers.other.com.ar", "/")], matchStrength: "exact" }], results: (s) => [s.url("www.acmeish.com.ar", "/")], reader: false });
  try {
    assert.equal((await e.resolve()).status, "unresolved");
    assert.equal(e.asked("developer.com.ar").length, 0);
    assert.equal(e.asked("developers.other.com.ar").length, 0);
  } finally { await e.done(); }
});

test("a website input that names a product page, or carries a query, is not identified from elsewhere", async () => {
  const product = await env({ routes: () => [[HOME, "/products/band", BLOCK], [DEV, "/", DEVPAGE]] });
  try {
    assert.equal((await product.resolve(product.site.url(HOME, "/products/band"))).status, "unresolved");
    assert.equal(product.asked(DEV).length, 0);
  } finally { await product.done(); }
  const query = await env({ routes: () => [[HOME, "/?session=abc", BLOCK]], reads: (s) => [[s.url(HOME, "/?session=abc"), rendered(s.url(HOME, "/?session=abc"))]] });
  try {
    await query.resolve(query.site.url(HOME, "/?session=abc"));
    assert.equal(query.asked("reader.test").length, 0, "a query never reaches the reader");
  } finally { await query.done(); }
});

test("identity uses at most two rendered reads however many candidates are blocked; an off reader adds no request", async () => {
  const names = ["one", "two", "three"];
  const e = await env({
    routes: () => names.map((n) => [`www.${n}.test`, "/", BLOCK] as [string, string, Route]),
    candidates: (s) => names.map((n) => ({ name: "Acmeish", provider: n, homepageUrl: s.url(`www.${n}.test`, "/"), docsUrls: [], matchStrength: "partial" })),
    results: (s) => names.map((n) => s.url(`www.${n}.test`, "/")),
  });
  try { await e.resolve(); assert.equal(e.asked("reader.test").length, 2, "exactly the two identity reads"); } finally { await e.done(); }
  const off = await env({ reader: false });
  try {
    assert.equal((await off.resolve()).status, "unresolved");
    assert.equal(off.asked(HOME).length, 1, "the homepage is asked once");
  } finally { await off.done(); }
});

// ---- refused official documentation in research ----
async function docs(route: Route, o: { path?: string; host?: string; read?: (url: string) => string; requestedBy?: string } = {}) {
  const site = await startSite();
  const host = o.host ?? DEV;
  const url = site.url(host, o.path ?? "/docs/oauth");
  site.set(host, o.path ?? "/docs/oauth", route);
  site.set("reader.test", `/${url}`, { headers: { "content-type": "text/plain" }, body: o.read?.(url) ?? rendered(url, "OAuth | Acmeish for Developers", `## OAuth\n\n${DOC}`) });
  const gov = new RunGovernor(defaultLimits(), { rules: site.rules, deps: site.deps });
  const scope = { officialHosts: [DEV, HOME], officialApexes: ["acmeish.test"], officialPathPrefixes: [] };
  const state = { gov, events: new EventSink(), identity: scope as never, reader: { enabled: true, baseUrl: site.url("reader.test", "").replace(/\/$/, ""), rules: site.serviceRules, routes: serviceRoutesFor("reader.test", /^\/https?:\/\/.+$/) } } as Record<string, unknown>;
  let recovery: ReturnType<typeof makeRecovery>;
  const store = new SourceStore({ fetcher: (u, x) => gov.fetch(u, { kind: "docs", timeoutMs: x.timeoutMs, maxBytes: x.maxBytes, headers: x.headers }), recover: (d) => recovery(d), scope, classify: (u) => classifySource(u, scope) });
  state["store"] = store;
  recovery = makeRecovery(state as never);
  const rec = await store.fetch(url, { requestedBy: o.requestedBy ?? "crawl" });
  const reads = site.log.filter((l) => l.host === "reader.test").length;
  return { rec, reads, state, done: async () => { gov.dispose(); await site.close(); } };
}
const refused = (over: Partial<Route> = {}): Route => ({ ...BLOCK, ...over });

test("a refused official documentation page is read once through the reader and keeps its provenance", async () => {
  const r = await docs(refused());
  try {
    assert.equal(r.reads, 1);
    assert.equal(r.rec.httpStatus, 200);
    assert.equal(r.rec.classification.class, "official");
    assert.deepEqual([r.rec.provenance.recovery?.method, r.rec.provenance.recovery?.originalStatus], ["rendered_reader", 403]);
    assert.ok(r.rec.text.includes("client secret") && !r.rec.text.includes("permission to access"));
    assert.equal(r.rec.pageMeta.title, "OAuth | Acmeish for Developers");
    assert.ok(!r.rec.links.some((l) => l.includes("cdn-block")));
    assert.equal(r.state["readerReads"], 1, "counted on the shared allowance");
  } finally { await r.done(); }
});

test("a page that asks for sign-in, is rate limited, unofficial, ordinary or not requested by research is never read", async () => {
  const cases: Array<[string, Route, Parameters<typeof docs>[1]]> = [
    ["401", refused({ status: 401 }), {}],
    ["429", refused({ status: 429 }), {}],
    ["Retry-After", refused({ headers: { "retry-after": "60" } }), {}],
    ["WWW-Authenticate", refused({ headers: { "www-authenticate": "Bearer" } }), {}],
    ["exhausted rate limit", refused({ headers: { "x-ratelimit-remaining": "0" } }), {}],
    ["sign-in body", refused({ body: page("Docs", "<p>Please sign in to continue.</p>") }), {}],
    ["unofficial host", refused(), { host: "developers.other.test" }],
    ["ordinary page", refused(), { host: HOME, path: "/wearables" }],
    ["sign-in address", refused(), { path: "/docs/login" }],
    ["query", refused(), { path: "/docs/oauth?key=1" }],
    ["probe", refused(), { requestedBy: "probe" }],
  ];
  for (const [name, route, o] of cases) {
    const r = await docs(route, o);
    try {
      assert.equal(r.reads, 0, name);
      assert.notEqual(r.rec.httpStatus, 200, name);
    } finally { await r.done(); }
  }
});

test("a render that is another page, a wall or an error stays a refusal", async () => {
  for (const [name, read] of [
    ["redirected", (url: string) => rendered(url.replace("/docs/oauth", "/docs"), "Acmeish docs")],
    ["challenge", (url: string) => rendered(url, "Acmeish", "Just a moment. Verify you are human. ".repeat(10))],
    ["not found", (url: string) => rendered(url, "404 Page Not Found", `Acmeish. ${DOC}`)],
  ] as const) {
    const r = await docs(refused(), { read });
    try {
      assert.equal(r.rec.httpStatus, 403, name);
      assert.ok(r.rec.provenance.recovery?.failed, `${name}: ${JSON.stringify(r.rec.provenance.recovery)}`);
    } finally { await r.done(); }
  }
});

test("documentation that only discusses errors, sign-in or CAPTCHAs is accepted", () => {
  const url = "https://developers.acmeish.test/docs/errors";
  const body = `## Errors\n\n${DOC.repeat(5)}\n\nIf a user sees Access Denied or a CAPTCHA, ask them to sign in to continue. A 404 page not found means the resource is gone.`;
  assert.equal(parseRendered(rendered(url, "Error handling | Acmeish", body), url, { refused: true }).ok, true);
  for (const title of ["Sign in with Acmeish | Developers", "Errors"]) assert.equal(parseRendered(rendered(url, title, body), url, { refused: true }).ok, true, title);
});

test("a run whose homepage refuses every request proceeds from the developer page and supports evidence", async () => {
  const site = await startSite();
  buildProvider(site);
  const dev = "developers.lichessish.test";
  site.set(HOST, "/", { ...BLOCK });
  site.set(dev, "/", { body: page("Lichessish for Developers", `<p>The Lichessish API uses OAuth access tokens for developers.</p><a href="${site.url(HOST, "/docs/oauth")}">OAuth docs</a> <a href="${site.url(HOST, "/docs/review")}">App review</a>`) });
  try {
    const scripted = scriptedModel(site, { resultUrls: [`${site.url(HOST, "/docs/oauth")}`, site.url(HOST, "/docs/review")] });
    const llm = new FakeLlm((c) => (c.purpose === "identity_candidates" ? reply({ text: fence({ candidates: [{ name: "Lichessish", provider: "Lichessish", homepageUrl: site.url(HOST, "/"), docsUrls: [site.url(dev, "/")], apiProduct: "Lichessish API", matchStrength: "exact" }] }), searchResultUrls: [site.url(HOST, "/")] }) : scripted(c)));
    const p = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    assert.equal(p.identity.status, "resolved");
    assert.ok(p.sources.some((s) => s.url === site.url(HOST, "/docs/oauth")), p.sources.map((s) => s.url).join(" "));
    assert.ok(!p.sources.some((s) => s.url === site.url(HOST, "/")), "the block page is never a source");
    const identity = p.fields.find((f) => f.field === "application_identity")!;
    assert.match(identity.findings[0]!.text, /developers\.lichessish\.test/, identity.findings[0]?.text);
    assert.doesNotMatch(identity.findings[0]!.text, /retrieving the official homepage/);
  } finally { await site.close(); }
});

// ---- independent review of the change (2026-12-12) ----
test("a render that ends on a forum or user page of the same domain proves nothing", async () => {
  for (const final of ["community.acmeish.test/u/someone", "www.acmeish.test/forum/thread"]) {
    const e = await env({ reads: (s) => [[s.url(HOME, "/"), rendered(s.url(final.split("/")[0]!, final.slice(final.indexOf("/"))))]] });
    try { assert.equal((await e.resolve()).status, "unresolved", `${final}: ${reason(e)}`); } finally { await e.done(); }
  }
});

test("a rendered homepage that goes on to the address lookup is still treated as refused", async () => {
  const site = await env({ reads: (s) => [[s.url(HOME, "/"), rendered(s.url(HOME, "/"), "Welcome", `Acmeish makes wearables. ${DOC} [partner](http://docs.evil.test/x)`)]],
    candidates: (s) => [{ name: "Acmeish", provider: "Acmeish", homepageUrl: s.url(HOME, "/"), docsUrls: ["http://docs.evil.test/x"], matchStrength: "exact" }] });
  try {
    const r = await site.resolve(site.home);
    assert.equal(r.status, "resolved", reason(site));
    assert.ok(!r.officialHosts.includes("docs.evil.test"), JSON.stringify(r.officialHosts));
    assert.ok(r.assumptions.some((a) => /refused our request \(HTTP 403\)/.test(a)), JSON.stringify(r.assumptions));
  } finally { await site.done(); }
});

test("a link-heavy rendered homepage can verify identity: it only has to name the provider", async () => {
  const nav = Array.from({ length: 40 }, (_, i) => `[Menu ${i}](https://cdn.acmeish.test/assets/very/long/path/to/a/menu/entry/number-${i}?campaign=spring)`).join("\n");
  const e = await env({ reads: (s) => [[s.url(HOME, "/"), rendered(s.url(HOME, "/"), "Acmeish", `Acmeish makes wearables for people who train. ${"Sleep, strain and recovery, measured. ".repeat(10)}\n\n${nav}`)]] });
  try { assert.equal((await e.resolve()).status, "resolved", reason(e)); } finally { await e.done(); }
});

test("a header sign-in link does not reject a document; real walls under a brand title are rejected", () => {
  const url = "https://developers.acmeish.test/docs/start";
  const long = `Sign In\n\n${DOC.repeat(6)}`;
  assert.equal(parseRendered(rendered(url, "Start | Acmeish", long), url, { refused: true }).ok, true);
  for (const [title, body] of [["Acmeish | Log In", `Acmeish. ${"Email address and password. ".repeat(20)}`], ["Acmeish", `Pardon Our Interruption. ${"As you were browsing something made us think you were a bot. ".repeat(8)}`], ["Acmeish", `# Sign In\n\n${"Email address and password. ".repeat(20)}`]]) {
    assert.equal(parseRendered(rendered(url, title!, body), url, { refused: true }).ok, false, `${title}: ${body!.slice(0, 40)}`);
  }
});

test("a server that asks us to wait is not asked again for the same page", async () => {
  const e = await env({ routes: () => [[HOME, "/", { ...BLOCK, headers: { "retry-after": "60" } }]] });
  try {
    assert.equal((await e.resolve()).status, "unresolved");
    assert.equal(e.asked(HOME).length, 1, "one direct request");
    assert.equal(e.asked("reader.test").length, 0);
  } finally { await e.done(); }
});

test("developer pages identity could not read are offered to research's recovery, shell or refused", async () => {
  for (const [kind, route] of [["shell", SHELL], ["refused", BLOCK]] as const) {
    const site = await startSite();
    buildProvider(site);
    const dev = "developers.lichessish.test";
    site.set(HOST, "/", { ...BLOCK });
    site.set(dev, "/docs/oauth", { ...route });
    site.set(dev, "/", { body: page("Lichessish for Developers", "<p>The Lichessish API uses OAuth access tokens for developers.</p>") });
    const target = site.url(dev, "/docs/oauth");
    site.set("reader.test", `/${target}`, { headers: { "content-type": "text/plain" }, body: rendered(target, "Lichessish OAuth", `## OAuth\n\nThe Lichessish API issues OAuth access tokens to developers. ${"Register the app first. ".repeat(20)}`) });
    try {
      const scripted = scriptedModel(site, { resultUrls: [] });
      const llm = new FakeLlm((c) => (c.purpose === "identity_candidates" ? reply({ text: fence({ candidates: [{ name: "Lichessish", provider: "Lichessish", homepageUrl: site.url(HOST, "/"), docsUrls: [target, site.url(dev, "/")], matchStrength: "exact" }] }), searchResultUrls: [site.url(HOST, "/")] }) : scripted(c)));
      const p = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps }, reader: { enabled: true, baseUrl: site.url("reader.test", "").replace(/\/$/, ""), rules: site.serviceRules, routes: serviceRoutesFor("reader.test", /^\/https?:\/\/.+$/) } });
      assert.equal(p.identity.status, "resolved", kind);
      const src = p.sources.find((s) => s.url === target);
      assert.equal(src?.provenance.recovery?.method, "rendered_reader", `${kind}: ${p.sources.map((s) => s.url).join(" ")}`);
    } finally { await site.close(); }
  }
});
