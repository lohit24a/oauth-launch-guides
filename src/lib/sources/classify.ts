// Identity-scoped source classification. A hostname alone never establishes an official source:
// official status comes from a VERIFIED identity (apex, exact hosts, or an application path on a shared platform).

export type SourceClass = "official" | "third-party" | "unverified";
export interface Classification { class: SourceClass; basis: string }
export interface IdentityScope {
  /** Exact verified hosts (e.g. a docs host linked from the verified homepage). */
  officialHosts: string[];
  /** Verified apex domains; subdomains are official. Shared-platform apexes are ignored. */
  officialApexes: string[];
  /** Application paths on shared platforms, e.g. { host: "github.com", prefix: "/acme/app" }. */
  officialPathPrefixes: Array<{ host: string; prefix: string }>;
}

const SHARED_EXACT = new Set([
  "github.com", "gist.github.com", "gitlab.com", "bitbucket.org", "codeberg.org", "sites.google.com", "docs.google.com",
  "drive.google.com", "groups.google.com", "storage.googleapis.com", "notion.site", "medium.com", "dev.to", "substack.com",
  "hashnode.dev", "github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev", "herokuapp.com", "web.app",
  "firebaseapp.com", "onrender.com", "fly.dev", "readthedocs.io", "wixsite.com", "blogspot.com", "wordpress.com", "githubusercontent.com",
]);
const SHARED_SUFFIX = [
  ".github.io", ".gitlab.io", ".vercel.app", ".netlify.app", ".pages.dev", ".workers.dev", ".herokuapp.com", ".web.app", ".firebaseapp.com",
  ".onrender.com", ".fly.dev", ".notion.site", ".readthedocs.io", ".wixsite.com", ".blogspot.com", ".wordpress.com", ".substack.com",
  ".hashnode.dev", ".githubusercontent.com", ".s3.amazonaws.com", ".blob.core.windows.net",
];
const COMMUNITY = [
  "reddit.com", "stackoverflow.com", "stackexchange.com", "quora.com", "news.ycombinator.com", "x.com", "twitter.com", "youtube.com",
  "linkedin.com", "facebook.com", "medium.com", "dev.to", "substack.com", "hashnode.dev", "wordpress.com", "blogspot.com",
];
const TWO_SEGMENT_HOSTS = new Set(["github.com", "gitlab.com", "bitbucket.org", "codeberg.org", "gist.github.com"]);
const PROJECT_PAGE_SUFFIX = [".github.io", ".gitlab.io"];
const TWO_LEVEL_PUBLIC_SUFFIXES = new Set(["co.uk", "org.uk", "ac.uk", "com.au", "net.au", "org.au", "co.jp", "co.in", "com.br", "co.nz", "com.cn", "com.mx", "co.za", "com.tr", "com.sg", "co.kr"]);

const USER_CONTENT_FIRST_SEGMENT = /^(?:forums?|community|communities|discuss|discussions?|users?|u|people|profiles?|members?|@[^/]*)$/i;
/** A community or forum subdomain holds user posts, even under the provider's domain or on a host verified as official. */
const USER_CONTENT_SUBDOMAIN = /^(?:community|communities|devcommunity|dev-community|developer-community|forums?|devforums?|discuss|discussions?|answers|ideas|feedback|support-community)$/i;
/** The provider's own documentation or announcement section on such a host (the only part of it that stays official). */
const PROVIDER_SECTION = /^(?:announcements?|docs?|documentation|kb|knowledge-?base|release-?notes|changelog)$/i;
function firstSegment(pathname: string): string { return pathname.split("/").filter(Boolean)[0] ?? ""; }

export function normalizeHost(h: string): string {
  return h.toLowerCase().replace(/\.+$/, "");
}

/** Reserved documentation placeholders (RFC 2606 / RFC 6761): never a real provider host. */
export function isPlaceholderHost(host: string): boolean {
  const h = normalizeHost(host);
  return /(^|\.)(example|invalid)$/.test(h) || /(^|\.)example\.(com|net|org)$/.test(h);
}

export function isSharedPlatformHost(host: string): boolean {
  const h = normalizeHost(host);
  return SHARED_EXACT.has(h) || SHARED_SUFFIX.some((s) => h.endsWith(s));
}

function isCommunityHost(host: string): boolean {
  const h = normalizeHost(host);
  return COMMUNITY.some((d) => h === d || h.endsWith("." + d));
}

