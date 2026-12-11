// Regressions from the first live web run: the OAuth page was linked from an official docs index but never read,
// because look-alike words and translated copies of one page took the crawl slots.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rankLinks, isShell, freshPages, linkTopic, pageKey, variantKey } from "../src/lib/research/discovery.ts";
import type { SourceRecord } from "../src/lib/sources/store.ts";
import { documentedCandidates, advertisedCandidates } from "../src/lib/probes/derive.ts";
import { summarizeMetadata } from "../src/lib/probes/observe.ts";
import type { ProbeObservation } from "../src/lib/research/types.ts";
import { extractLinks } from "../src/lib/sources/store.ts";
import { normalizeQuoteText } from "../src/lib/evidence/text.ts";
import { runResearch } from "../src/lib/research/run.ts";
import { startSite, page } from "./helpers/site.ts";
import { buildProvider, scriptedModel, HOST } from "./helpers/provider.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";

const www = "https://www.acme.com";
const dev = "https://developer.acme.com";

test("link ranking: an authorization page outranks look-alike words and translated copies", () => {
  const picked = rankLinks([
    `${www}/help/apps/zapier`, `${www}/es/help/apps/zapier`, `${www}/de/help/apps/zapier`,
    `${www}/fr/help/apps/zapier`, `${www}/da/help/apps/zapier`, `${www}/pt-br/help/apps/zapier`,
    `${dev}/api/v1/introduction.md`, `${dev}/api/v1/authorization.md`,
  ], [], 6);
  assert.equal(picked[0], `${dev}/api/v1/authorization.md`);
  assert.deepEqual(picked.filter((u) => u.includes("zapier")), [`${www}/help/apps/zapier`], "one copy, the untranslated one");
});

test("link ranking: a translation of an already retrieved page is not requested again", () => {
  assert.deepEqual(rankLinks([`${www}/es/help/oauth`, `${www}/pt-br/help/oauth`], [`${www}/help/oauth`], 6), []);
});

test("link ranking: letters inside another word are not a keyword", () => {
  assert.deepEqual(rankLinks([`${www}/zapier`, `${www}/happy-customers`, `${www}/capital`], [], 6), []);
});

test("links on pages found by search are followed BEFORE the first assessment", async () => {
  const site = await startSite();
  try {
    const { origin } = buildProvider(site);
    // reachable only through a page that search returns, not from the homepage
    site.set(HOST, "/docs/index", { body: page("Lichessish docs index", `<p>Index of the developer documentation.</p><a href="/docs/authorization">Authorization</a>`) });
    site.set(HOST, "/docs/authorization", { body: page("Authorization", "<p>OAuth authorization uses scopes and permissions that you register for.</p>") });
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [`${origin}/docs/index`] }));
    await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    const first = llm.calls.find((c) => c.purpose === "field_assessment")!;
    assert.ok(first.user.includes("/docs/authorization |"), "the authorization page is part of the first assessment");
  } finally { await site.close(); }
});

test("link ranking: sign-in and sign-up pages are not documentation", () => {
  assert.deepEqual(rankLinks([`${www}/auth/signup?locale=en`, `${www}/auth/login`, `${www}/users/sign_in`, `${www}/docs/oauth`], [], 6), [`${www}/docs/oauth`]);
});

const ownAcme = (u: URL) => u.hostname === "acme.com" || u.hostname.endsWith(".acme.com");

test("probe candidates: a reference page on an unrelated site is never probed", () => {
  const text = "Send the authorization request to https://app.acme.com/oauth/authorize . The Authorization header is described at https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Authorization for reference.";
  const urls = documentedCandidates([{ id: "src_1", text }], { ownHost: ownAcme }).map((c) => c.url);
  assert.equal(urls.length, 1);
  assert.match(urls[0]!, /^https:\/\/app\.acme\.com\/oauth\/authorize\?/);
});

test("probe candidates: a provider's documented authorization domain on another host stays supported", () => {
  const text = [
    "To sign users in, redirect them to the authorization endpoint https://login.acme-identity.com/common/oauth2/v2.0/authorize with your client id.",
    "The issuer: https://id.acme-identity.com is used for token validation.",
    "Register a new app at https://portal.other-vendor.com/apps before you start.",
  ].join(" ");
  const c = documentedCandidates([{ id: "src_1", text }], { ownHost: ownAcme });
  assert.ok(c.some((x) => x.kind === "authorize-dummy" && x.url.startsWith("https://login.acme-identity.com/common/oauth2/v2.0/authorize?")), "documented OAuth endpoint");
  assert.ok(c.some((x) => x.kind === "rfc8414" && x.url.startsWith("https://id.acme-identity.com/")), "documented issuer");
  assert.ok(!c.some((x) => x.kind === "console"), "another vendor's console is never probed");
});

