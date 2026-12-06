import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { classifyPolicy, conflictCandidates, effectiveDate } from "../src/lib/evidence/policy.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { buildGuide } from "../src/lib/guide/build.ts";

beforeEach(() => resetClaimIds());
const TODAY = "2026-12-06";

test("effective dates parse from ISO and prose; month-only precision is kept", () => {
  assert.deepEqual(effectiveDate("2027-01-05"), { iso: "2027-01-05", precision: "day" });
  assert.deepEqual(effectiveDate("March 3, 2027"), { iso: "2027-03-03", precision: "day" });
  assert.deepEqual(effectiveDate("July 2026"), { iso: "2026-07-01", precision: "month" });
  assert.equal(effectiveDate("soon"), null);
});

test("current / upcoming are decided by the evaluation date, never by publication date", () => {
  const future = mkClaim({ policy: { status: "current", effectiveAt: "March 3, 2027", publishedAt: "2020-01-01" } });
  const past = mkClaim({ policy: { status: "upcoming", effectiveAt: "2026-07-01" } });
  const monthSame = mkClaim({ policy: { status: "current", effectiveAt: "December 2026" } });
  const monthPast = mkClaim({ policy: { status: "upcoming", effectiveAt: "July 2026" } });
  const r = classifyPolicy([future, past, monthSame, monthPast], TODAY);
  const by = (c: { id: string }) => r.claims.find((x) => x.id === c.id)!.policy.status;
  assert.equal(by(future), "upcoming", "a future effective date is never today's requirement");
  assert.equal(by(past), "current");
  assert.equal(by(monthSame), "upcoming", "same-month precision is not applied to today's verdict");
  assert.equal(by(monthPast), "current");
  const again = classifyPolicy([future, past, monthSame, monthPast], TODAY);
  assert.deepEqual(again, r, "deterministic for the same evaluation date");
  const later = classifyPolicy([future], "2027-03-03");
  assert.equal(later.claims[0]!.policy.status, "current", "the same claim becomes current on its effective date");
});

test("legacy needs an applicability condition and supersession needs an explicit superseding claim", () => {
  const noCond = mkClaim({ policy: { status: "legacy" } });
  const ok = mkClaim({ policy: { status: "legacy" }, conditions: { appliesTo: "apps created before 2025-01-01" } });
  const superseded = mkClaim({ key: "old", policy: { status: "superseded", supersededBy: "new" } });
  const replacement = mkClaim({ key: "new" });
  const dangling = mkClaim({ key: "d", policy: { status: "superseded", supersededBy: "missing" } });
  const r = classifyPolicy([noCond, ok, superseded, replacement, dangling], TODAY);
  assert.deepEqual(r.rejected.map((x) => x.key).sort(), [dangling.key, noCond.key].sort());
  assert.match(r.rejected.find((x) => x.key === noCond.key)!.reasons.join(), /legacy_requires_applicability/);
  assert.match(r.rejected.find((x) => x.key === dangling.key)!.reasons.join(), /superseding_claim_not_found/);
  assert.equal(r.claims.find((c) => c.id === superseded.id)!.policy.supersededBy, replacement.id, "keys are resolved to claim ids");
});

test("R6 opposing gate types on the same requirement are conflict candidates when scenario and time overlap", () => {
  const a = gateClaim("mandatory_approval", "own_production");
  const b = gateClaim("no_approval_required", "own_production");
  const pairs = conflictCandidates([a, b], TODAY);
  assert.equal(pairs.length, 1);
  assert.deepEqual([pairs[0]!.a, pairs[0]!.b].sort(), [a.id, b.id].sort());
});

test("R3/R6 not conflicts: different prerequisites, scopes, audiences, applicability, optional gates, or time windows", () => {
  const prereqA = gateClaim("prerequisite", "own_production", { requirement: "privacy_policy" });
  const prereqB = gateClaim("prerequisite", "own_production", { requirement: "domain_verification" });
  assert.equal(conflictCandidates([prereqA, prereqB], TODAY).length, 0);
  const sendMap = gateClaim("scope_mapping", "any", { capabilityId: "send", scopes: ["mail.send"] });
  const readMap = gateClaim("scope_mapping", "any", { capabilityId: "read", scopes: ["mail.read"] });
  assert.equal(conflictCandidates([sendMap, readMap], TODAY).length, 0);
  const pubApproval = gateClaim("mandatory_approval", "own_production", {}, { conditions: { when: { audience: ["public"] } } });
  const devNoApproval = gateClaim("no_approval_required", "own_production", {}, { conditions: { when: { audience: ["developer"] } } });
  assert.equal(conflictCandidates([pubApproval, devNoApproval], TODAY).length, 0, "different audiences are different scenarios");
  const newApps = gateClaim("mandatory_approval", "own_production", {}, { conditions: { appliesTo: "new apps" } });
  const oldApps = gateClaim("no_approval_required", "own_production", {}, { conditions: { appliesTo: "apps created before 2025" } });
  assert.equal(conflictCandidates([newApps, oldApps], TODAY).length, 0, "different stated applicability is not a conflict");
  const optional = gateClaim("mandatory_approval", "own_production", { optional: true });
  const none = gateClaim("no_approval_required", "own_production");
  assert.equal(conflictCandidates([optional, none], TODAY).length, 0, "an optional listing is not a mandatory approval");
  const upcoming = gateClaim("mandatory_approval", "own_production", {}, { policy: { status: "upcoming", effectiveAt: "2027-01-05" } });
  assert.equal(conflictCandidates([upcoming, none], TODAY).length, 0, "an announced future approval does not overlap a current no-approval claim");
  const testRoute = gateClaim("no_approval_required", "own_test");
  assert.equal(conflictCandidates([gateClaim("mandatory_approval", "own_production"), testRoute], TODAY).length, 0, "routes are independent");
});

