// Pure URL helpers for standards-based OAuth discovery and the dummy-client authorize probe.

export const DUMMY_CLIENT_ID = "oauth-launch-guides-dummy-client";
export const DUMMY_REDIRECT = "https://example.invalid/callback";

export type WellKnownKind = "rfc8414" | "oidc" | "rfc9728";

/** Standard well-known URL for an issuer (RFC 8414 / OIDC Discovery) or protected resource (RFC 9728). */
export function wellKnownFor(base: string, kind: WellKnownKind): string {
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