test("links in markdown do not keep a closing backtick", () => {
  const links = extractLinks("Call `https://api.acme.com/oauth/access_token` with your code.", new URL("https://developer.acme.com/a.md"), "markdown");
  assert.deepEqual(links, ["https://api.acme.com/oauth/access_token"]);
});

test("a quote of the readable words matches a Markdown source that has a link in the middle", () => {
  const source = "developers need to create their applications\nin the [App Management Console](https://app.acme.com/settings)\nand configure a redirect URL.";
  const quote = "create their applications in the App Management Console and configure a redirect URL";
  assert.ok(normalizeQuoteText(source).includes(normalizeQuoteText(quote)));
  assert.ok(normalizeQuoteText(source).includes(normalizeQuoteText("create their applications in the [App Management Console]")), "a quote that keeps only the link brackets");
  assert.ok(!normalizeQuoteText(source).includes(normalizeQuoteText("create their applications in the Admin Console")), "the words must still match exactly");
});

// Live finding: approval and terms pages were linked but scored zero, so they were never read.
test("link ranking: certification, terms, specification and introduction pages are read before catalog pages", () => {
  const picked = rankLinks([
    `${www}/integrations/apps/alpha`, `${www}/integrations/apps/beta`, `${www}/integrations/apps/gamma`, `${www}/integrations/apps/delta`, `${www}/integrations/apps/epsilon`, `${www}/integrations/apps/zeta`,
    `${www}/help/articles/market-your-integration`, `${www}/terms-of-service`, `${dev}/openapi.json`, `${dev}/api/v1/introduction.md`, `${dev}/api/v1/sync.md`,
  ], [], 6);
  for (const must of [`${www}/help/articles/market-your-integration`, `${www}/terms-of-service`, `${dev}/openapi.json`, `${dev}/api/v1/introduction.md`]) assert.ok(picked.includes(must), `${must} in ${picked.join(" ")}`);
});

test("link ranking: documentation kept in one directory is all reachable; there is no per-directory limit (D04)", () => {
  const flat = ["oauth-keys", "oauth-grant-flow", "development-sandboxes", "marketplace-review", "install-your-app", "rate-limits", "token-lifetime", "app-permissions", "register-an-app", "verification", "private-apps", "access-levels", "scopes", "certification", "publish-your-app", "admin-approval", "redirect-uris", "client-credentials", "service-accounts", "distribution"].map((s) => `https://developers.acme.com/documentation/${s}`);
  const picked = rankLinks(flat, [], 30);
  assert.ok(picked.length >= 18, `${picked.length} of 20 taken: ${flat.filter((u) => !picked.includes(u)).join(" ")}`);
});

test("app creation and developer account pages count as registration, whatever the word order", () => {
  for (const slug of ["building-apps-create-new", "create-an-app", "registering-a-developer-account", "apps-creating-your-first"]) {
    assert.equal(linkTopic(new URL(`https://developers.acme.test/documentation/${slug}`)).topic, "registration", slug);
  }
});

test("getting started, quickstart and FAQ pages are followed, though their address names no topic", () => {
  const d = "https://developers.acme.test/docs";
  const picked = rankLinks([`${d}/getting-started/`, `${d}/quickstart`, "https://help.acme.test/knowledge/api-faq-12906", `${d}/team`], [], 10);
  assert.equal(picked.length, 4, picked.join(" "));
  assert.equal(picked[3], `${d}/team`, "a documentation page whose address names no topic is followed, after those that do");
});

test("a tiny script-only page is a shell, a small page with real text is not", () => {
  assert.equal(isShell({ sourceType: "html", textBytes: 20, bodyBytes: 575, textToBodyRatio: 0.035 } as SourceRecord), true);
  assert.equal(isShell({ sourceType: "html", textBytes: 140, bodyBytes: 460, textToBodyRatio: 0.3 } as SourceRecord), false);
});

test("when an official reference is a shell, the next search asks for the published specification", async () => {
  const site = await startSite();
  try {
    const { origin } = buildProvider(site);
    site.set(HOST, "/docs/api", { body: `<html><head><title>API Docs</title><script type="module" src="/assets/index-abc123def456.js"></script><link rel="stylesheet" href="/assets/index-abc123def456.css"><style>html,body{margin:unset}</style><meta name="viewport" content="width=device-width, initial-scale=1.0"><link id="favicon" rel="icon" type="image/svg+xml" href="./assets/favicon-abc123def456.svg"><link rel="preconnect" href="https://lichessish.test" crossorigin></head><body><div id="app"></div></body></html>` });
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [`${origin}/docs/api`] }));
    await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    const later = llm.calls.filter((c) => c.purpose === "official_discovery").slice(2); // after the two stage-1 searches
    assert.ok(later.length > 0, "a follow-up search ran");
    assert.ok(later.some((c) => /OpenAPI specification/.test(c.user)), later.map((c) => c.user).join(" | "));
  } finally { await site.close(); }
});

