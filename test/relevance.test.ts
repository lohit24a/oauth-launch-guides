// Page relevance (2026-12-11): on a provider with product pages in another language, URL word stems let a favicon
// manifest and accounting articles outrank the launch checklist, and the guide sent the reader to a third party's listing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkTopic, pageTopic, rankLinks } from "../src/lib/research/discovery.ts";
import { assessFields } from "../src/lib/research/assess.ts";
import type { Identity, PacketSource } from "../src/lib/research/types.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";

const WWW = "https://www.acme.se";
const NOISE = [`${WWW}/byra/certifierad-byra`, `${WWW}/foretagsguide/administrationsavgift`, `${WWW}/ekonomisk-ordlista/verifikation`];
const KEY = [`${WWW}/developer/checklist`, `${WWW}/developer/developer-portal`];
const score = (u: string) => linkTopic(new URL(u)).score;

test("web-app manifests and favicon files are never documentation; app-manifest pages and API descriptions are", () => {
  const docs = ["https://developers.acme.test/reference/manifest", "https://developers.acme.test/api/openapi.json"];
  const picked = rankLinks([`${WWW}/favicon/manifest.json`, `${WWW}/manifest.json`, `${WWW}/site.webmanifest`, `${WWW}/favicons/browser.json`, ...docs], [], 10);
  assert.deepEqual(picked.sort(), [...docs].sort());
});

test("the developer checklist and portal outrank product pages whose words only look like review or admin topics", () => {
  const picked = rankLinks([...NOISE, ...KEY], [], 10);
  assert.deepEqual(picked.slice(0, 2).sort(), [...KEY].sort(), picked.join(" "));
  for (const u of NOISE) assert.equal(score(u), 1, `${u} is ranked last, never silently excluded`);
});

test("the same words still count in developer context", () => {
  for (const u of ["https://developers.acme.test/docs/app-certification", "https://acme.test/marketplace/review-guidelines", "https://acme.test/partners/eligibility", "https://acme.test/help/administrator-approval"]) assert.ok(score(u) >= 7, `${u} ${score(u)}`);
});

test("a documentation page with a generic address is eligible: above product noise, below a page with a clear topic", () => {
  for (const u of ["https://apps.acme.se/apidocs", "https://acme.test/docs/team", "https://acme.test/documentation/conventions"]) assert.equal(score(u), 1.5, u);
  assert.ok(score("https://developers.acme.test/documentation/partner-program-guide") >= 3);
  assert.equal(score("https://acme.test/team"), 0, "outside documentation a page without a topic is still not followed");
});

test("a page outside documentation answers a topic only if its text is about building against the API", () => {
  const page = (finalUrl: string, text: string, title = "") => ({ finalUrl, text, pageMeta: { title } });
  assert.equal(pageTopic(page(NOISE[0]!, "Bli en certifierad byrå och få fler kunder.", "Certifierad byrå")), null);
  assert.equal(pageTopic(page("https://developers.acme.test/docs/app-review", "How review works.")), "review");
  assert.equal(pageTopic(page("https://acme.test/p/123", "Developers submit the app for review. The API uses OAuth.", "App review")), "review", "the title says what the address does not");
});

test("a page with no developer signal in its address or text gets a short slice in the assessment", async () => {
  const identity = { status: "resolved", input: { raw: "X", kind: "name" }, canonicalName: "X", officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;
  const doc = (id: string, url: string, text: string) => ({ id, finalUrl: url, httpStatus: 200, text, textSha256: id, pageMeta: {}, classification: { class: "official", basis: "verified_apex" } }) as unknown as PacketSource;
  const long = (s: string) => Array.from({ length: 200 }, (_, i) => `${s} ${i}.`).join("\n");
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({ fields: [] }) }));
  const r = await assessFields({ identity, observations: [], fields: ["production"], sources: [
    doc("src_biz", `${WWW}/byra/certifierad-byra`, long("Review and approval of accounting firms, certification step")),
    doc("src_dev", "https://x.test/docs/app-review", long("Review and approval of your app uses the API, certification step")),
  ] }, llm);
  assert.deepEqual(r.selection!.chosen.map((c) => c.id), ["src_dev", "src_biz"]);
  assert.ok(r.selection!.chosen[1]!.chars <= 3_200, String(r.selection!.chosen[1]!.chars));
  assert.ok(r.selection!.chosen[0]!.chars > 6_000);
});
