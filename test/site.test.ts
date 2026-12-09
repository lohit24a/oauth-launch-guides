// Production origin, the indexing policy and the discoverability files. Everything here is pure, so it runs in Node without Next.
import { test } from "node:test";
import assert from "node:assert/strict";
import config from "../next.config.ts";
import { productionCurated } from "../src/lib/curated/registry.ts";
import { indexable, llmsTxt, pageMetadata, reviewedEntries, robotsRules, sitemapEntries, siteOrigin, webApplicationJsonLd } from "../src/lib/app/site.ts";

const prod = { VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "launch.example.vercel.app" };
const preview = { VERCEL_ENV: "preview", VERCEL_PROJECT_PRODUCTION_URL: "launch.example.vercel.app" };
const reviewed = [
  { slug: "gmail", name: "Gmail", reviewedAt: "2026-12-08", recheckAt: "2027-01-04" },
  { slug: "github-oauth-apps", name: "GitHub OAuth Apps", reviewedAt: "2026-12-09", recheckAt: "2027-01-04" },
  { slug: "slack", name: "Slack", reviewedAt: "2026-12-09", recheckAt: "2027-01-04" },
];

test("the origin comes only from Vercel's production host, always https, never from a path, query or credentials", () => {
  assert.equal(siteOrigin({}), null);
  assert.equal(siteOrigin({ VERCEL_PROJECT_PRODUCTION_URL: "" }), null);
  assert.equal(siteOrigin({ VERCEL_PROJECT_PRODUCTION_URL: "launch.example.vercel.app" }), "https://launch.example.vercel.app");
  assert.equal(siteOrigin({ VERCEL_PROJECT_PRODUCTION_URL: " https://launch.example.vercel.app/ " }), "https://launch.example.vercel.app");
  for (const bad of ["launch.example.vercel.app/evil", "user@launch.example.vercel.app", "launch.example.vercel.app?x=1", "javascript:alert(1)", "a b", "http://[::1]"]) assert.equal(siteOrigin({ VERCEL_PROJECT_PRODUCTION_URL: bad }), null, bad);
});

test("a page is indexable only on the production deployment with a known origin", () => {
  assert.equal(indexable(prod), true);
  assert.equal(indexable(preview), false);
  assert.equal(indexable({ VERCEL_PROJECT_PRODUCTION_URL: "launch.example.vercel.app" }), false);
  assert.equal(indexable({ VERCEL_ENV: "production" }), false);
  assert.equal(indexable({}), false);
});

test("page metadata: canonical and Open Graph are absolute, carry the site name, and only production opts in to indexing", () => {
  const m = pageMetadata(prod, { path: "/guides/gmail", title: "Gmail OAuth launch guide (reviewed)", description: "d" });
  assert.deepEqual(m.robots, { index: true, follow: true });
  assert.equal(m.alternates?.canonical, "https://launch.example.vercel.app/guides/gmail");
  assert.equal(m.openGraph?.url, "https://launch.example.vercel.app/guides/gmail");
  assert.equal(m.openGraph?.siteName, "OAuth Launch Guides");
  assert.equal(m.openGraph?.title, "Gmail OAuth launch guide (reviewed)");
  assert.equal(m.title, "Gmail OAuth launch guide (reviewed)");
  // the homepage keeps the layout's default title (no doubled template) but still names itself in Open Graph
  const home = pageMetadata(prod, { path: "/", description: "d" });
  assert.equal("title" in home, false);
  assert.equal(home.alternates?.canonical, "https://launch.example.vercel.app/");
  assert.ok(home.openGraph?.title && home.openGraph.siteName);
  // preview and local builds stay noindex; without an origin nothing absolute is emitted
  assert.deepEqual(pageMetadata(preview, { path: "/", description: "d" }).robots, { index: false, follow: false });
  const local = pageMetadata({}, { path: "/guides/gmail", description: "d" });
  assert.deepEqual(local.robots, { index: false, follow: false });
  assert.equal(local.alternates, undefined);
  assert.equal(local.openGraph, undefined);
});

test("robots.txt blocks only the API in production (shares stay crawlable so their noindex is seen) and everything elsewhere", () => {
  const r = robotsRules(prod);
  assert.deepEqual(r.rules, { userAgent: "*", allow: "/", disallow: ["/api/"] });
  assert.equal(r.sitemap, "https://launch.example.vercel.app/sitemap.xml");
  assert.ok(!JSON.stringify(r).includes("/g/"), "a robots block on /g/ would hide the noindex header from crawlers");
  const off = robotsRules(preview);
  assert.deepEqual(off.rules, { userAgent: "*", disallow: "/" });
  assert.equal(off.sitemap, undefined);
});