// Affiliation: another host is probed only when official content declares it; an OAuth-looking path is not enough.
test("probe candidates: an OAuth-looking path on another host without a declaration is not probed", () => {
  const text = "Many services use the same flow; compare https://accounts.other-vendor.com/o/oauth2/auth for an example of authorization. Metadata examples live at https://other-vendor.com/.well-known/openid-configuration .";
  assert.deepEqual(documentedCandidates([{ id: "src_1", text }], { ownHost: ownAcme }), []);
});

test("probe candidates: a published API description declares the authorization server, own or external", () => {
  const own = documentedCandidates([{ id: "src_1", text: "flows:\n  authorizationCode:\n    authorizationUrl: https://acme.com/oauth\n    tokenUrl: https://acme.com/api/token" }], { ownHost: ownAcme });
  assert.ok(own.some((c) => c.kind === "authorize-dummy" && c.url.startsWith("https://acme.com/oauth?")), "a documented endpoint with any path");
  const ext = documentedCandidates([{ id: "src_1", text: '{"flows":{"authorizationCode":{"authorizationUrl":"https://tenant.identity-vendor.com/authorize"}}}' }], { ownHost: ownAcme });
  assert.ok(ext.some((c) => c.url.startsWith("https://tenant.identity-vendor.com/authorize?")), "a declared shared identity provider");
});

test("probe candidates: authorization servers listed by the application's own metadata are followed", () => {
  const meta = summarizeMetadata(JSON.stringify({ resource: "https://api.acme.com", authorization_servers: ["https://login.identity-vendor.com"] }))!;
  const obs = { id: "O-1", kind: "rfc9728", target: "https://api.acme.com/.well-known/oauth-protected-resource", issuerStatus: "documented", metadata: meta } as unknown as ProbeObservation;
  assert.ok(advertisedCandidates([obs]).candidates.some((c) => c.kind === "rfc8414" && c.url === "https://login.identity-vendor.com/.well-known/oauth-authorization-server"));
});

test("probe candidates: 'create their applications in the <console>' offers a console probe", () => {
  const text = "Before getting started, developers need to create their applications in the [App Management Console](https://app.acme.com/settings/app-management) and configure a redirect URL.";
  assert.ok(documentedCandidates([{ id: "src_1", text }], { ownHost: ownAcme }).some((c) => c.kind === "console" && c.url === "https://app.acme.com/settings/app-management"));
});

test("link ranking: protocol endpoints and account pages are not documentation (probes handle endpoints)", () => {
  assert.deepEqual(rankLinks([
    `${dev}/oauth/authorize?client_id=0123&response_type=code`, `${dev}/oauth/access_token`, `${dev}/oauth/register`, `${dev}/.well-known/oauth-protected-resource`,
    `${www}/account/oauth/token`, `${www}/account/oauth/token/create`, `${dev}/api/v1/introduction.md`, `${www}/docs/oauth`,
  ], [], 6), [`${www}/docs/oauth`, `${dev}/api/v1/introduction.md`]);
});

test("documentation retrieval leaves room on each host for the safety probes", async () => {
  const site = await startSite();
  try {
    const { origin } = buildProvider(site);
    // more official pages on one host than the per-host limit allows
    const pages = Array.from({ length: 20 }, (_, i) => `/docs/review-${i}`);
    for (const p of pages) site.set(HOST, p, { body: page("Review", `<p>Review notes ${p}.</p>`) });
    site.set(HOST, "/docs/index", { body: page("Index", pages.map((p) => `<a href="${p}">review</a>`).join(" ")) });
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [`${origin}/docs/index`, `${origin}/docs/oauth`, ...pages.slice(0, 6).map((p) => `${origin}${p}`)] }));
    const packet = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    const probe = packet.observations.find((o) => o.kind === "authorize-dummy");
    assert.ok(probe && typeof probe.status === "number", `the authorization probe ran (${probe?.status})`);
  } finally { await site.close(); }
});

