// Provider-designated documentation hosts (user decision 2026-12-08): another host counts as official only when the
// provider itself redirects several of its own documentation addresses there. Backlinks and branding are controlled by
// the destination and never count; trust covers only the designated path on that exact host.
import { test } from "node:test";
import assert from "node:assert/strict";
import { designatedDocHosts } from "../src/lib/sources/designation.ts";
import { classifySource, type IdentityScope } from "../src/lib/sources/classify.ts";
import type { SourceRecord } from "../src/lib/sources/store.ts";

const scope: IdentityScope = { officialHosts: ["www.acme.test"], officialApexes: ["acme.test"], officialPathPrefixes: [] };
let n = 0;
const rec = (url: string, finalUrl: string, chain: string[] = finalUrl === url ? [] : [finalUrl], over: Partial<SourceRecord> = {}): SourceRecord => ({
  id: `src_${++n}`, url, finalUrl, aliases: [], httpStatus: 200, text: "Acme API documentation.", links: [], pageMeta: {},
  classification: { class: "unverified", basis: "test" }, provenance: { method: "direct-fetch", requestedBy: "crawl", elapsedMs: 1, redirectChain: chain },
  ...over,
} as unknown as SourceRecord);
const DOCS = "https://docs.acmeapi.test";

test("two provider redirects from its own documentation addresses designate that path on the other host", () => {
  const records = [
    rec("https://www.acme.test/developers/documentation", `${DOCS}/acme-api/docs/welcome`),
    rec("https://developers.acme.test/oauth-guide", `${DOCS}/acme-api/docs/oauth`),
  ];
  const d = designatedDocHosts(records, scope);
  assert.deepEqual(d.map((x) => [x.host, x.prefixes]), [["docs.acmeapi.test", ["/acme-api"]]]);
  assert.equal(d[0]!.via.length, 2);
  const widened: IdentityScope = { ...scope, officialPathPrefixes: d.flatMap((x) => x.prefixes.map((prefix) => ({ host: x.host, prefix }))) };
  assert.equal(classifySource(new URL(`${DOCS}/acme-api/docs/developer-guide`), widened).class, "official");
  assert.equal(classifySource(new URL(`${DOCS}/acme-api/docs/developer-guide`), widened).basis, "designated_documentation_path");
  assert.equal(classifySource(new URL(`${DOCS}/other-product/docs`), widened).class, "unverified", "only the designated path");
  assert.equal(classifySource(new URL(`${DOCS}/acme-api/community/thread`), widened).class, "unverified", "user content stays unverified");
});

test("a single redirect, a query or redirect-style address, a catalog or user page, or a third-party hop never designates", () => {
  const one = [rec("https://www.acme.test/developers/documentation", `${DOCS}/acme-api/docs/welcome`)];
  assert.deepEqual(designatedDocHosts(one, scope), [], "one redirect proves navigation, not authority");
  const weak = [
    rec("https://www.acme.test/developers/documentation", `${DOCS}/acme-api/docs/welcome`),
    rec("https://www.acme.test/docs/redirect?to=x", `${DOCS}/acme-api/docs/a`),
    rec("https://www.acme.test/out/docs-guide", `${DOCS}/acme-api/docs/b`),
    rec("https://www.acme.test/app-integrations/acme-api-docs", `${DOCS}/acme-api/docs/c`),
    rec("https://www.acme.test/community/api-docs", `${DOCS}/acme-api/docs/d`),
    rec("https://www.acme.test/developers/reference", `${DOCS}/acme-api/docs/e`, ["https://tracker.test/t?u=1", `${DOCS}/acme-api/docs/e`]),
    rec("https://www.acme.test/about/company", `${DOCS}/acme-api/docs/f`),
  ];
  assert.deepEqual(designatedDocHosts(weak, scope), []);
});

test("shared platforms, placeholders and destination-controlled signals never designate", () => {
  const shared = [rec("https://www.acme.test/developers/docs", "https://acme.github.io/docs/a"), rec("https://www.acme.test/developers/api", "https://acme.github.io/docs/b")];
  assert.deepEqual(designatedDocHosts(shared, scope), []);
  const placeholder = [rec("https://www.acme.test/developers/docs", "https://api.example/docs/a"), rec("https://www.acme.test/developers/api", "https://api.example/docs/b")];
  assert.deepEqual(designatedDocHosts(placeholder, scope), []);
  // the destination links back and names the application, but only one provider redirect exists
  const selfClaimed = [
    rec("https://www.acme.test/developers/documentation", `${DOCS}/acme-api/docs/welcome`),
    rec(`${DOCS}/acme-api/docs/oauth`, `${DOCS}/acme-api/docs/oauth`, [], { links: ["https://www.acme.test/", "https://www.acme.test/developers"], pageMeta: { title: "Acme API docs" } as SourceRecord["pageMeta"] }),
  ];
  assert.deepEqual(designatedDocHosts(selfClaimed, scope), []);
});

test("at most two hosts are designated", () => {
  const hosts = ["docs.one.test", "docs.two.test", "docs.three.test"];
  const records = hosts.flatMap((h, i) => [rec(`https://www.acme.test/developers/doc${i}a`, `https://${h}/api/a`), rec(`https://www.acme.test/developers/doc${i}b`, `https://${h}/api/b`), ...(i === 0 ? [rec(`https://www.acme.test/developers/doc${i}c`, `https://${h}/api/c`)] : [])]);
  const d = designatedDocHosts(records, scope);
  assert.equal(d.length, 2);
  assert.equal(d[0]!.host, "docs.one.test", "the best-designated host first");
});

test("two provider addresses that redirect to one retained page still count as two designations (redirect aliases)", () => {
  const first = rec("https://www.acme.test/developers/documentation", `${DOCS}/acme-api/docs/welcome`);
  (first.provenance as { redirectAliases?: unknown }).redirectAliases = [{ url: "https://developers.acme.test/docs/start", redirectChain: [`${DOCS}/acme-api/docs/welcome`], requestedBy: "crawl" }];
  const d = designatedDocHosts([first], scope);
  assert.deepEqual(d.map((x) => [x.host, x.via.length]), [["docs.acmeapi.test", 2]]);
  const viaForwarder = rec("https://www.acme.test/developers/documentation", `${DOCS}/acme-api/docs/welcome`);
  (viaForwarder.provenance as { redirectAliases?: unknown }).redirectAliases = [{ url: "https://developers.acme.test/docs/start", redirectChain: ["https://tracker.example/go", `${DOCS}/acme-api/docs/welcome`], requestedBy: "crawl" }];
  assert.deepEqual(designatedDocHosts([viaForwarder], scope), [], "an alias is checked with its own hops: a third-party forwarder never designates");
});
