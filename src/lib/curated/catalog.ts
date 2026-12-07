// Small known-alias catalog, consulted BEFORE any paid research. It only maps equivalent names and verified websites to
// one canonical product, and sends broad or shared names to a choice. It never merges distinct products or mechanisms.
import { normalizeInput } from "../research/input.ts";

export interface CatalogEntry { id: string; name: string; aliases: string[]; urls: UrlAlias[] }
/** `anyPath`: a host dedicated to the product; otherwise only the root (or the given path prefix) matches. */
export interface UrlAlias { host: string; pathPrefix?: string; anyPath?: boolean }
export interface Choice { label: string; query: string }
interface Ambiguous { names: string[]; urls: UrlAlias[]; message: string; choices: Choice[] }

export const CATALOG: readonly CatalogEntry[] = [
  { id: "gmail", name: "Gmail", aliases: ["gmail", "gmail api", "google gmail"], urls: [{ host: "mail.google.com", anyPath: true }, { host: "gmail.com" }, { host: "developers.google.com", pathPrefix: "/gmail" }, { host: "developers.google.com", pathPrefix: "/workspace/gmail" }] },
  { id: "github-oauth-apps", name: "GitHub OAuth Apps", aliases: ["github oauth app", "github oauth apps", "github oauth"], urls: [{ host: "docs.github.com", pathPrefix: "/en/apps/oauth-apps" }] },
  { id: "github-apps", name: "GitHub Apps", aliases: ["github app", "github apps"], urls: [{ host: "docs.github.com", pathPrefix: "/en/apps/creating-github-apps" }] },
  { id: "slack", name: "Slack", aliases: ["slack", "slack api"], urls: [{ host: "slack.com" }, { host: "api.slack.com", anyPath: true }, { host: "docs.slack.dev", anyPath: true }] },
];

const AMBIGUOUS: readonly Ambiguous[] = [
  { names: ["google", "google workspace"], urls: [{ host: "google.com" }, { host: "workspace.google.com" }], message: "Google has several separate APIs with different requirements. Which one do you mean?", choices: [{ label: "Gmail API", query: "Gmail API" }, { label: "Google Calendar API", query: "Google Calendar API" }, { label: "Google Drive API", query: "Google Drive API" }] },
  { names: ["github"], urls: [{ host: "github.com" }], message: "GitHub has two different app types with different permissions and approval rules. Which one do you mean?", choices: [{ label: "GitHub OAuth Apps", query: "GitHub OAuth Apps" }, { label: "GitHub Apps", query: "GitHub Apps" }] },
];

export type CatalogMatch = { kind: "entry"; entry: CatalogEntry } | { kind: "ambiguous"; message: string; choices: Choice[] } | { kind: "none" };

function urlMatches(u: URL, a: UrlAlias): boolean {
  const host = u.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (host !== a.host) return false;
  const p = u.pathname.toLowerCase().replace(/\/+$/, "");
  if (a.anyPath) return true;
  if (a.pathPrefix) return p === a.pathPrefix || p.startsWith(`${a.pathPrefix}/`);
  return p === "";
}

export function resolveCatalog(raw: string): CatalogMatch {
  const n = normalizeInput(raw);
  if (!n.ok) return { kind: "none" };
  const url = n.kind === "url" ? new URL(n.url) : null;
  const name = n.kind === "name" ? n.name.toLowerCase().replace(/\s+/g, " ").trim() : "";
  const entry = CATALOG.find((e) => (url ? e.urls.some((a) => urlMatches(url, a)) : e.aliases.includes(name)));
  if (entry) return { kind: "entry", entry };
  const amb = AMBIGUOUS.find((x) => (url ? x.urls.some((a) => urlMatches(url, a)) : x.names.includes(name)));
  return amb ? { kind: "ambiguous", message: amb.message, choices: amb.choices } : { kind: "none" };
}
