// Provider-designated documentation hosts (user decision 2026-12-08). Documentation often lives on a host outside the
// verified domain (for example docs.<brand>api.com). A redirect or link alone proves navigation, not authority, and
// anything the destination says about itself (links back, branding) is under its own control. So another host counts as
// official only when the PROVIDER designates it: at least two distinct official documentation addresses that the
// provider redirects there, with every hop on official hosts or the destination. Open-redirect patterns, catalog and
// user pages never designate. Trust covers only the designated path on that exact host; fetch safety is unchanged.
import { classifySource, isPlaceholderHost, isSharedPlatformHost, normalizeHost, type IdentityScope } from "./classify.ts";
import type { SourceRecord } from "./store.ts";

export interface Designation { host: string; prefixes: string[]; via: string[] }

/** The requested address must itself be documentation. */
const DOC_WORDS = /(developer|\bdocs?\b|documentation|\bapis?\b|reference|guide|oauth|oidc|openid|authori[sz]|\bsdk)/i;
/** A path segment that only forwards elsewhere (open-redirect pattern). */
const REDIRECT_SEGMENT = /^(?:redirect|redir|out|outbound|go|goto|link|links|away|exit|click|track|r)$/i;
/** Listings of other products and partners are not the provider's documentation. */
const CATALOG_SEGMENT = /^(?:app-?integrations?|integrations?|marketplace|directory|partners?|apps?|store|catalog)$/i;
const MIN_DESIGNATIONS = 2;

export function designatedDocHosts(records: readonly SourceRecord[], scope: IdentityScope, max = 2): Designation[] {
  const found = new Map<string, { via: Set<string>; prefixes: Set<string> }>();
  // each requested address counts on its own, with its own redirect hops: the record's own, and any redirect alias
  const arrivals = records.flatMap((r) => [{ r, url: r.url, hops: r.provenance?.redirectChain ?? [] }, ...(r.provenance?.redirectAliases ?? []).map((a) => ({ r, url: a.url, hops: a.redirectChain }))]);
  for (const { r, url, hops } of arrivals) {
    if (r.httpStatus !== 200) continue;
    let from: URL, to: URL;
    try { from = new URL(url); to = new URL(r.finalUrl); } catch { continue; }
    const host = normalizeHost(to.hostname);
    if (normalizeHost(from.hostname) === host || isSharedPlatformHost(host) || isPlaceholderHost(host)) continue;
    // only a host not yet trusted in any way: not official, not a shared platform, not community or user content
    const dest = classifySource(to, scope);
    if (dest.class !== "unverified" || dest.basis !== "host_not_verified") continue;
    // the designating address is the provider's own documentation page
    if (classifySource(from, scope).class !== "official" || from.search || from.hash) continue;
    const segs = from.pathname.split("/").filter(Boolean);
    if (!DOC_WORDS.test(from.pathname) || segs.some((s) => REDIRECT_SEGMENT.test(s) || CATALOG_SEGMENT.test(s))) continue;
    // every hop is on an official host or the destination: no third-party forwarder in between
    const direct = hops.every((h) => { try { const u = new URL(h); return normalizeHost(u.hostname) === host || classifySource(u, scope).class === "official"; } catch { return false; } });
    if (!direct) continue;
    const first = to.pathname.split("/").filter(Boolean)[0];
    const e = found.get(host) ?? { via: new Set<string>(), prefixes: new Set<string>() };
    e.via.add(`${normalizeHost(from.hostname)}${from.pathname.replace(/\/+$/, "")}`);
    e.prefixes.add(first ? `/${first.toLowerCase()}` : "/");
    found.set(host, e);
  }
  return [...found.entries()]
    .filter(([, e]) => e.via.size >= MIN_DESIGNATIONS)
    .sort((a, b) => b[1].via.size - a[1].via.size || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([host, e]) => ({ host, prefixes: [...e.prefixes].sort(), via: [...e.via].sort() }));
}