test("link ranking: a three-letter locale copy is one page with its untranslated original; path words are not locales", () => {
  assert.deepEqual(rankLinks([`${www}/fil/docs/oauth`, `${www}/docs/oauth`], [], 6), [`${www}/docs/oauth`]);
  assert.deepEqual(rankLinks([`${www}/fil/docs/oauth`], [`${www}/docs/oauth`], 6), [], "the original was already read");
  assert.deepEqual(rankLinks([`${www}/api/oauth`, `${www}/oauth`], [], 6).sort(), [`${www}/api/oauth`, `${www}/oauth`].sort());
  assert.deepEqual(rankLinks([`${www}/fil/docs/oauth`], [], 6), [`${www}/fil/docs/oauth`], "without an original it cannot be called a copy");
});

// ---- 2026-12-10, from the live Miro benchmark: one key per page, likely twins, ranking by topic, shared claims ----
const ex = "https://developers.acme.test";

test("discovery keys: re-spellings of one page share a key; queries, versions, case, languages and early-access paths stay distinct", () => {
  const k = (s: string) => pageKey(new URL(s));
  assert.equal(k(`${ex}/docs/scopes`), k(`${ex}/docs/scopes/`));
  assert.equal(k(`${ex}/docs/scopes`), k(`${ex}/docs/scopes#list`));
  assert.equal(k(`${ex}/docs/scopes`), k(`${ex}/docs/scopes?utm_source=news&gclid=x`));
  assert.notEqual(k(`${ex}/docs/scopes`), k(`${ex}/docs/scopes.md`), "a Markdown copy is its own request");
  assert.equal(variantKey(new URL(`${ex}/docs/scopes`)), variantKey(new URL(`${ex}/docs/scopes.md`)), "but a likely twin");
  assert.notEqual(variantKey(new URL(`${ex}/docs/scopes.md`)), variantKey(new URL("https://other.acme.test/docs/scopes")), "twins only on the same host");
  assert.notEqual(k(`${ex}/guide?topic=a`), k(`${ex}/guide?topic=b`));
  assert.notEqual(k(`${ex}/v1/scopes`), k(`${ex}/v2/scopes`));
  assert.notEqual(k(`${ex}/docs/Scopes`), k(`${ex}/docs/scopes`), "path case is kept");
  assert.notEqual(k(`${ex}/docs/scopes?lang=fr`), k(`${ex}/docs/scopes`), "a language parameter is kept");
  assert.notEqual(k(`${ex}/acme-ea/reference/scopes`), k(`${ex}/reference/scopes`), "early-access copies stay apart");
});

test("likely twins: one copy a round (Markdown first); a failed, shell or cut-off copy leaves the other recoverable; bounded recovery after a read", () => {
  const page = `${ex}/docs/deploy-an-app`, copy = `${ex}/docs/deploy-an-app.md`;
  assert.deepEqual(rankLinks([page, copy], [], 6), [copy], "the Markdown copy goes first, the HTML one waits");
  assert.deepEqual(rankLinks([page], [copy], 6, { readable: [] }), [page], "the Markdown copy was requested but is not readable: recovery");
  assert.deepEqual(rankLinks([page], [copy], 6, { readable: [copy] }), [], "the Markdown copy was read: the twin is held back");
  assert.deepEqual(rankLinks([page], [copy], 6, { readable: [copy], recover: 1 }), [page], "a gap round may take it into a free slot");
  assert.deepEqual(rankLinks([page], [copy], 6, { pending: [copy], recover: 1 }), [], "a copy in flight on the other path is waited for");
});

test("search results: ranked by the crawl's topics with unscored results kept as fallback; re-spellings and twins are not requested", () => {
  const r = freshPages(
    [`${ex}/blog/news`, `${ex}/docs/enable-api-authentication`, `${ex}/docs/scopes/`, `${ex}/docs/deploy-an-app.md`, `${ex}/docs/deploy-an-app`, `${ex}/guide?topic=a`, `${ex}/guide?topic=b`, `${ex}/docs/oauth?utm_source=x`],
    [`${ex}/docs/oauth`, `${ex}/docs/scopes`], [`${ex}/docs/scopes`]);
  assert.deepEqual(r.pages, [`${ex}/docs/deploy-an-app.md`, `${ex}/docs/enable-api-authentication`, `${ex}/blog/news`, `${ex}/guide?topic=a`, `${ex}/guide?topic=b`]);
  assert.deepEqual(r.skipped.sort(), [`${ex}/docs/deploy-an-app`, `${ex}/docs/oauth?utm_source=x`, `${ex}/docs/scopes/`].sort());
  assert.deepEqual(freshPages([`${ex}/docs/oauth`], [`${ex}/docs/oauth`], []).pages, [`${ex}/docs/oauth`], "an exact repeat is left to the store, which makes no request");
  assert.deepEqual(freshPages([`${ex}/docs/x`], [], [], [`${ex}/docs/x.md`]).pages, [], "a twin the crawl is fetching right now is not requested by search");
});

