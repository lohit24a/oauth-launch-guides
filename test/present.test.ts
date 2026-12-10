import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildGuide } from "../src/lib/guide/build.ts";
import { formatRange, managedSummary, permissionsLine, safeSourceUrl, timingLine, uncertainties, uniqueClaimIds, whoHasToSayYes } from "../src/lib/guide/present.ts";
import type { Guide } from "../src/lib/guide/types.ts";
import type { Claim } from "../src/lib/evidence/ledger.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger, testingCoverage } from "./helpers/ledger.ts";

beforeEach(() => resetClaimIds());
const guide = (claims: Claim[], scenario = {}): Guide => { const r = buildGuide(mkLedger(claims), scenario, "2026-12-07"); if (r.kind !== "guide") throw new Error("no guide"); return r.guide; };
const effort = () => gateClaim("effort_time", "own_production", { stage: "production_ready", total: true, range: { min: 2, max: 2, unit: "hours" } }, { field: "time" });
const wait = () => gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { min: 5, max: 10, unit: "business_days" } }, { field: "time" });
const NEVER = /\b(0 |none|instant|total)\b/i;

test("ranges read naturally", () => {
  assert.equal(formatRange(2, 2, "hours"), "2 hours");
  assert.equal(formatRange(1, 1, "days"), "1 day");
  assert.equal(formatRange(5, 10, "business_days"), "5–10 business days");
});

test("hands-on effort and external waiting time are always separate; unknown never becomes zero, none or a total", () => {
  const a = timingLine(guide([effort()]).timelines.production_ready);
  assert.equal(a, "2 hours of work · external wait unknown");
  const b = timingLine(guide([wait()]).timelines.production_ready);
  assert.equal(b, "hands-on effort unknown · 5–10 business days of external waiting");
  const c = timingLine(guide([]).timelines.production_ready);
  assert.equal(c, "hands-on effort unknown · external wait unknown");
  for (const line of [a, b, c]) assert.doesNotMatch(line, NEVER);
  const ss = timingLine(guide([...testingCoverage(), gateClaim("route_available", "own_test"), gateClaim("no_approval_required", "own_test")]).timelines.test_ready);
  assert.equal(ss, "hands-on effort unknown · external wait unknown", "self-service never implies there is no wait");
  assert.equal(timingLine(guide([gateClaim("route_unavailable", "own_production")]).timelines.production_ready), "not applicable: this route is not supported");
});

test("who has to say yes: owner and condition are shown separately from who does the step; consent is not approval", () => {
  const g = guide([
    gateClaim("mandatory_approval", "own_production", { approver: "provider" }),
    gateClaim("mandatory_approval", "own_production", { approver: "customer_admin", trigger: "the customer restricts third-party apps" }),
    gateClaim("mandatory_approval", "own_production", { approver: "end_user" }),
  ]);
  const who = whoHasToSayYes(g);
  assert.deepEqual(who.map((w) => [w.who, w.when]), [
    ["The provider (review or approval)", "for public launch"],
    ["Your customer's administrator", "only if the customer restricts third-party apps"],
    ["Each end user (ordinary sign-in consent, not a review)", "when they connect"],
  ]);
  assert.ok(who.every((w) => w.claimIds.length > 0));
  assert.deepEqual(whoHasToSayYes(guide([])), []);
});

test("a consequential Unknown is never bare: established, not established, why it matters, next action", () => {
  const reg = mkClaim({ field: "registration", topic: "registration_path", critical: false, text: "Create an app in the developer console.", component: "registration_path", componentStatus: "satisfied" });
  const blocks = uncertainties(guide([reg, gateClaim("mandatory_approval", "own_test", { approver: "provider" }), gateClaim("route_available", "own_production")]));
  assert.ok(blocks.length >= 1);
  const prod = blocks.find((b) => b.stage === "Public launch")!;
  assert.ok(prod.established.length > 0, "supported facts are preserved");
  assert.ok(prod.notEstablished.length > 0);
  assert.ok(prod.why.length > 0 && prod.nextAction.length > 0);
  const empty = uncertainties(guide([]));
  assert.ok(empty.every((b) => b.established.length === 1 && /Nothing .* was established/.test(b.established[0]!.text) && b.nextAction));
});

test("managed suitability with Composio disabled says it was not assessed, never that it is unavailable", () => {
  const m = managedSummary(guide([]));
  assert.match(m.headline, /not assessed/i);
  assert.doesNotMatch(m.headline, /unavailable|not available|cannot/i);
  assert.equal(m.checks.length, 3);
  assert.ok(m.checks.every((c) => /not assessed/i.test(c.answer)));
});

test("only https source links are ever rendered", () => {
  const sources = [{ id: "a", url: "https://docs.example.com/x" }, { id: "b", url: "javascript:alert(1)" }, { id: "c", url: "http://docs.example.com" }];
  assert.equal(safeSourceUrl("a", sources), "https://docs.example.com/x");
  assert.equal(safeSourceUrl("b", sources), null);
  assert.equal(safeSourceUrl("c", sources), null);
  assert.equal(safeSourceUrl("z", sources), null);
});

test("an unresolved result is worded for the reader and points at an official page to check", () => {
  const ledger = mkLedger([], { rejected: [{ key: "r1", text: "", critical: true, layer: 1, reasons: ["schema:gate"], gate: { route: "own_test", kind: "prerequisite" } }] });
  ledger.sourceRefs = [
    { id: "src_1", url: "https://acme.test/pricing", class: "official", retrievedAt: "2026-12-07T00:00:00Z", sha256: "0" },
    { id: "src_2", url: "https://other.example/oauth", class: "unverified", retrievedAt: "2026-12-07T00:00:00Z", sha256: "0" },
    { id: "src_3", url: "https://developer.acme.test/api/v1/authorization.md", class: "official", retrievedAt: "2026-12-07T00:00:00Z", sha256: "0" },
  ];
  const r = buildGuide(ledger, {}, "2026-12-07");
  if (r.kind !== "guide") throw new Error("no guide");
  const g = r.guide;
  const shown = [g.verdict.biggestBlocker?.text, g.verdict.nextAction.text, ...uncertainties(g).flatMap((u) => [...u.notEstablished, u.nextAction])].join(" | ");
  assert.doesNotMatch(shown, /layer|rejected|unresolved critical|_/i);
  // the rejected statement still blocks, but the headline asks for the missing evidence instead of naming the kind it claimed
  assert.match(g.verdict.biggestBlocker!.text, /^Not established \(own app for production\): no validated evidence that this route can be used/);
  assert.doesNotMatch(g.verdict.biggestBlocker!.text, /prerequisite/i);
  // no credential route is established: a generic authorization page is never offered as the place to start (owner
  // correction 2026-12-10); with no registration page read, the reader starts from the official homepage
  assert.doesNotMatch(g.verdict.nextAction.text, /authorization\.md/);
  assert.match(g.verdict.nextAction.text, /Check https:\/\/acme\.test\/ or ask/);
});

test("the selected capability's permissions are stated, and one excerpt credited twice is listed once", () => {
  const send = gateClaim("scope_mapping", "any", { capabilityId: "send", scopes: ["mail.send"] }, { field: "capabilities" });
  assert.equal(permissionsLine(guide([send], { capability: "send" })), "Permissions to request: mail.send");
  assert.equal(permissionsLine(guide([send])), null);
  const twice = [mkClaim({ field: "application_identity", component: "provider", text: "Same excerpt." }), mkClaim({ field: "application_identity", component: "domain", text: "Same excerpt." })];
  assert.deepEqual(uniqueClaimIds(twice), [twice[0]!.id]);
});
