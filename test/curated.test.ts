import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveCatalog } from "../src/lib/curated/catalog.ts";
import { loadCurated, productionCurated, reviewDue } from "../src/lib/curated/registry.ts";
import { approvalHash, ledgerSha, publishCurated, uncheckedCritical } from "../src/lib/curated/approval.ts";
import { mkLedger, cover } from "./helpers/ledger.ts";
import { gateClaim, resetClaimIds } from "./helpers/claims.ts";

const id = (q: string) => { const r = resolveCatalog(q); return r.kind === "entry" ? r.entry.id : r.kind; };

test("equivalent names and verified website aliases resolve to one canonical product", () => {
  for (const q of ["Gmail", "gmail api", "  Google   Gmail ", "https://mail.google.com/", "https://www.gmail.com", "https://developers.google.com/gmail/api/guides"]) assert.equal(id(q), "gmail", q);
  assert.equal(id("Slack"), "slack");
  assert.equal(id("https://api.slack.com/docs/oauth"), "slack");
  assert.equal(id("https://slack.com"), "slack");
});

test("broad or shared names are ambiguous with supported choices; distinct mechanisms are never merged", () => {
  for (const q of ["Google", "google workspace", "https://google.com"]) assert.equal(id(q), "ambiguous", q);
  const g = resolveCatalog("GitHub");
  assert.equal(g.kind, "ambiguous");
  if (g.kind === "ambiguous") assert.deepEqual(g.choices.map((c) => c.query), ["GitHub OAuth Apps", "GitHub Apps"]);
  assert.equal(id("GitHub Apps"), "github-apps");
  assert.equal(id("GitHub OAuth Apps"), "github-oauth-apps");
});

test("look-alikes and applications on shared platforms are not the platform; unknown names are not matched", () => {
  assert.equal(id("https://github.com/someone/their-app"), "none", "a repository on github.com is not 'GitHub'");
  assert.equal(id("https://slack.com.evil.example/"), "none");
  assert.equal(id("https://developers.google.com/calendar"), "none");
  assert.equal(id("Gmail Notifier Pro"), "none");
  assert.equal(id("Todoist"), "none");
});

function writeGuide(dir: string, slug: string, version: number, over: Record<string, unknown> = {}) {
  resetClaimIds();
  const ledger = mkLedger([cover("testing", "test_access")]);
  const approval = { ledgerSha: ledgerSha({ slug, version, evaluationDate: "2026-12-01", ledger }), contentSha: "0".repeat(64) };
  const file = { schemaVersion: 1, slug, version, review: { reviewer: "Test Reviewer", reviewedAt: "2026-12-01", recheckAt: "2027-03-01" }, evaluationDate: "2026-12-01", ledger, approval, ...over };
  fs.mkdirSync(path.join(dir, slug), { recursive: true });
  fs.writeFileSync(path.join(dir, slug, `v${version}.json`), JSON.stringify(file));
}

test("curated loading: the latest version is current, older versions stay addressable, review due is a date comparison", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "curated-"));
  writeGuide(dir, "gmail", 1);
  writeGuide(dir, "gmail", 2);
  const reg = loadCurated(dir);
  assert.equal(reg.latest("gmail")!.version, 2);
  assert.equal(reg.get("gmail", 1)!.version, 1);
  assert.equal(reg.get("gmail", 3), null);
  assert.deepEqual(reg.list().map((g) => g.slug), ["gmail"]);
  assert.equal(reviewDue(reg.latest("gmail")!, "2027-02-28"), false);
  assert.equal(reviewDue(reg.latest("gmail")!, "2027-03-02"), true);
});

test("fixtures, unreviewed or mismatched files never load as reviewed guides", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "curated-"));
  writeGuide(dir, "slack", 1, { fixture: true });
  assert.throws(() => loadCurated(dir), /fixture/);
  assert.equal(loadCurated(dir, { allowFixtures: true }).list().length, 1);
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "curated-"));
  writeGuide(dir2, "slack", 1, { review: { reviewer: "", reviewedAt: "2026-12-01", recheckAt: "2027-01-01" } });
  assert.throws(() => loadCurated(dir2), /invalid curated guide/);
  const dir3 = fs.mkdtempSync(path.join(os.tmpdir(), "curated-"));
  writeGuide(dir3, "slack", 1, { slug: "gmail" });
  assert.throws(() => loadCurated(dir3), /invalid curated guide/);
});

const review = { reviewer: "Test Reviewer", reviewedAt: "2026-12-08", recheckAt: "2027-01-04" };
const candidate = (text: string) => { resetClaimIds(); return { slug: "slack", evaluationDate: "2026-12-08", ledger: mkLedger([gateClaim("prerequisite", "any", {}, { text })]) }; };

test("publication is bound to the exact content that was approved", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "curated-"));
  const shown = candidate("Add a redirect URL.");
  const approved = approvalHash({ ...shown, version: 1 });
  assert.throws(() => publishCurated(dir, { ...candidate("Add a redirect URL and pay a fee."), approved, review }), /changed since approval/);
  assert.equal(fs.existsSync(path.join(dir, "slack")), false);
  const file = publishCurated(dir, { ...shown, approved, review });
  assert.equal(path.basename(file), "v1.json");
  assert.equal(loadCurated(dir).latest("slack")!.approval!.contentSha, approved);
  // a hand edit after publication is refused by the loader
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("Add a redirect URL.", "Add nothing."));
  assert.throws(() => loadCurated(dir), /changed since approval/);
});

test("a new approval creates the next version and never overwrites one", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "curated-"));
  const one = candidate("Add a redirect URL.");
  publishCurated(dir, { ...one, approved: approvalHash({ ...one, version: 1 }), review });
  const two = candidate("Add two redirect URLs.");
  assert.equal(path.basename(publishCurated(dir, { ...two, approved: approvalHash({ ...two, version: 2 }), review })), "v2.json");
  assert.equal(loadCurated(dir).get("slack", 1)!.ledger.claims[0]!.text, "Add a redirect URL.");
});

test("a candidate with an unchecked critical claim cannot be published", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "curated-"));
  const c = candidate("Add a redirect URL.");
  c.ledger.claims[0]!.validation.layers.semantic = "not_run";
  assert.equal(uncheckedCritical(c.ledger).length, 1);
  assert.throws(() => publishCurated(dir, { ...c, approved: approvalHash({ ...c, version: 1 }), review }), /not checked/);
});

test("exactly the three reviewed guides ship, and each still computes exactly what was approved", () => {
  const shipped = productionCurated().list();
  assert.deepEqual(shipped.map((g) => g.slug), ["github-oauth-apps", "gmail", "slack"]);
  for (const g of shipped) assert.equal(approvalHash(g), g.approval!.contentSha, `${g.slug}: computed outcomes changed since approval; review it again`);
});
