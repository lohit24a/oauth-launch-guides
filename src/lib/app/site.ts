// Production origin, indexing policy and the discoverability files (robots.txt, sitemap.xml, llms.txt, page metadata).
// Pure and free of Next imports at run time, so Node tests cover it (Node cannot import .tsx). The origin comes only from
// Vercel's production host (never from a request header), and a page opts in to indexing only on the production deployment.
import type { CuratedGuide } from "../curated/registry.ts";

type Env = Record<string, string | undefined>;

export const SITE_NAME = "OAuth Launch Guides";
export const DEFAULT_TITLE = "OAuth Launch Guides: know what it takes to launch";
export const SITE_DESCRIPTION = "Find out what you can test today, what needs approval and what stands between your OAuth integration and production, with the evidence behind every line.";

const HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

/** `https://<production host>`, or null when Vercel's production host is unknown (local builds, tests) or malformed. */
export function siteOrigin(env: Env): string | null {
  const raw = env["VERCEL_PROJECT_PRODUCTION_URL"]?.trim();
  if (!raw) return null;
  const host = raw.replace(/^https:\/\//i, "").replace(/\/+$/, "");
  return HOST.test(host) ? `https://${host}` : null;
}

/** Only the production deployment with a known origin may be indexed; previews and local builds stay noindex. */
export function indexable(env: Env): boolean {
  return env["VERCEL_ENV"] === "production" && siteOrigin(env) !== null;
}

export interface PageMetadata {
  title?: string;
  description: string;
  robots: { index: boolean; follow: boolean };
  alternates?: { canonical: string };
  openGraph?: { type: "website"; siteName: string; title: string; description: string; url: string };
}

/**
 * Metadata for a page that may be indexed. Canonical and Open Graph are absolute and carry the site name on every page (a page's
 * `openGraph` replaces the layout's wholesale). The homepage passes no title and keeps the layout's default.
 */
export function pageMetadata(env: Env, page: { path: string; title?: string; description: string }): PageMetadata {
  const origin = siteOrigin(env);
  const url = origin ? `${origin}${page.path}` : null;
  return {
    ...(page.title ? { title: page.title } : {}),
    description: page.description,
    robots: indexable(env) ? { index: true, follow: true } : { index: false, follow: false },
    ...(url ? { alternates: { canonical: url }, openGraph: { type: "website" as const, siteName: SITE_NAME, title: page.title ?? DEFAULT_TITLE, description: page.description, url } } : {}),
  };
}

export interface ReviewedEntry { slug: string; name: string; reviewedAt: string; recheckAt: string }

const ORDER = ["gmail", "github-oauth-apps", "slack"];
/** The reviewed library in display order, from the current (highest) version of each guide. */
export function reviewedEntries(guides: CuratedGuide[]): ReviewedEntry[] {
  return guides
    .map((g) => ({ slug: g.slug, name: g.ledger.identity.canonicalName ?? g.slug, reviewedAt: g.review.reviewedAt, recheckAt: g.review.recheckAt }))
    .sort((a, b) => (ORDER.indexOf(a.slug) + 1 || 99) - (ORDER.indexOf(b.slug) + 1 || 99) || a.slug.localeCompare(b.slug));
}

/**
 * robots.txt: in production only the API is blocked. Shares stay crawlable on purpose, so a crawler that reaches one sees its
 * noindex header (a robots.txt block would hide it and let an externally linked share be listed by URL alone).
 */
export function robotsRules(env: Env): { rules: { userAgent: string; allow?: string; disallow: string | string[] }; sitemap?: string } {
  const origin = siteOrigin(env);
  if (!indexable(env) || !origin) return { rules: { userAgent: "*", disallow: "/" } };
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/"] }, sitemap: `${origin}/sitemap.xml` };
}

/** The homepage and the reviewed guides at their bare paths (scenario query strings canonicalise to them); empty outside production. */
export function sitemapEntries(env: Env, entries: ReviewedEntry[]): Array<{ url: string; lastModified: string }> {
  const origin = siteOrigin(env);
  if (!indexable(env) || !origin) return [];
  const newest = entries.map((e) => e.reviewedAt).sort().at(-1) ?? "";
  return [{ url: `${origin}/`, lastModified: newest }, ...entries.map((e) => ({ url: `${origin}/guides/${e.slug}`, lastModified: e.reviewedAt }))];
}

/** llms.txt: what the product is and is not, the reviewed guides and how far to trust them. No shares, traces or internal notes. */
export function llmsTxt(env: Env, entries: ReviewedEntry[]): string {
  const origin = siteOrigin(env) ?? "";
  return [
    `# ${SITE_NAME}`,
    "",
    "> Decision support for developers who need to know what it takes to get an OAuth integration live with a provider: what can be tested today, what needs approval and from whom, and what stands between the integration and production, with the evidence behind each line.",
    "",
    "OAuth Launch Guides is decision-support. It is not an OAuth tutorial and not a service that registers apps or implements OAuth for you. Each guide covers one application and lets the reader choose a scenario (what the integration needs to do, who will connect, how data is handled); the verdict is computed by code from labelled evidence.",
    "",
    "## Reviewed guides",
    "",
    ...entries.map((e) => `- [${e.name}](${origin}/guides/${e.slug}): reviewed ${e.reviewedAt}, recheck ${e.recheckAt}`),
    "",
    "## What to know before relying on a guide",
    "",
    "- Every factual claim is labelled Tested (a logged observation), Sourced (a retrieved official page), Reported or Unknown. Unknown means the evidence was not established; it is never filled in with a guess.",
    "- A reviewed guide was read against its sources by a person on the stated date. Provider policies change, so check the recheck date.",
    "- A setup observation describes one configuration on one date and does not generalise to other accounts or workspaces.",
    "- Managed OAuth assessment is not enabled in the current release; guides show it as not assessed.",
    "- Any other application can be researched live from the search box on the homepage. Those guides are labelled AI-generated, are not reviewed by a person, are not indexed and are not listed here; treat an Unknown in them as not established, not as an answer.",
    "",
  ].join("\n");
}

/** Minimal structured data for the homepage; the url is included only when the production origin is known. */
export function webApplicationJsonLd(env: Env): Record<string, unknown> {
  const origin = siteOrigin(env);
  return { "@context": "https://schema.org", "@type": "WebApplication", name: SITE_NAME, description: SITE_DESCRIPTION, applicationCategory: "DeveloperApplication", ...(origin ? { url: origin } : {}) };
}