test("benchmark regression (Miro, 2026-12-09): distribution, scope and listing pages are read before authentication near-duplicates within the same budget", () => {
  const d = "https://developers.miro.com";
  const links = [
    `${d}/docs/enable_api_authentication_from_sdk_authorization`, `${d}/docs/enable-rest-api-authentication-from-miros-web-sdk-authorization-1`,
    `${d}/docs/enable_api_authentication`, `${d}/docs/enable_api_authentication.md`, `${d}/miro-ea/docs/enable_api_authentication`,
    `${d}/docs/create-authorization-request-link`, `${d}/docs/deploy-a-miro-app`, `${d}/reference/scopes`, `${d}/miro-ea/reference/scopes`,
    `${d}/docs/marketplace-listing-guidelines`, `${d}/docs/marketplace-listing-guidelines.md`,
  ];
  const picked = rankLinks(links, [], 6);
  const firstAuth = picked.findIndex((u) => /authenticat|authori[sz]/.test(u));
  for (const must of [`${d}/docs/deploy-a-miro-app`, `${d}/reference/scopes`, `${d}/docs/marketplace-listing-guidelines.md`]) assert.ok(picked.includes(must) && picked.indexOf(must) < firstAuth, `${must} before authentication pages: ${picked.join(" ")}`);
  assert.ok(picked.filter((u) => /authenticat|authori[sz]/.test(u)).length <= 3, "one topic cannot take every slot");
  assert.ok(!picked.includes(`${d}/docs/marketplace-listing-guidelines`), "one copy of a twin pair per round");
});

test("ranking: generic legal and community terms come after developer documentation, a developer agreement in between; none is excluded", () => {
  const t = (p: string) => linkTopic(new URL(`https://acme.test${p}`)).score;
  assert.ok(t("/docs/getting-started-with-oauth") > t("/legal/developer-terms-of-use"));
  assert.ok(t("/legal/developer-terms-of-use") > t("/legal/terms-of-service"));
  assert.ok(t("/legal/terms-of-service") > t("/legal/online-community-terms"));
  assert.ok(t("/legal/online-community-terms") > 0);
});

test("a gap round's missing fields break ties in favour of their topics", () => {
  const d = "https://acme.test/docs";
  assert.deepEqual(rankLinks([`${d}/install-your-app`, `${d}/oauth-scopes`], [], 1), [`${d}/install-your-app`]);
  assert.deepEqual(rankLinks([`${d}/install-your-app`, `${d}/oauth-scopes`], [], 1, { focus: new Set(["scopes"]) }), [`${d}/oauth-scopes`]);
});

// ---- 2026-12-10: tracking twins, installer files and registration pages ----
test("a search result and its tracking-parameter twin take one slot, and the untracked address is the one fetched", () => {
  const d = "https://docs.acme.test/apps";
  const r = freshPages([`${d}/submitting-your-app?utm_source=openai`, `${d}/submitting-your-app`, `${d}/guide?topic=a`, `${d}/guide?topic=b`], [], []);
  assert.deepEqual(r.pages, [`${d}/submitting-your-app`, `${d}/guide?topic=a`, `${d}/guide?topic=b`]);
  assert.deepEqual(r.skipped, [`${d}/submitting-your-app?utm_source=openai`]);
  const lang = freshPages([`${d}/terms?lang=de`, `${d}/terms`], [], []);
  assert.equal(lang.pages.length, 2, "a language or legal parameter is meaningful and stays distinct");
});

test("registration and credential-creation pages have their own topic, ahead of generic authentication for a registration gap", () => {
  const topic = (p: string) => linkTopic(new URL(`https://acme.test${p}`)).topic;
  for (const p of ["/hc/en-us/articles/12427832381457-How-to-create-an-API-app", "/docs/register-an-app", "/docs/app-registration", "/docs/create-an-app", "/docs/creating-a-new-app", "/docs/client-credentials", "/docs/client-id", "/docs/app-credentials", "/docs/developer-console"]) assert.equal(topic(p), "registration", p);
  for (const p of ["/docs/oauth-overview", "/docs/authorization-code-flow", "/docs/create-authorization-request-link"]) assert.equal(topic(p), "auth", p);
  const d = "https://acme.test/docs";
  const links = [`${d}/distribute-your-app`, `${d}/install-links`, `${d}/oauth-scopes`, `${d}/permissions`, `${d}/oauth-overview`, `${d}/register-an-app`];
  assert.ok(!rankLinks(links, [], 3).includes(`${d}/register-an-app`), "without a registration gap, distribution and scopes come first");
  const picked = rankLinks(links, [], 3, { focus: new Set(["registration", "auth"]), lead: "registration" });
  assert.equal(picked[0], `${d}/register-an-app`, "a registration gap takes its first slot for the best registration page, not a generic authentication page");
  assert.ok(picked.includes(`${d}/distribute-your-app`) || picked.includes(`${d}/oauth-scopes`), "other topics keep the remaining slots");
  assert.equal(rankLinks([`${d}/oauth-overview`], [], 3, { lead: "registration" })[0], `${d}/oauth-overview`, "with no registration page, ranking is unchanged");
});

