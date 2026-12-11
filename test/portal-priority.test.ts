// The official developer portal is read first (2026-12-11). On a live Dexcom run, 32 consumer pages were read and none
// from the verified developer host: its front page scored 0 and was parked, and consumer FAQs scored 6-8 because the
// word "app" in an address counted as developer context.
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkTopic, rankLinks } from "../src/lib/research/discovery.ts";
import { isBackgroundPage } from "../src/lib/research/assess.ts";
import { runResearch } from "../src/lib/research/run.ts";
import type { LlmCall } from "../src/lib/claude/port.ts";
import { startSite, page, type Site } from "./helpers/site.ts";
import { buildProvider, scriptedModel, HOST } from "./helpers/provider.ts";
import { FakeLlm, fence, reply } from "./helpers/llm.ts";

const score = (u: string) => linkTopic(new URL(u)).score;
const DEV = "developers.lichessish.test";

test("the front page of a developer host is a getting-started page, and only for ranking", () => {
  assert.equal(score("https://developers.acme.com/"), 3);
  assert.equal(linkTopic(new URL("https://developers.acme.com/")).topic, "docs");
  assert.equal(score("https://www.acme.com/"), 0, "a corporate front page stays background");
  assert.equal(score("https://help.acme.com/"), 0, "a consumer support site is not a developer host");
  assert.equal(isBackgroundPage("https://developers.acme.com/"), true, "assessment slices are unchanged");
});

test("consumer app words no longer pass for developer documentation", () => {
  const faq = ["how-do-i-download-dexcom-share-apps", "why-does-the-g6-app-ask-permission-to-send-alerts", "main-updates-with-the-new-follow-app", "can-i-share-data-with-my-clinic-using-the-app"];
  for (const f of faq) assert.ok(score(`https://www.acme.com/en-us/faqs/${f}`) <= 1, f);
  assert.ok(score("https://developer.acme.com/docs/authentication") >= 7);
  for (const u of ["https://www.acme.com/app-review-guidelines", "https://www.acme.com/apps/approval-process", "https://www.acme.com/en-us/app-registration"]) assert.ok(score(u) >= 6, `${u} keeps its score: ${score(u)}`);
  assert.ok(score("https://developers.acme.com/documentation/create-an-app") >= 6);
});

test("partnership and partner-intake pages are decisive, below approval and distribution pages", () => {
  for (const u of ["https://www.acme.com/en-us/global-partner-intake-requests", "https://www.acme.com/en-us/partnerships/digital-health-apps"]) assert.equal(score(u), 4, u);
  assert.ok(score("https://www.acme.com/en-us/partnerships/digital-health-apps") < score("https://developer.acme.com/docs/app-review"));
});

test("a page that scores nothing for a topic cannot lead the question it names", () => {
  const picked = rankLinks(["https://www.acme.com/pricing/create-an-app", "https://developers.acme.com/docs/register-an-app"], [], 1, { lead: "registration" });
  assert.deepEqual(picked, ["https://developers.acme.com/docs/register-an-app"]);
});

async function world(over: { docsUrls?: (site: Site) => string[]; home?: (site: Site) => string; extra?: (site: Site) => void; resultUrls?: string[]; limits?: Record<string, unknown> } = {}) {
  const site = await startSite();
  const { origin, home } = buildProvider(site);
  site.set(DEV, "/", { body: page("Lichessish developers", "<p>Developer portal for the Lichessish API: OAuth, apps and sandbox.</p>") });
  site.set(DEV, "/guide/overview", { body: page("Overview", "<p>Overview of the Lichessish API.</p>") });
  if (over.home) site.set(HOST, "/", { body: over.home(site) });
  over.extra?.(site);
  const scripted = scriptedModel(site, { resultUrls: over.resultUrls ?? [] });
  const calls: LlmCall[] = [];
  const llm = new FakeLlm((c) => {
    calls.push(c);
    if (c.purpose === "identity_candidates") return reply({ text: fence({ candidates: [{ name: "Lichessish", provider: "Lichessish", homepageUrl: home, docsUrls: over.docsUrls?.(site) ?? [`${origin}/docs/api`], apiProduct: "Lichessish API", matchStrength: "exact" }] }), searchResultUrls: [home] });
    return scripted(c);
  });
  const packet = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps }, ...(over.limits ? { limits: over.limits as never } : {}) });
  const asked = (host: string) => site.log.filter((l) => l.host === host).map((l) => l.path);
  return { site, packet, calls, asked, close: () => site.close() };
}
const searches = (calls: LlmCall[]) => calls.filter((c) => c.purpose === "official_discovery");
const setupOf = (calls: LlmCall[]) => searches(calls).find((c) => c.user.includes("redirect addresses"))!;
const launchOf = (calls: LlmCall[]) => searches(calls).find((c) => c.user.includes("installing and distributing"))!;

test("a docs address proposed for a verified host is read, though nothing links to it; an unverified or forum address never is", async () => {
  const w = await world({ docsUrls: (s) => [s.url(DEV, "/guide/overview"), s.url("evil-docs.test", "/x"), s.url(HOST, "/forum/t/1")] });
  try {
    assert.ok(w.asked(DEV).includes("/guide/overview"), w.site.log.map((l) => l.host + l.path).join(" "));
    assert.deepEqual(w.asked("evil-docs.test"), []);
    assert.ok(!w.asked(HOST).includes("/forum/t/1"));
  } finally { await w.close(); }
});