test("conflicting timeline ranges for the same stage are candidates only when the ranges do not overlap", () => {
  const w = (min: number, max: number) => gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { min, max, unit: "business_days" } });
  assert.equal(conflictCandidates([w(5, 10), w(20, 30)], TODAY).length, 1);
  assert.equal(conflictCandidates([w(5, 10), w(8, 12)], TODAY).length, 0);
});

test("SYNTHETIC fixtures modelled on the master document's Slack and GitHub examples (lead material, not retained passages)", () => {
  // Slack-like dated threshold history: 10 -> 5 (effective 2025-08-11) -> 10 (effective July 2026), plus a separate low-usage rule (2026-11-02)
  const t10 = gateClaim("prerequisite", "own_production", { requirement: "workspace_install_threshold" }, { key: "t10", policy: { status: "superseded", supersededBy: "t5" }, text: "Synthetic: original threshold of 10 installs." });
  const t5 = gateClaim("prerequisite", "own_production", { requirement: "workspace_install_threshold" }, { key: "t5", policy: { status: "superseded", supersededBy: "t10b", effectiveAt: "2025-08-11" }, text: "Synthetic: threshold reduced to 5 effective 2025-08-11." });
  const t10b = gateClaim("prerequisite", "own_production", { requirement: "workspace_install_threshold" }, { key: "t10b", policy: { status: "current", effectiveAt: "July 2026" }, text: "Synthetic: threshold back to 10 effective July 2026." });
  const low = gateClaim("prerequisite", "own_production", { requirement: "low_usage_submission_criteria" }, { key: "low", policy: { status: "current", effectiveAt: "2026-11-02" }, text: "Synthetic: low-usage criteria consider monthly active users from 2026-11-02." });
  const at = (date: string) => classifyPolicy([t10, t5, t10b, low], date);
  const now = at("2026-12-06");
  assert.equal(now.rejected.length, 0);
  assert.equal(now.claims.find((c) => c.key === "t10")!.policy.supersededBy, t5.id, "supersession is explicit, never inferred from dates");
  assert.equal(now.claims.find((c) => c.key === "t10b")!.policy.status, "current");
  assert.equal(now.claims.find((c) => c.key === "low")!.policy.status, "current");
  assert.equal(conflictCandidates(now.claims, "2026-12-06").length, 0, "superseded rules and a different requirement (installs vs low usage) are never conflicts");
  assert.equal(at("2026-10-01").claims.find((c) => c.key === "low")!.policy.status, "upcoming", "the same rule is only announced before its effective date");
  assert.equal(at("2026-07-15").claims.find((c) => c.key === "t10b")!.policy.status, "upcoming", "month-precision effective dates are not applied during that month");
  // GitHub-like announced changes, shown separately and ordered by date
  const tokens = gateClaim("prerequisite", "own_production", { requirement: "expiring_user_tokens" }, { key: "g1", policy: { status: "upcoming", effectiveAt: "2027-01-05" }, text: "Synthetic: expiring user access tokens for new apps from 2027-01-05." });
  const frag = gateClaim("prerequisite", "own_production", { requirement: "redirect_fragments" }, { key: "g2", policy: { status: "upcoming", effectiveAt: "2027-02-01" }, text: "Synthetic: redirect URI fragment restriction from 2027-02-01." });
  const g = buildGuide(mkLedger([frag, tokens]), {}, "2026-12-06");
  assert.equal(g.kind, "guide");
  if (g.kind === "guide") assert.deepEqual(g.guide.upcomingPolicy?.map((u) => u.effectiveAt), ["2027-01-05", "2027-02-01"]);
  if (g.kind === "guide") assert.equal(g.guide.routes[1]!.prerequisites.length, 0, "announced rules are not applied to today's verdict");
});

test("restricted access conflicts with a route_available/no_approval claim for the same route and scenario", () => {
  const r = gateClaim("restricted_access", "own_production");
  const n = gateClaim("no_approval_required", "own_production");
  assert.equal(conflictCandidates([r, n], TODAY).length, 1);
});
