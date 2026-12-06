// Hand-curated probe registry. Every probed URL carries the provider documentation URL and a documented string
// that the RUN verifies in retained documentation text before probing. Hosts are never guessed.

export type ProbeKind = "rfc8414" | "oidc" | "rfc9728" | "authorize-dummy" | "console" | "registration-discovery" | "manifest-validate" | "app-create";

export interface ProbeTarget {
  id: string;
  provider: "google-gmail" | "slack" | "github" | "mastodon";
  kind: ProbeKind;
  /** URL that will be fetched with GET (for skipped targets: the documentation page, never the API URL). */
  url: string;
  docUrl: string;
  /** String that must appear in the retained documentation text for this target to be probed. */
  docMustContain: string;
  note?: string;
  skipReason?: string;
}

export const DUMMY_CLIENT_ID = "oauth-launch-guides-dummy-client";
export const DUMMY_REDIRECT = "https://example.invalid/callback";

export function wellKnownFor(base: string, kind: "rfc8414" | "oidc" | "rfc9728"): string {
  const u = new URL(base);
  const path = u.pathname.replace(/\/+$/, "");
  if (kind === "oidc") return `${u.origin}${path}/.well-known/openid-configuration`;
  if (kind === "rfc8414") return `${u.origin}/.well-known/oauth-authorization-server${path}`;
  return `${u.origin}/.well-known/oauth-protected-resource${path}`;
}

export function buildDummyAuthorizeUrl(endpoint: string): string {
  const u = new URL(endpoint);
  u.searchParams.set("client_id", DUMMY_CLIENT_ID);
  u.searchParams.set("redirect_uri", DUMMY_REDIRECT);
  u.searchParams.set("response_type", "code");
  return u.toString();
}

const G_OIDC = "https://developers.google.com/identity/openid-connect/openid-connect";
const G_WEB = "https://developers.google.com/identity/protocols/oauth2/web-server";
const S_OAUTH = "https://docs.slack.dev/authentication/installing-with-oauth/";
const S_SIWS = "https://docs.slack.dev/authentication/sign-in-with-slack/";
const S_MANIFEST = "https://docs.slack.dev/reference/methods/apps.manifest.validate";
const GH_AUTH = "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps";
const GH_CREATE = "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app";
const M_OAUTH = "https://docs.joinmastodon.org/spec/oauth/";
const M_APPS = "https://docs.joinmastodon.org/methods/apps/";

export const TARGETS: ProbeTarget[] = [
  { id: "google-oidc", provider: "google-gmail", kind: "oidc", url: wellKnownFor("https://accounts.google.com", "oidc"), docUrl: G_OIDC, docMustContain: "accounts.google.com/.well-known/openid-configuration" },
  { id: "google-rfc8414", provider: "google-gmail", kind: "rfc8414", url: wellKnownFor("https://accounts.google.com", "rfc8414"), docUrl: G_OIDC, docMustContain: "accounts.google.com", note: "issuer documented in the OIDC doc; RFC 8414 URL derived by the RFC insertion rule. Absence would not mean no OAuth." },
  { id: "google-authorize-dummy", provider: "google-gmail", kind: "authorize-dummy", url: buildDummyAuthorizeUrl("https://accounts.google.com/o/oauth2/v2/auth"), docUrl: G_WEB, docMustContain: "accounts.google.com/o/oauth2/v2/auth" },
  { id: "google-console", provider: "google-gmail", kind: "console", url: "https://console.cloud.google.com/apis/credentials/consent", docUrl: G_WEB, docMustContain: "console.cloud.google.com" },
  { id: "slack-oidc", provider: "slack", kind: "oidc", url: "https://slack.com/.well-known/openid-configuration", docUrl: S_SIWS, docMustContain: "slack.com/.well-known/openid-configuration" },
  { id: "slack-authorize-dummy", provider: "slack", kind: "authorize-dummy", url: buildDummyAuthorizeUrl("https://slack.com/oauth/v2/authorize"), docUrl: S_OAUTH, docMustContain: "slack.com/oauth/v2/authorize" },
  { id: "slack-console", provider: "slack", kind: "console", url: "https://api.slack.com/apps", docUrl: S_OAUTH, docMustContain: "api.slack.com/apps" },
  { id: "slack-manifest-validate", provider: "slack", kind: "manifest-validate", url: S_MANIFEST, docUrl: S_MANIFEST, docMustContain: "apps.manifest.validate", skipReason: "Documented apps.manifest.validate requires a Slack configuration token (app_configurations:write); an automated probe would need a provider credential, which this spike forbids. Human stopping point: obtain an App Configuration Token." },
  { id: "github-authorize-dummy", provider: "github", kind: "authorize-dummy", url: buildDummyAuthorizeUrl("https://github.com/login/oauth/authorize"), docUrl: GH_AUTH, docMustContain: "github.com/login/oauth/authorize" },
  { id: "github-console", provider: "github", kind: "console", url: "https://github.com/settings/applications/new", docUrl: GH_CREATE, docMustContain: "settings/applications/new" },
  { id: "github-metadata", provider: "github", kind: "rfc8414", url: GH_AUTH, docUrl: GH_AUTH, docMustContain: "github.com/login/oauth/authorize", skipReason: "GitHub's retrieved OAuth App documentation names no authorization-server issuer or metadata URL, so an RFC 8414/OIDC/RFC 9728 URL cannot be derived without guessing a host. Not probed; this is not evidence that GitHub lacks OAuth." },
  { id: "mastodon-rfc8414", provider: "mastodon", kind: "rfc8414", url: wellKnownFor("https://mastodon.social", "rfc8414"), docUrl: M_OAUTH, docMustContain: ".well-known/oauth-authorization-server", note: "Mastodon is per-instance; mastodon.social is used as the sample instance." },
  { id: "mastodon-authorize-dummy", provider: "mastodon", kind: "authorize-dummy", url: buildDummyAuthorizeUrl("https://mastodon.social/oauth/authorize"), docUrl: M_OAUTH, docMustContain: "/oauth/authorize" },
  { id: "mastodon-app-create", provider: "mastodon", kind: "app-create", url: M_APPS, docUrl: M_APPS, docMustContain: "/api/v1/apps", skipReason: "Documented POST /api/v1/apps creates an application (resource-creating); never invoked. Human stopping point: register the application in the instance UI or via the API with an authorized account." },
  { id: "mastodon-console", provider: "mastodon", kind: "console", url: "https://mastodon.social/settings/applications", docUrl: M_OAUTH, docMustContain: "settings/applications", note: "only probed if the retained Mastodon docs mention this path" },
];
