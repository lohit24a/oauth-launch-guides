// One strict definition of a provider's developer-documentation host (2026-12-11). It controls only three new
// behaviours (a narrowed search, front-page priority, the next-action link), so it must never match a host that is
// merely linked, shared, or on someone else's domain.
import { test } from "node:test";
import assert from "node:assert/strict";
import { developerHostsOf, isDeveloperHostName, ownDeveloperHost } from "../src/lib/sources/devHost.ts";

const id = (officialHosts: string[], officialApexes: string[]) => ({ officialHosts, officialApexes });

test("a developer host is the provider's own developer or documentation host", () => {
  assert.deepEqual(developerHostsOf(id(["www.acme.com", "developer.acme.com", "docs.acme.com", "apidocs.acme.com"], ["acme.com"])), ["developer.acme.com", "docs.acme.com", "apidocs.acme.com"]);
  assert.equal(isDeveloperHostName("developers.acme.com"), true);
  for (const h of ["dev.acme.com", "api.acme.com", "help.acme.com", "support.acme.com", "www.acme.com"]) assert.equal(isDeveloperHostName(h), false, h);
});

test("a host that is only linked, shared or on another domain is never one", () => {
  for (const h of ["developers.partner.test", "docs.google.com", "developer.mozilla.org"]) assert.deepEqual(developerHostsOf(id(["www.acme.com", h], ["acme.com"])), [], h);
  assert.deepEqual(developerHostsOf(id(["acme.github.io"], [])), [], "a shared platform has none");
  assert.deepEqual(developerHostsOf(id(["developers.acme.github.io"], ["acme.github.io"])), []);
});

test("the guide side compares a host with the homepage's own domain", () => {
  assert.equal(ownDeveloperHost("developers.acme.com", "https://www.acme.com/en-us"), true);
  assert.equal(ownDeveloperHost("developers.other.com", "https://www.acme.com/"), false);
  assert.equal(ownDeveloperHost("developers.acme.github.io", "https://acme.github.io/"), false);
  assert.equal(ownDeveloperHost("help.acme.com", "https://www.acme.com/"), false);
});