test("with a verified developer host, the setup search is aimed at it and the launch search keeps the whole domain", async () => {
  const w = await world({ docsUrls: (s) => [s.url(DEV, "/guide/overview")] });
  try {
    assert.deepEqual(setupOf(w.calls).webSearch!.allowedDomains, [DEV]);
    assert.ok(launchOf(w.calls).webSearch!.allowedDomains!.includes(HOST));
    assert.equal(searches(w.calls).length >= 2, true);
  } finally { await w.close(); }
});

test("without a developer host both searches are unchanged", async () => {
  const w = await world({ docsUrls: () => [] });
  try {
    // the developer host fixture is not linked or proposed here, so the identity does not hold it
    assert.deepEqual(setupOf(w.calls).webSearch!.allowedDomains, launchOf(w.calls).webSearch!.allowedDomains);
    assert.ok(!setupOf(w.calls).webSearch!.allowedDomains!.includes(DEV));
  } finally { await w.close(); }
});

const consumerHome = (s: Site, n = 30) => `<html><head><title>Lichessish • Free Online Chess</title><meta property="og:site_name" content="Lichessish"></head><body><p>Play chess.</p>${Array.from({ length: n }, (_, i) => `<a href="/en-us/faqs/how-do-i-share-data-with-the-app-${i}">faq ${i}</a>`).join(" ")} <a href="${s.url(DEV, "/")}">Developers</a></body></html>`;
const faqPages = (n = 30) => (s: Site) => { for (let i = 0; i < n; i++) s.set(HOST, `/en-us/faqs/how-do-i-share-data-with-the-app-${i}`, { body: page(`FAQ ${i}`, `<p>How to share data in the app, number ${i}.</p>`) }); };

test("the developer portal is read first even when consumer links fill a small request allowance", async () => {
  const w = await world({ home: (s) => consumerHome(s), extra: faqPages(), limits: { http: { maxRequests: 24 } } });
  try {
    assert.ok(w.asked(DEV).includes("/"), w.site.log.map((l) => l.host + l.path).join(" "));
    assert.ok(w.site.log.length <= 24, `the request limit holds: ${w.site.log.length}`);
  } finally { await w.close(); }
});

test("lower-scoring pages are deferred, not excluded: they are still read when there is room", async () => {
  const w = await world({ home: (s) => consumerHome(s, 3), extra: (s) => { faqPages(3)(s); s.set(HOST, "/docs/team", { body: page("Team docs", "<p>Notes for the Lichessish API.</p>") }); } });
  try {
    const paths = w.asked(HOST);
    for (let i = 0; i < 3; i++) assert.ok(paths.includes(`/en-us/faqs/how-do-i-share-data-with-the-app-${i}`), `faq ${i} was read`);
  } finally { await w.close(); }
});

test("partnership pages are fetched first but never beyond the request limit", async () => {
  const w = await world({ home: (s) => `<html><head><title>Lichessish</title></head><body><p>Play chess online with friends and opponents from around the world, in rapid, blitz and classical games.</p>${Array.from({ length: 25 }, (_, i) => `<a href="/partners/programme-${i}">p${i}</a>`).join(" ")}</body></html>`, extra: (s) => { for (let i = 0; i < 25; i++) s.set(HOST, `/partners/programme-${i}`, { body: page(`Partner ${i}`, "<p>Partner programme.</p>") }); }, limits: { http: { maxRequests: 40 } } });
  try {
    assert.ok(w.site.log.length <= 40, String(w.site.log.length));
    assert.ok(w.asked(HOST).some((p) => p.startsWith("/partners/")), `partner pages were read within the limit: ${w.site.log.map((l) => l.host.split(".")[0] + l.path).join(" ")}`);
  } finally { await w.close(); }
});

test("a provider with documentation on its main domain is unaffected", async () => {
  const site = await startSite();
  try {
    buildProvider(site);
    const llm = new FakeLlm(scriptedModel(site));
    await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    assert.ok(site.log.some((l) => l.path === "/docs/oauth"));
    const s = llm.calls.filter((c) => c.purpose === "official_discovery");
    assert.deepEqual(s[0]!.webSearch!.allowedDomains, s[1]!.webSearch!.allowedDomains);
  } finally { await site.close(); }
});

// ---- review fix (2026-12-12): official pages about publishing or distributing an app keep their relevance on a main domain ----
test("pages about publishing, distributing or submitting an app keep their relevance, consumer app pages still do not", () => {
  for (const p of ["/publish-your-app", "/distribute-your-app", "/submit-your-app", "/en-us/publishing-an-app"]) {
    assert.ok(linkTopic(new URL(`https://www.acme.test${p}`)).score >= 6, `${p} keeps its score`);
  }
  for (const p of ["/en-us/faqs/how-do-i-download-the-app", "/en-us/faqs/can-i-share-data-using-the-app", "/en-us/faqs/new-g7-app-features"]) {
    assert.ok(linkTopic(new URL(`https://www.acme.test${p}`)).score <= 1, `${p} stays low`);
  }
});

// ---- review fix (2026-12-12): an address identity proposes passes the same filters as any ranked page ----
test("a proposed docs address that is a sign-in page, a protocol endpoint or carries a client_id is never requested early", async () => {
  const w = await world({ docsUrls: (s) => [s.url(DEV, "/login"), s.url(DEV, "/oauth/authorize"), s.url(DEV, "/guide/overview?client_id=x"), s.url(DEV, "/guide/overview")] });
  try {
    const asked = w.asked(DEV);
    assert.ok(asked.includes("/guide/overview"), "the proper page is read");
    for (const p of ["/login", "/oauth/authorize"]) assert.ok(!asked.includes(p), `${p} is not requested`);
    assert.ok(!asked.some((p) => p.includes("client_id")), "no client_id address is requested from the developer host");
  } finally { await w.close(); }
});