test("the sitemap lists the homepage and the reviewed guides at their bare paths, and is empty outside production", () => {
  const s = sitemapEntries(prod, reviewed);
  assert.deepEqual(s.map((e) => e.url), ["https://launch.example.vercel.app/", "https://launch.example.vercel.app/guides/gmail", "https://launch.example.vercel.app/guides/github-oauth-apps", "https://launch.example.vercel.app/guides/slack"]);
  assert.ok(s.every((e) => !e.url.includes("?") && !e.url.includes("/g/")));
  assert.equal(s.find((e) => e.url.endsWith("/slack"))!.lastModified, "2026-12-09");
  assert.deepEqual(sitemapEntries(preview, reviewed), []);
  assert.deepEqual(sitemapEntries({}, reviewed), []);
});

test("llms.txt states what the product is and is not, lists only the reviewed guides, and exposes no share, trace or credential", () => {
  const t = llmsTxt(prod, reviewed);
  assert.match(t, /^# OAuth Launch Guides\n/);
  assert.match(t, /\n> /);
  for (const g of reviewed) assert.match(t, new RegExp(`\\[${g.name}\\]\\(https://launch\\.example\\.vercel\\.app/guides/${g.slug}\\)`));
  assert.match(t, /reviewed 2026-12-09, recheck 2027-01-04/);
  assert.match(t, /decision-support/i);
  assert.match(t, /not an OAuth tutorial/i);
  assert.match(t, /Unknown/);
  assert.match(t, /Managed OAuth assessment is not enabled/);
  assert.match(t, /researched live from the search box/, "public live research is announced");
  assert.match(t, /AI-generated, are not reviewed by a person, are not indexed/, "generated guides stay distinguished from reviewed ones");
  assert.ok(!/switched off|not available/i.test(t), "no statement that live research is unavailable");
  assert.ok(!/\/g\//.test(t), "no share link");
  assert.ok(!/[A-Za-z0-9_-]{22,}/.test(t.replace(/https:\/\/[^\s)]+/g, "")), "no share-id-shaped token outside URLs");
  assert.ok(!/api[_ -]?key|secret|token|\.research|trace/i.test(t.replace(/OAuth tokens?/gi, "")), "nothing internal");
  // without a known origin the links are relative paths, never a guessed host
  const rel = llmsTxt({}, reviewed);
  assert.match(rel, /\]\(\/guides\/gmail\)/);
  assert.ok(!/https?:\/\//.test(rel));
});

test("the structured data names the site and carries the url only when the origin is known", () => {
  assert.equal(webApplicationJsonLd(prod)["url"], "https://launch.example.vercel.app");
  assert.equal("url" in webApplicationJsonLd({}), false);
  assert.equal(webApplicationJsonLd({})["@type"], "WebApplication");
});

test("reviewed entries are the real library in display order, with the current versions' review dates", () => {
  const entries = reviewedEntries(productionCurated().list());
  assert.deepEqual(entries.map((e) => e.slug), ["gmail", "github-oauth-apps", "slack"]);
  assert.ok(entries.every((e) => e.name.length > 1 && /^\d{4}-\d{2}-\d{2}$/.test(e.reviewedAt) && /^\d{4}-\d{2}-\d{2}$/.test(e.recheckAt)));
  assert.equal(entries.find((e) => e.slug === "slack")!.reviewedAt, productionCurated().latest("slack")!.review.reviewedAt);
});

// ---- next.config.ts headers: noindex only for shares and the API; security headers everywhere ----
type Rule = { source: string; headers: Array<{ key: string; value: string }> };
const matches = (source: string, pathname: string) => source === "/:path*" || pathname === source.replace("/:path*", "") || pathname.startsWith(source.replace(":path*", ""));
const headersFor = async (pathname: string) => {
  const rules = (await config.headers!()) as Rule[];
  return Object.fromEntries(rules.filter((r) => matches(r.source, pathname)).flatMap((r) => r.headers.map((h) => [h.key.toLowerCase(), h.value])));
};

test("X-Robots-Tag noindex applies to shares and the API only; every path keeps the security headers", async () => {
  for (const p of ["/g/abc", "/g", "/api/generate", "/api/share"]) assert.match((await headersFor(p))["x-robots-tag"] ?? "", /noindex/, p);
  for (const p of ["/", "/guides/gmail", "/guides/slack", "/llms.txt", "/robots.txt", "/sitemap.xml"]) assert.equal((await headersFor(p))["x-robots-tag"], undefined, p);
  for (const p of ["/", "/g/abc", "/guides/gmail", "/api/share", "/nope"]) {
    const h = await headersFor(p);
    assert.match(h["content-security-policy"] ?? "", /default-src 'self'/, p);
    assert.equal(h["x-content-type-options"], "nosniff", p);
    assert.equal(h["x-frame-options"], "DENY", p);
    assert.equal(h["referrer-policy"], "no-referrer", p);
  }
});