test("installer and binary downloads in search results are never fetched as documentation", async () => {
  const site = await startSite();
  try {
    const { origin } = buildProvider(site);
    site.set(HOST, "/download/Install-Lichessish.dmg", { body: "binary" });
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [`${origin}/docs/oauth`, `${origin}/download/Install-Lichessish.dmg`, `${origin}/download/setup.exe`, `${origin}/download/app.AppImage`] }));
    const p = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    assert.ok(!site.log.some((l) => /\/download\//.test(l.path)), site.log.map((l) => l.path).join(" "));
    assert.ok(p.skipped.some((s) => s.reason === "not_documentation"));
  } finally { await site.close(); }
});

// ---- 2026-12-10: stage-1 registration slot and private-app pages (owner decision) ----
test("private-app pages rank with distribution, not with legal pages; a bare 'private' word does not", () => {
  const t = (p: string) => linkTopic(new URL(`https://acme.test${p}`));
  for (const p of ["/apps/docs/private-apps", "/docs/private-app", "/docs/private-integrations", "/docs/build-private-extensions"]) assert.equal(t(p).topic, "distribution", p);
  assert.ok(t("/apps/docs/private-apps").score > t("/legal/privacy").score);
  for (const p of ["/docs/private-keys", "/docs/private-channels"]) assert.notEqual(t(p).topic, "distribution", p);
});

test("stage-1 search: with a registration lead, the best registration result is fetched even when six better-scored results fill the slots", () => {
  const d = "https://developers.acme.test";
  const better = ["/docs/scopes", "/docs/rate-limits", "/apps/marketplace/submitting-your-app", "/apps/marketplace-guidelines", "/apps/publishing-your-app", "/apps/marketplace/listing-your-app"].map((p) => d + p);
  const urls = [...better, `${d}/data/docs/register-an-app`, `${d}/docs/authorization`];
  assert.ok(!freshPages(urls, [], []).pages.slice(0, 6).includes(`${d}/data/docs/register-an-app`), "without a lead it falls beyond the six slots");
  const led = freshPages(urls, [], [], [], { lead: "registration" });
  assert.equal(led.pages[0], `${d}/data/docs/register-an-app`);
  assert.equal(led.pages.length, urls.length, "nothing is added or dropped; one page moves");
  // the lead is never a skipped twin or a page already requested
  const twin = freshPages([...better, `${d}/data/docs/register-an-app.md`], [`${d}/data/docs/register-an-app`], [`${d}/data/docs/register-an-app`], [], { lead: "registration" });
  assert.ok(!twin.pages.includes(`${d}/data/docs/register-an-app.md`));
  assert.equal(twin.pages[0], better[0], "no registration page left: order unchanged");
});

test("discovery decisions: a page never offered is absent; an offered page says why it was not chosen (F3B)", () => {
  const d = "https://developers.acme.test/docs";
  const notes: Array<[string, string]> = [];
  const drops: string[] = [];
  const links = [`${d}/scopes`, `${d}/api/permissions`, `${d}/v2/scopes`, `${d}/guides/scope-list`, `${d}/oauth-overview`, `${d}/login`, "https://developers.acme.test/team", `${d}/install-links`];
  const picked = rankLinks(links, [`${d}/install-links`], 6, { note: (u, decision) => notes.push([u, decision]), drop: (r) => drops.push(r) });
  const of = (u: string) => notes.find(([x]) => x === u)?.[1];
  for (const u of picked) assert.equal(of(u), "selected");
  assert.equal(of(`${d}/guides/scope-list`), "selected", "no per-topic limit: a fourth page is taken while it still adds something");
  assert.equal(of(`${d}/install-links`), "requested_before");
  assert.equal(of(`${d}/never-linked`), undefined, "never offered: no entry at all");
  assert.ok(drops.includes("filtered") && drops.includes("no_topic"), "a sign-in page and a page with no topic are counted, not listed");
  const cut = rankLinks([`${d}/scopes`, `${d}/install`, `${d}/oauth-overview`], [], 1, { note: (u, decision) => notes.push([u, decision]) });
  assert.equal(cut.length, 1);
  assert.equal(notes.filter(([u, x]) => u === `${d}/oauth-overview` && x === "ranking_cutoff").length, 1);
  const fresh: Array<[string, string]> = [];
  freshPages([`${d}/a.md`, `${d}/a`, `${d}/b?utm_source=x`, `${d}/b`, `${d}/c`], [`${d}/c`], [], [], { note: (u, decision) => fresh.push([u, decision]) });
  assert.deepEqual(fresh.find(([u]) => u === `${d}/a`)?.[1], "twin");
  assert.deepEqual(fresh.find(([u]) => u === `${d}/b?utm_source=x`)?.[1], "twin");
  assert.deepEqual(fresh.find(([u]) => u === `${d}/c`)?.[1], "exact_repeat");
});