/** Approximate registrable domain without a public-suffix list (small two-level suffix table). */
export function apexOf(host: string): string {
  const h = normalizeHost(host).replace(/^www\./, "");
  const labels = h.split(".");
  if (labels.length <= 2 || /^\d+(\.\d+){3}$/.test(h)) return h;
  const lastTwo = labels.slice(-2).join(".");
  return TWO_LEVEL_PUBLIC_SUFFIXES.has(lastTwo) ? labels.slice(-3).join(".") : lastTwo;
}

function segments(pathname: string): string[] {
  return pathname.split("/").filter(Boolean).map((s) => s.toLowerCase());
}

export function entityKeyFor(url: URL): { key: string; shared: boolean; host: string; pathPrefix?: string } {
  const host = normalizeHost(url.hostname);
  const shared = isSharedPlatformHost(host);
  const seg = segments(url.pathname);
  if (!shared) return { key: apexOf(host), shared, host };
  if (TWO_SEGMENT_HOSTS.has(host)) {
    const parts = seg.slice(0, 2);
    const pathPrefix = parts.length ? "/" + parts.join("/") : undefined;
    return { key: [host, ...parts].join("/"), shared, host, pathPrefix };
  }
  if (PROJECT_PAGE_SUFFIX.some((s) => host.endsWith(s))) {
    const parts = seg.slice(0, 1);
    return { key: [host, ...parts].join("/"), shared, host, pathPrefix: parts.length ? "/" + parts[0] : undefined };
  }
  if (SHARED_SUFFIX.some((s) => host.endsWith(s)) && !SHARED_EXACT.has(host)) return { key: host, shared, host };
  const parts = seg.slice(0, 2); // unknown shared host: host + first two segments
  return { key: [host, ...parts].join("/"), shared, host, pathPrefix: parts.length ? "/" + parts.join("/") : undefined };
}

function pathUnder(pathname: string, prefix: string): boolean {
  const p = pathname.toLowerCase().replace(/\/+$/, "");
  const x = prefix.toLowerCase().replace(/\/+$/, "");
  return p === x || p.startsWith(x + "/");
}

export function classifySource(url: URL, scope: IdentityScope | null): Classification {
  const host = normalizeHost(url.hostname);
  if (!scope) return { class: "unverified", basis: "no_verified_identity" };
  if (isCommunityHost(host)) return { class: "third-party", basis: "community_or_user_content_host" };
  if (isSharedPlatformHost(host)) {
    for (const p of scope.officialPathPrefixes) {
      if (normalizeHost(p.host) === host && pathUnder(url.pathname, p.prefix)) return { class: "official", basis: "verified_application_path" };
    }
    return { class: "unverified", basis: "shared_platform_outside_verified_path" };
  }
  // documentation the provider itself designated on another host: only under the designated path (designation.ts)
  for (const p of scope.officialPathPrefixes) {
    if (normalizeHost(p.host) !== host || !pathUnder(url.pathname, p.prefix)) continue;
    if (segments(url.pathname).some((s) => USER_CONTENT_FIRST_SEGMENT.test(s))) return { class: "unverified", basis: "user_content_path_on_official_host" };
    return { class: "official", basis: "designated_documentation_path" };
  }
  const hostOfficial = scope.officialHosts.some((h) => normalizeHost(h) === host);
  const apexOfficial = scope.officialApexes.some((apex) => { const a = normalizeHost(apex); return !isSharedPlatformHost(a) && (host === a || host.endsWith("." + a)); });
  if (hostOfficial || apexOfficial) {
    // forums, user profiles and personal blogs on an official host are user-generated, not the provider's statements
    if (USER_CONTENT_FIRST_SEGMENT.test(firstSegment(url.pathname))) return { class: "unverified", basis: "user_content_path_on_official_host" };
    // ownership of a forum host does not make its posts the provider's statements (ideas from kishlayamishra02/
    // composio-apm-oauth-guides lib/sources.mjs and Muneer320/oauth-atlas lib/research.ts, reimplemented)
    if (apexOf(host) !== host && USER_CONTENT_SUBDOMAIN.test(host.split(".")[0]!) && !PROVIDER_SECTION.test(firstSegment(url.pathname))) return { class: "unverified", basis: "user_content_host_on_official_domain" };
    return { class: "official", basis: hostOfficial ? "verified_official_host" : "verified_apex" };
  }
  return { class: "unverified", basis: "host_not_verified" };
}
