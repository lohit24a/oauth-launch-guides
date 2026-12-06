import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isPublicIp,
  validateUrl,
  matchServiceRoute,
  findCredentialHeaders,
  DISCOVERY_RULES,
  SERVICE_RULES,
  SERVICE_ROUTES,
} from "../src/net/policy.ts";

const blockedIps: Array<[string, string]> = [
  ["127.0.0.1", "loopback"],
  ["127.255.255.254", "loopback range"],
  ["10.0.0.5", "RFC1918 10/8"],
  ["172.16.0.1", "RFC1918 172.16/12"],
  ["172.31.255.255", "RFC1918 upper"],
  ["192.168.1.1", "RFC1918 192.168/16"],
  ["169.254.169.254", "link-local metadata"],
  ["100.64.0.1", "CGNAT"],
  ["0.0.0.0", "unspecified"],
  ["224.0.0.1", "multicast"],
  ["255.255.255.255", "broadcast"],
  ["192.0.2.1", "TEST-NET-1"],
  ["::1", "IPv6 loopback"],
  ["::", "IPv6 unspecified"],
  ["fc00::1", "IPv6 ULA"],
  ["fd12:3456::1", "IPv6 ULA fd"],
  ["fe80::1", "IPv6 link-local"],
  ["::ffff:127.0.0.1", "IPv4-mapped loopback"],
  ["::ffff:7f00:1", "IPv4-mapped loopback hex form"],
  ["::ffff:10.1.2.3", "IPv4-mapped private"],
  ["ff02::1", "IPv6 multicast"],
  ["not-an-ip", "garbage"],
];
for (const [ip, why] of blockedIps) {
  test(`isPublicIp rejects ${ip} (${why})`, () => assert.equal(isPublicIp(ip), false));
}

const publicIps = ["8.8.8.8", "1.1.1.1", "142.250.80.46", "2606:4700:4700::1111", "2001:4860:4860::8888", "::ffff:8.8.8.8"];
for (const ip of publicIps) {
  test(`isPublicIp accepts ${ip}`, () => assert.equal(isPublicIp(ip), true));
}

const badUrls: Array<[string, string]> = [
  ["ftp://example.com/x", "scheme"],
  ["file:///etc/passwd", "scheme"],
  ["javascript:alert(1)", "scheme"],
  ["https://user:pw@example.com/", "userinfo"],
  ["https://user@example.com/", "userinfo"],
  ["https://example.com:8443/", "port"],
  ["http://example.com:22/", "port"],
  ["https://localhost/", "hostname"],
  ["https://foo.localhost/", "hostname"],
  ["https://printer.local/", "hostname"],
  ["https://intranet.internal/", "hostname"],
  ["http://127.0.0.1/", "loopback literal"],
  ["http://2130706433/", "decimal loopback"],
  ["http://0x7f.1/", "hex loopback"],
  ["http://0177.0.0.1/", "octal loopback"],
  ["http://[::1]/", "ipv6 loopback literal"],
  ["http://[::ffff:127.0.0.1]/", "mapped loopback literal"],
  ["http://169.254.169.254/latest/meta-data/", "metadata literal"],
  ["not a url", "unparseable"],
];
for (const [u, why] of badUrls) {
  test(`validateUrl(discovery) rejects ${u} (${why})`, () => {
    const r = validateUrl(u, DISCOVERY_RULES);
    assert.equal(r.ok, false);
  });
}

test("validateUrl(discovery) accepts a normal https docs URL", () => {
  const r = validateUrl("https://developers.google.com/identity/protocols/oauth2", DISCOVERY_RULES);
  assert.equal(r.ok, true);
});

test("validateUrl(service) rejects plain http and non-443 ports", () => {
  assert.equal(validateUrl("http://backend.composio.dev/api/v3.1/toolkits", SERVICE_RULES).ok, false);
  assert.equal(validateUrl("https://backend.composio.dev:8443/api/v3.1/toolkits", SERVICE_RULES).ok, false);
  assert.equal(validateUrl("https://backend.composio.dev/api/v3.1/toolkits", SERVICE_RULES).ok, true);
});

test("service routes allow only approved host+method+path tuples", () => {
  const ok = (m: string, u: string) => matchServiceRoute(m, new URL(u), SERVICE_ROUTES) !== null;
  assert.equal(ok("GET", "https://backend.composio.dev/api/v3.1/toolkits"), true);
  assert.equal(ok("GET", "https://backend.composio.dev/api/v3.1/toolkits/gmail"), true);
  assert.equal(ok("GET", "https://backend.composio.dev/api/v3.1/toolkits/gmail/scopes"), true);
  assert.equal(ok("GET", "https://backend.composio.dev/api/v3.1/toolkits/gmail/scopes/grant_context"), true);
  assert.equal(ok("POST", "https://backend.composio.dev/api/v3.1/toolkits/gmail/scopes/recommended"), true);
  assert.equal(ok("POST", "https://backend.composio.dev/api/v3.1/toolkits/gmail/scopes/coverage"), true);
  assert.equal(ok("GET", "https://backend.composio.dev/api/v3.1/tools"), true);
  assert.equal(ok("POST", "https://api.anthropic.com/v1/messages"), true);
  assert.equal(ok("POST", "https://api.anthropic.com/v1/messages/count_tokens"), true);
  assert.equal(ok("GET", "https://api.anthropic.com/v1/models"), true);
  // not approved
  assert.equal(ok("DELETE", "https://backend.composio.dev/api/v3.1/toolkits/gmail"), false);
  assert.equal(ok("POST", "https://backend.composio.dev/api/v3.1/custom/toolkits"), false);
  assert.equal(ok("POST", "https://backend.composio.dev/api/v3.1/tool_router/session"), false);
  assert.equal(ok("POST", "https://backend.composio.dev/api/v3.1/tools/execute/GMAIL_SEND_EMAIL"), false);
  assert.equal(ok("GET", "https://backend.composio.dev/api/v3.1/connected_accounts"), false);
  assert.equal(ok("GET", "https://backend.composio.dev/api/v3.1/toolkits/gmail/../../connected_accounts"), false);
  assert.equal(ok("POST", "https://api.anthropic.com/v1/files"), false);
  assert.equal(ok("POST", "https://evil.example.com/v1/messages"), false);
  assert.equal(ok("POST", "https://api.anthropic.com.evil.example/v1/messages"), false);
});

test("findCredentialHeaders flags auth-like headers case-insensitively", () => {
  assert.deepEqual(findCredentialHeaders({ Authorization: "Bearer x" }), ["authorization"]);
  assert.deepEqual(findCredentialHeaders({ "X-API-Key": "k" }), ["x-api-key"]);
  assert.deepEqual(findCredentialHeaders({ Cookie: "a=b" }), ["cookie"]);
  assert.deepEqual(findCredentialHeaders({ "x-user-api-key": "k" }), ["x-user-api-key"]);
  assert.deepEqual(findCredentialHeaders({ Accept: "text/html", "User-Agent": "x" }), []);
});