test("a full run stores bounded discovery decisions per stage with retrieval outcomes and sanitized addresses (F3B)", async () => {
  const site = await startSite();
  try {
    const { origin } = buildProvider(site);
    site.set(HOST, "/download/app.dmg", { body: "x" });
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [`${origin}/docs/oauth?token=SECRET-VALUE&x=1`, `${origin}/docs/pricing`, `${origin}/download/app.dmg`, site.url("github.com", "/someone/notes")] }));
    const p = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    const stages = p.metrics.diagnostics?.discovery ?? [];
    const search = stages.find((s) => s.stage === "discovery");
    assert.ok(search, stages.map((s) => s.stage).join(","));
    const byPath = (part: string) => search!.entries.find((e) => e.url.includes(part));
    // a general page waits in the search stage and is read by the crawl that follows
    assert.equal(byPath("/docs/pricing")?.decision, "after_consequential_pages");
    const later = stages.find((s) => s.stage === "crawl-after-search")!.entries.find((e) => e.url.includes("/docs/pricing"));
    assert.match(later?.decision ?? "", /^selected/, "picked by the ranking, or read because it was waiting");
    assert.equal(later?.outcome, "retrieved_readable", "a readable page, not just an HTTP 200 (R6)");
    assert.equal(byPath("/download/app.dmg")?.decision, "not_documentation");
    assert.equal(byPath("/someone/notes")?.decision, "not_official");
    assert.ok(!JSON.stringify(stages).includes("SECRET-VALUE"), "query values are never kept");
    assert.ok(byPath("/docs/oauth")?.url.endsWith("?token&x"), byPath("/docs/oauth")?.url);
    assert.ok(stages.some((s) => s.stage === "crawl" && s.offered >= 0));
    for (const s of stages) assert.ok(s.entries.length <= 30 && s.recorded + s.clipped >= s.entries.length);
  } finally { await site.close(); }
});

// ---- 2026-12-10: access-request, token and testing pages; generic legal below docs; topic coverage (R3) ----
test("access-request, personal-token and API-testing pages are scored; plain sharing requests and private keys are not promoted", () => {
  const t = (p: string, host = "help.acme.test") => linkTopic(new URL(`https://${host}${p}`));
  assert.equal(t("/hc/en-us/articles/123-How-to-request-API-upload-access").topic, "review");
  assert.ok(t("/hc/en-us/articles/123-How-to-request-API-upload-access").score > t("/privacy", "acme.test").score, "an API upload-access page ranks above generic privacy");
  assert.equal(t("/docs/api-access-levels").topic, "review");
  assert.equal(t("/docs/apply-for-elevated-access").topic, "review");
  assert.equal(t("/hc/en-us/articles/456-How-to-generate-a-personal-access-token").topic, "auth");
  assert.equal(t("/docs/refresh-tokens").topic, "auth");
  assert.equal(t("/docs/token-lifetime").topic, "auth");
  assert.equal(t("/hc/en-us/articles/789-How-to-test-the-API-on-the-Developer-Site").topic, "auth");
  assert.notEqual(t("/videos/request-access-to-a-video", "acme.test").topic, "review", "a viewer asking to see a video is not developer access");
  assert.notEqual(t("/docs/private-keys").topic, "distribution");
  assert.equal(t("/apps/docs/private-apps").topic, "distribution");
});

