// What counts as a provider's own developer-documentation host. One definition for identity, discovery, the run and the
// guide's next action. It controls only a narrowed search, front-page priority and the fallback link, so it is strict:
// a host that is merely linked, shared, or on another domain is never one. Pure: no network, no imports beyond classify.
import { apexOf, isSharedPlatformHost, normalizeHost } from "./classify.ts";

const LABEL = /^(?:developers?|docs|apidocs|devdocs)\./i;
/** By address only: the first label says developer documentation (not dev., api., help. or support.). */
export const isDeveloperHostName = (host: string): boolean => LABEL.test(normalizeHost(host));

/** The verified identity's hosts that are its own developer-documentation hosts. */
export function developerHostsOf(id: { officialHosts: readonly string[]; officialApexes: readonly string[] }): string[] {
  const apexes = id.officialApexes.filter((a) => !isSharedPlatformHost(a));
  return id.officialHosts.map(normalizeHost).filter((h) => isDeveloperHostName(h) && !isSharedPlatformHost(h) && apexes.some((a) => h === a || h.endsWith(`.${a}`)));
}

/** For a guide that has only the homepage: is this host a developer host on the homepage's own domain? */
export function ownDeveloperHost(host: string, homepageUrl: string): boolean {
  let home: string;
  try { home = new URL(homepageUrl).hostname; } catch { return false; }
  const h = normalizeHost(host);
  return isDeveloperHostName(h) && !isSharedPlatformHost(h) && !isSharedPlatformHost(home) && apexOf(h) === apexOf(home);
}
