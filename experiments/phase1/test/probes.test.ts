import { test } from "node:test";
import assert from "node:assert/strict";
import { wellKnownFor, buildDummyAuthorizeUrl, TARGETS, DUMMY_CLIENT_ID, DUMMY_REDIRECT } from "../src/probes/targets.ts";

test("RFC 8414 well-known URL is derived by inserting the suffix between host and issuer path", () => {
  assert.equal(wellKnownFor("https://mastodon.social", "rfc8414"), "https://mastodon.social/.well-known/oauth-authorization-server");
  assert.equal(wellKnownFor("https://example.com/issuer1", "rfc8414"), "https://example.com/.well-known/oauth-authorization-server/issuer1");
  assert.equal(wellKnownFor("https://example.com/issuer1/", "rfc8414"), "https://example.com/.well-known/oauth-authorization-server/issuer1");
});

test("OIDC discovery URL appends the well-known suffix to the issuer", () => {
  assert.equal(wellKnownFor("https://accounts.google.com", "oidc"), "https://accounts.google.com/.well-known/openid-configuration");
  assert.equal(wellKnownFor("https://example.com/tenant/v2/", "oidc"), "https://example.com/tenant/v2/.well-known/openid-configuration");
});

test("RFC 9728 protected-resource metadata URL inserts the suffix before the resource path", () => {
  assert.equal(wellKnownFor("https://api.example.com/mcp", "rfc9728"), "https://api.example.com/.well-known/oauth-protected-resource/mcp");
  assert.equal(wellKnownFor("https://api.example.com", "rfc9728"), "https://api.example.com/.well-known/oauth-protected-resource");
});

test("dummy authorize URL uses a clearly dummy client id, a reserved .invalid redirect, and no state/secret/PKCE material", () => {
  const u = new URL(buildDummyAuthorizeUrl("https://slack.com/oauth/v2/authorize"));
  assert.equal(u.searchParams.get("client_id"), DUMMY_CLIENT_ID);
  assert.ok(DUMMY_CLIENT_ID.includes("dummy"));
  assert.equal(u.searchParams.get("redirect_uri"), DUMMY_REDIRECT);
  assert.ok(new URL(DUMMY_REDIRECT).hostname.endsWith(".invalid"));
  assert.equal(u.searchParams.get("response_type"), "code");
  assert.equal(u.searchParams.has("client_secret"), false);
  assert.equal(u.searchParams.has("state"), false);
});

test("registry: every probe is a GET with documentation evidence, or is skipped with a stated reason", () => {
  assert.ok(TARGETS.length >= 8);
  for (const t of TARGETS) {
    if (t.skipReason) { assert.ok(t.skipReason.length > 10, `${t.id} skipReason too short`); continue; }
    assert.ok(t.url.startsWith("https://"), t.id);
    assert.ok(t.docUrl.startsWith("https://"), `${t.id} needs a documentation URL`);
    assert.ok(t.docMustContain.length >= 8, `${t.id} needs a documented string to verify`);
  }
});

test("registry never schedules resource-creating or credentialed probes", () => {
  for (const t of TARGETS) {
    if (t.skipReason) { assert.ok(["manifest-validate", "app-create", "rfc8414"].includes(t.kind)); continue; } // skipped targets are never fetched
    assert.ok(!["manifest-validate", "app-create"].includes(t.kind), `${t.id} is credentialed/resource-creating and must be skipped`);
    assert.notEqual(t.kind as string, "register");
    assert.ok(!/\/api\/v1\/apps$/.test(t.url), `${t.id} must not call the Mastodon app-creation endpoint`);
    assert.ok(!/apps\.manifest\.(create|validate)/.test(t.url), `${t.id} must not call manifest APIs`);
  }
});
