import { test } from "node:test";
import assert from "node:assert/strict";
import { classifySource, entityKeyFor, isSharedPlatformHost, type IdentityScope } from "../src/lib/sources/classify.ts";

const u = (s: string) => new URL(s);
const scope = (over: Partial<IdentityScope> = {}): IdentityScope => ({ officialHosts: [], officialApexes: [], officialPathPrefixes: [], ...over });

test("without a verified identity nothing is official, whatever the host", () => {
  for (const s of ["https://developers.google.com/x", "https://docs.github.com/", "https://lichess.org/api"]) {
    const c = classifySource(u(s), null);
    assert.equal(c.class, "unverified");
    assert.equal(c.basis, "no_verified_identity");
  }
});

test("a verified apex covers itself and its subdomains only (no look-alikes)", () => {
  const sc = scope({ officialApexes: ["lichess.org"] });
  assert.equal(classifySource(u("https://lichess.org/api"), sc).class, "official");
  assert.equal(classifySource(u("https://docs.lichess.org/x"), sc).class, "official");
  assert.equal(classifySource(u("https://evil-lichess.org/"), sc).class, "unverified");
  assert.equal(classifySource(u("https://lichess.org.evil.example/"), sc).class, "unverified");
  assert.equal(classifySource(u("https://lichess.org./api"), sc).class, "official"); // trailing dot
});

test("a verified exact host does not make its parent domain official", () => {
  const sc = scope({ officialHosts: ["docs.example.dev"] });
  assert.equal(classifySource(u("https://docs.example.dev/a"), sc).class, "official");
  assert.equal(classifySource(u("https://example.dev/a"), sc).class, "unverified");
  assert.equal(classifySource(u("https://other.example.dev/a"), sc).class, "unverified");
});

test("shared platforms are official only under the verified application path", () => {
  const sc = scope({ officialPathPrefixes: [{ host: "github.com", prefix: "/acme/app" }] });
  assert.equal(classifySource(u("https://github.com/acme/app"), sc).class, "official");
  assert.equal(classifySource(u("https://github.com/acme/app/issues/5"), sc).class, "official");
  assert.equal(classifySource(u("https://github.com/Acme/App/blob/main/README.md"), sc).class, "official"); // GitHub paths are case-insensitive
  assert.equal(classifySource(u("https://github.com/acme/app-two"), sc).class, "unverified", "segment boundary: app-two is another repository");
  assert.equal(classifySource(u("https://github.com/acme/other-tool/issues/1"), sc).class, "unverified", "sibling repository of the same owner");
  assert.equal(classifySource(u("https://github.com/ComposioHQ/composio/issues/5033"), sc).class, "unverified");
});

test("a shared apex is never trusted, even if it was (wrongly) listed as an official apex", () => {
  const sc = scope({ officialApexes: ["github.io", "google.com"] });
  assert.equal(classifySource(u("https://acme.github.io/app/"), sc).class, "unverified");
  assert.equal(classifySource(u("https://sites.google.com/view/anything"), sc).class, "unverified");
  assert.equal(classifySource(u("https://docs.google.com/document/d/1"), sc).class, "unverified");
  assert.equal(classifySource(u("https://developers.google.com/identity"), sc).class, "official");
});

test("community and user-content hosts are third-party", () => {
  const sc = scope({ officialApexes: ["example.com"] });
  for (const s of ["https://www.reddit.com/r/x", "https://stackoverflow.com/q/1", "https://medium.com/@someone/post", "https://news.ycombinator.com/item?id=1"]) {
    assert.equal(classifySource(u(s), sc).class, "third-party", s);
  }
});

test("user-generated content paths on an official host are never official sources", () => {
  const sc = scope({ officialApexes: ["lichess.org"] });
  for (const p of ["/forum/lichess-feedback/how-to-use-api", "/@/SomeUser/blog/my-day/abc123", "/community/thread/1", "/u/someone", "/users/42", "/discussions/7"]) {
    const c = classifySource(u(`https://lichess.org${p}`), sc);
    assert.equal(c.class, "unverified", p);
    assert.equal(c.basis, "user_content_path_on_official_host", p);
  }
  assert.equal(classifySource(u("https://lichess.org/api"), sc).class, "official");
  assert.equal(classifySource(u("https://lichess.org/openapi.yaml"), sc).class, "official");
  assert.equal(classifySource(u("https://developers.example.com/docs/forum-api"), scope({ officialApexes: ["example.com"] })).class, "official", "only the FIRST path segment marks user content");
});

test("entity keys use the provider-specific application path on shared platforms", () => {
  assert.equal(entityKeyFor(u("https://github.com/acme/app/issues/1")).key, "github.com/acme/app");
  assert.equal(entityKeyFor(u("https://github.com/acme/other")).key, "github.com/acme/other");
  assert.notEqual(entityKeyFor(u("https://github.com/acme/app")).key, entityKeyFor(u("https://github.com/acme/other")).key);
  assert.equal(entityKeyFor(u("https://gitlab.com/grp/proj/-/issues")).key, "gitlab.com/grp/proj");
  assert.equal(entityKeyFor(u("https://acme.github.io/proj/page.html")).key, "acme.github.io/proj");
  assert.equal(entityKeyFor(u("https://acme.github.io/")).key, "acme.github.io");
  assert.equal(entityKeyFor(u("https://tenant-1.vercel.app/anything")).key, "tenant-1.vercel.app");
  assert.equal(entityKeyFor(u("https://docs.lichess.org/x")).key, "lichess.org");
  assert.equal(entityKeyFor(u("https://www.example.co.uk/")).key, "example.co.uk");
  assert.equal(entityKeyFor(u("https://github.com/acme/app")).shared, true);
  assert.equal(entityKeyFor(u("https://lichess.org/")).shared, false);
});

test("shared-platform detection", () => {
  for (const h of ["github.com", "gist.github.com", "acme.github.io", "x.vercel.app", "sites.google.com", "notion.site", "gitlab.com", "medium.com"]) assert.equal(isSharedPlatformHost(h), true, h);
  for (const h of ["lichess.org", "developers.google.com", "docs.github.com", "slack.com"]) assert.equal(isSharedPlatformHost(h), false, h);
});

// ---- 2026-12-10: who wrote it, not only whose domain it is on ----
test("posts on a community or forum subdomain stay unverified even when the host is verified; the provider's own docs and announcements there stay official", () => {
  const sc = scope({ officialApexes: ["acme.test"], officialHosts: ["community.acme.test"] });
  assert.equal(classifySource(u("https://community.acme.test/t5/apps/how-do-i-get-access/td-p/1"), sc).class, "unverified");
  assert.equal(classifySource(u("https://forum.acme.test/t/oauth-review-time/42"), sc).class, "unverified");
  assert.equal(classifySource(u("https://devcommunity.acme.test/questions/7"), sc).basis, "user_content_host_on_official_domain");
  assert.equal(classifySource(u("https://community.acme.test/announcements/oauth-changes"), sc).class, "official");
  assert.equal(classifySource(u("https://community.acme.test/docs/app-review"), sc).class, "official");
  assert.equal(classifySource(u("https://developers.acme.test/docs/oauth"), sc).class, "official");
  assert.equal(classifySource(u("https://answers.test/help"), scope({ officialApexes: ["answers.test"] })).class, "official", "an application whose own domain is named like a forum is not a forum subdomain");
});
