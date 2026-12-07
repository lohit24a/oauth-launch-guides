// Regressions from the first live web run: the OAuth page was linked from an official docs index but never read,
// because look-alike words and translated copies of one page took the crawl slots.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rankLinks } from "../src/lib/research/discovery.ts";
import { documentedCandidates } from "../src/lib/probes/derive.ts";
import { extractLinks } from "../src/lib/sources/store.ts";
import { normalizeQuoteText } from "../src/lib/evidence/text.ts";
import { runResearch } from "../src/lib/research/run.ts";
import { startSite, page } from "./helpers/site.ts";
import { buildProvider, scriptedModel, HOST } from "./helpers/provider.ts";
import { FakeLlm } from "./helpers/llm.ts";

const www = "https://www.acme.com";
const dev = "https://developer.acme.com";

test("link ranking: an authorization page outranks look-alike words and translated copies", () => {
  const picked = rankLinks([
    `${www}/integrations/apps/zapier`, `${www}/es/integrations/apps/zapier`, `${www}/de/integrations/apps/zapier`,
    `${www}/fr/integrations/apps/zapier`, `${www}/da/integrations/apps/zapier`, `${www}/pt-br/integrations/apps/zapier`,
    `${dev}/api/v1/introduction.md`, `${dev}/api/v1/authorization.md`,
  ], [], 6);
  assert.equal(picked[0], `${dev}/api/v1/authorization.md`);
  assert.deepEqual(picked.filter((u) => u.includes("zapier")), [`${www}/integrations/apps/zapier`], "one copy, the untranslated one");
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