test("generic legal and marketing pages rank below developer documentation; developer agreements stay high; none is excluded", () => {
  const t = (p: string) => linkTopic(new URL(`https://acme.test${p}`)).score;
  assert.ok(t("/legal/privacy") < t("/developers/overview"), "generic privacy is below a docs page");
  assert.ok(t("/legal/cookie-policy") > 0, "still discoverable");
  assert.ok(t("/legal/developer-terms-of-use") > t("/developers/overview"), "a developer agreement keeps its place");
  assert.ok(t("/legal/service-terms/api") > t("/developers/overview"), "API terms keep their place");
  // the stage-1 crawl never fills its slots with generic legal or marketing pages, and says why
  const drops: string[] = [];
  const picked = rankLinks(["/legal/terms", "/legal/privacy", "/legal/cookie-policy", "/blog/2025-launch", "/features/security", "/developers/api-guide"].map((p) => `https://acme.test${p}`), [], 6, { minScore: 1, drop: (r) => drops.push(r) });
  assert.equal(picked[0], "https://acme.test/developers/api-guide");
  assert.ok(!picked.some((u) => /\/legal\/|\/blog\//.test(u)), picked.join(" "));
  assert.ok(drops.filter((d) => d === "below_min_score").length >= 3);
});

test("topic coverage: consequential questions without a readable page get a slot before a second page on a covered question", () => {
  const d = "https://developers.acme.test/docs";
  const links = [`${d}/a/scopes`, `${d}/b/scope-reference`, `${d}/c/permissions`, `${d}/d/install-your-app`, `${d}/e/publish-your-app`, `${d}/f/register-an-app`, `${d}/g/request-upload-access`, `${d}/legal/terms`];
  
  const covered = rankLinks(links, [], 4, { covered: new Set<string>() });
  assert.ok(covered.includes(`${d}/f/register-an-app`) && covered.includes(`${d}/g/request-upload-access`), covered.join(" "));
  assert.equal(new Set(covered.map((u) => linkTopic(new URL(u)).topic)).size, 4, "four slots, four questions");
  // a question already answered by a readable page does not get a second slot ahead of an open one
  const already = rankLinks(links, [], 4, { covered: new Set(["scopes"]) });
  assert.ok(already.filter((u) => linkTopic(new URL(u)).topic === "scopes").length <= 1);
  // never a low-value page just to add a topic
  assert.ok(!covered.includes(`${d}/legal/terms`));
  const fresh = freshPages(links, [], [], [], { covered: new Set<string>() }).pages.slice(0, 4);
  assert.ok(fresh.includes(`${d}/f/register-an-app`) && fresh.includes(`${d}/g/request-upload-access`), fresh.join(" "));
});

// ---- 2026-12-11: a live run fetched troubleshooting, payload and changelog pages as one search returned them, and the
// other search's marketplace requirements then found no request left ----
test("general search results wait until the consequential ones are fetched, and are all still read when there is room", async () => {
  const site = await startSite();
  try {
    const { origin } = buildProvider(site);
    const general = Array.from({ length: 12 }, (_, i) => `/docs/troubleshooting-${i}`);
    const consequential = ["/docs/marketplace-requirements", "/docs/app-review-checks", "/docs/create-an-app"];
    for (const p of [...general, ...consequential]) site.set(HOST, p, { body: page(`Lichessish ${p}`, `<p>Notes about ${p} for the Lichessish API.</p>`) });
    const llm = new FakeLlm(scriptedModel(site, { resultUrls: [...general, ...consequential].map((p) => `${origin}${p}`) }));
    const packet = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    const order = site.log.map((l) => l.path);
    const first = (paths: string[]) => paths.map((p) => order.indexOf(p));
    assert.ok(first(general).every((i) => i >= 0), `every general result is read when there is room: ${order.join(" ")}`);
    assert.ok(Math.max(...first(consequential)) < Math.min(...first(general)), order.join(" "));
    const search = packet.metrics.diagnostics!.discovery.find((s) => s.stage === "discovery")!;
    assert.equal(search.entries.find((e) => e.url.includes("/docs/troubleshooting-0"))?.decision, "after_consequential_pages");
  } finally { await site.close(); }
});

test("a waiting result is not fetched again under another spelling from the other search", async () => {
  const site = await startSite();
  try {
    const { origin } = buildProvider(site);
    for (const p of ["/docs/troubleshooting", "/docs/troubleshooting/", "/docs/troubleshooting.md"]) site.set(HOST, p, { body: page("Lichessish troubleshooting", "<p>Troubleshooting notes for the Lichessish API.</p>") });
    const scripted = scriptedModel(site);
    let searches = 0;
    const llm = new FakeLlm((c) => (c.purpose === "official_discovery"
      ? reply({ text: "found", searchResultUrls: searches++ === 0 ? [`${origin}/docs/troubleshooting`] : [`${origin}/docs/troubleshooting/`, `${origin}/docs/troubleshooting.md`] })
      : scripted(c)));
    // without follow-up rounds, which may deliberately try the other copy of a page already read
    await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps }, limits: { rounds: { targeted: 0, gap: 0 } } });
    const asked = site.log.filter((l) => l.path.startsWith("/docs/troubleshooting")).map((l) => l.path);
    assert.equal(asked.length, 1, asked.join(" "));
  } finally { await site.close(); }
});
