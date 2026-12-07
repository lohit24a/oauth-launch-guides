// Scenario-based gate regressions (master document 1.4.1, may-versus-must). These prove how the pipeline handles each
// support judgement and gate applicability. Scripted/recorded responses are NOT evidence of actual model accuracy.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildLedger } from "../src/lib/evidence/build.ts";
import { buildNormalizationInput } from "../src/lib/evidence/normalize.ts";
import { contextFromPacket } from "../src/lib/evidence/validate.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import type { Claim } from "../src/lib/evidence/ledger.ts";
import type { Guide } from "../src/lib/guide/types.ts";
import { gateClaim, resetClaimIds } from "./helpers/claims.ts";
import { cover, mkLedger, testingCoverage } from "./helpers/ledger.ts";
import { gate, ledgerModel, mc, NONE_GATE } from "./helpers/model.ts";
import { makePacket, mkSource, SRC, T } from "./helpers/packet.ts";

beforeEach(() => resetClaimIds());
const D = "2026-12-07";
function guide(claims: Claim[], scenario = {}): Guide {
  const r = buildGuide(mkLedger(claims), scenario, D);
  assert.equal(r.kind, "guide");
  return (r as { kind: "guide"; guide: Guide }).guide;
}
const route = (g: Guide, name: string) => g.routes.find((r) => r.route === name)!;
const productionCoverage = () => ["mandatory_approval", "eligibility_gates", "connection_user_caps", "certifications", "paid_tiers"].map((c) => cover("production", c));

// The exact claim and passage recorded in sample-checks/lichess-2026-12-06.md (claim C-b8645de1).
const RECORDED_TEXT = "Requests must include a User-Agent header; requests missing one may be rejected or rate limited.";
const RECORDED_QUOTE = "Requests missing an appropriate `User-Agent` header may be rejected or rate limited.";

/** The saved Phase 2A finding the recorded claim was normalized from. */
function recordedPacket() {
  const packet = makePacket({ sources: [mkSource(SRC.official, `${RECORDED_QUOTE} ${T.register}`)] });
  const testing = packet.fields.find((f) => f.field === "testing")!;
  testing.findings = [{ id: "F-test-1", text: "Requests without an appropriate User-Agent header may be rejected or rate limited.", evidence: { kind: "source", sourceId: SRC.official, quote: RECORDED_QUOTE } }];
  return packet;
}

test("1 recorded may-versus-must failure: the check is asked about the claimed obligation, and a 'no' keeps it from becoming a requirement", async () => {
  const packet = recordedPacket();
  const claims = [mc({ key: "ua", field: "testing", topic: "gate", text: RECORDED_TEXT, evidence: [{ kind: "source", sourceId: SRC.official, quote: RECORDED_QUOTE }], gate: gate({ kind: "prerequisite", route: "any", requirement: "user_agent_header" }), component: "test_blockers" })];
  const llm = ledgerModel({ claims, semantic: (_id, block) => (/User-Agent/.test(block) ? { structureSupported: "no" } : {}) });
  const ledger = await buildLedger(packet, { llm, evaluationDate: D });
  const check = llm.calls.find((c) => c.purpose === "semantic_check")!;
  assert.match(check.user, /obligation=unconditional/);
  assert.match(check.system, /may, might or should/i);
  assert.ok(!ledger.claims.some((c) => c.gate?.requirement === "user_agent_header"), "it never becomes a gate fact");
  const g = buildGuide(ledger, {}, D);
  assert.equal(g.kind, "guide");
  if (g.kind !== "guide") return;
  assert.ok(g.guide.routes.every((r) => r.prerequisites.length === 0), "no unconditional prerequisite");
  assert.ok(g.guide.routes.every((r) => r.verdict !== "conditional" && r.verdict !== "approval_required"));
  assert.ok(g.guide.steps.every((s) => !/User-Agent/.test(s.text)));
});

test("1b the normalization prompt requires obligation wording to be preserved, and a warning can be kept as a recommendation", async () => {
  const packet = recordedPacket();
  const { system } = buildNormalizationInput(packet, contextFromPacket(packet, [], D));
  assert.match(system, /may, might or should/i);
  assert.match(system, /recommendation/);
  const rec = mc({ key: "rec", field: "testing", topic: "recommendation", text: "The source warns that requests without a User-Agent header may be rejected or rate limited.", evidence: [{ kind: "source", sourceId: SRC.official, quote: RECORDED_QUOTE }], gate: NONE_GATE });
  const ledger = await buildLedger(packet, { llm: ledgerModel({ claims: [rec] }), evaluationDate: D });
  const kept = ledger.claims.find((c) => c.key === "rec")!;
  assert.equal(kept.topic, "recommendation");
  assert.equal(kept.gate, undefined);
});

// The full retained Lichess passage: the requirement sentence precedes the consequence sentence that was cited.
const MUST_SENTENCE = "All requests going to lichess.org MUST include a `User-Agent` header with your website URL, or the name of your application, or a contact email.";

test("3a the real passage states the requirement: quoting the MUST sentence keeps it mandatory, and both prompts require the obligation in the quote", async () => {
  const packet = makePacket({ sources: [mkSource(SRC.official, `${MUST_SENTENCE} ${RECORDED_QUOTE} ${T.register}`)] });
  const testing = packet.fields.find((f) => f.field === "testing")!;
  testing.findings = [{ id: "F-test-1", text: "A User-Agent header is required.", evidence: { kind: "source", sourceId: SRC.official, quote: MUST_SENTENCE } }];
  const claims = [mc({ key: "ua", field: "testing", topic: "gate", text: "Every request must include a User-Agent header.", evidence: [{ kind: "source", sourceId: SRC.official, quote: MUST_SENTENCE }], gate: gate({ kind: "prerequisite", route: "any", requirement: "user_agent_header" }) })];
  const llm = ledgerModel({ claims });
  const ledger = await buildLedger(packet, { llm, evaluationDate: D });
  const g = buildGuide(ledger, {}, D);
  assert.equal(g.kind, "guide");
  if (g.kind === "guide") assert.ok(g.guide.routes[0]!.prerequisites.some((p) => /User-Agent/.test(p.text)), "an explicit requirement stays a requirement");
  assert.match(llm.calls[0]!.system, /quote the sentence that states the obligation/i);
  assert.match(llm.calls.find((c) => c.purpose === "semantic_check")!.system, /the quoted passage itself must state/i);
});

test("2 documents that MAY be requested are a conditional requirement with its trigger, not a universal one", () => {
  const docs = gateClaim("prerequisite", "own_production", { requirement: "company_documents", trigger: "the provider requests company documents", approver: "provider" });
  const g = guide([gateClaim("route_available", "own_production"), gateClaim("no_approval_required", "own_production"), docs, ...productionCoverage()]);
  const prod = route(g, "own_production");
  assert.equal(prod.prerequisites.length, 0, "not an unconditional prerequisite");
  assert.deepEqual(prod.conditional.map((c) => [c.trigger, c.approver]), [["the provider requests company documents", "provider"]]);
  assert.equal(prod.verdict, "unknown", "applicability is unresolved, so a positive verdict is not asserted");
  assert.ok(g.steps.some((s) => /^Applies only if the provider requests company documents/.test(s.text)));
});

test("3 an explicitly applicable mandatory gate stays mandatory, including a trigger the selected scenario satisfies", () => {
  const direct = guide([gateClaim("mandatory_approval", "own_production", { approver: "provider" })]);
  assert.equal(route(direct, "own_production").verdict, "approval_required");
  const triggered = gateClaim("mandatory_approval", "own_production", { trigger: "you request restricted permissions", approver: "provider" }, { conditions: { when: { capability: ["read"] } } });
  const applies = guide([triggered], { capability: "read" });
  assert.equal(route(applies, "own_production").verdict, "approval_required", "the documented condition applies to this selection");
  assert.deepEqual(route(applies, "own_production").approvals.map((a) => a.approver), ["provider"]);
  assert.equal(route(guide([triggered]), "own_production").verdict, "unknown", "unanswered selection: uncertainty, not a requirement");
  assert.equal(route(guide([triggered], { capability: "send" }), "own_production").approvals.length, 0, "established inapplicability hides it");
});

test("4 a testing exception does not remove the public-production requirement", () => {
  const exception = gateClaim("no_approval_required", "own_test", {}, { conditions: { when: { audience: ["developer"] } } });
  const prod = gateClaim("mandatory_approval", "own_production", { approver: "provider" }, { conditions: { when: { audience: ["public"] } } });
  const base = [gateClaim("route_available", "own_test"), exception, prod, ...testingCoverage()];
  const pub = guide(base, { audience: "public" });
  assert.equal(route(pub, "own_production").verdict, "approval_required");
  const dev = guide(base, { audience: "developer" });
  assert.equal(route(dev, "own_test").verdict, "self_service");
  assert.equal(route(dev, "own_production").approvals.length, 0);
  assert.equal(route(guide(base), "own_production").verdict, "unknown");
});

test("5 marketplace: required review for a route that requires listing, versus an optional listing on another route", () => {
  const required = gateClaim("mandatory_approval", "own_production", { requirement: "marketplace_listing", approver: "provider" }, { conditions: { when: { audience: ["public"] } } });
  assert.equal(route(guide([required], { audience: "public" }), "own_production").verdict, "approval_required");
  const optionalListing = gateClaim("prerequisite", "own_production", { requirement: "marketplace_listing", optional: true });
  const reviewIfListed = gateClaim("mandatory_approval", "own_production", { requirement: "marketplace_listing", trigger: "you list the app in the Marketplace", approver: "provider" });
  const wait = gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { min: 10, max: 20, unit: "days" }, trigger: "you list the app in the Marketplace", requirement: "marketplace_listing" }, { field: "time" });
  const g = guide([gateClaim("route_available", "own_production"), gateClaim("no_approval_required", "own_production"), optionalListing, reviewIfListed, wait, ...productionCoverage()]);
  const prod = route(g, "own_production");
  assert.equal(prod.verdict, "self_service", "launch without listing needs no approval");
  assert.equal(prod.approvals.length, 0);
  assert.equal(prod.prerequisites.length, 0, "an optional listing is not a prerequisite");
  assert.ok(prod.optionalGates.some((o) => o.trigger === "you list the app in the Marketplace"), "the conditional review is still visible");
  assert.notEqual(g.timelines.production_ready.providerWait.status, "range", "the optional path's wait is not counted");
});

test("6 a required approval with an unknown waiting duration stays visible with Unknown wait", () => {
  const g = guide([gateClaim("mandatory_approval", "own_production", { approver: "provider" })]);
  assert.equal(g.timelines.production_ready.providerWait.status, "unknown");
  assert.equal(g.timelines.production_ready.approvals.length, 1);
  assert.match(g.verdict.sentence, /requires approval/i);
});

test("ordinary end-user authorization is not a formal approval; optional gates never count", () => {
  const consent = gateClaim("mandatory_approval", "own_production", { approver: "end_user" });
  const optional = gateClaim("security_assessment", "own_production", { optional: true });
  const prod = route(guide([consent, optional]), "own_production");
  assert.equal(prod.approvals.length, 0);
  assert.equal(prod.userConsent.length, 1);
  assert.notEqual(prod.verdict, "approval_required");
});

test("R4-2D an Unknown route keeps independently supported effort, wait and approvals", () => {
  const effort = gateClaim("effort_time", "own_production", { stage: "production_ready", total: true, range: { min: 2, max: 2, unit: "hours" } }, { field: "time" });
  const a = guide([effort]).timelines.production_ready;
  assert.equal(a.verdict, "unknown");
  assert.equal(a.handsOn.status, "range");
  assert.equal(a.providerWait.status, "unknown", "known work plus unknown external wait stays exactly that");
  const wait = gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { min: 5, max: 10, unit: "days" } }, { field: "time" });
  const unresolvedHigher = { ...gateClaim("restricted_access", "own_production"), validation: { layers: { schema: "pass", source: "pass", quote_numeric: "pass", observation: "n/a", semantic: "not_run" }, outcome: "unvalidated", reasons: ["semantic_failed"] } } as Claim;
  const approval = gateClaim("mandatory_approval", "own_production", { approver: "customer_admin" });
  const b = guide([approval, wait, unresolvedHigher]);
  assert.equal(route(b, "own_production").verdict, "unknown");
  assert.equal(b.timelines.production_ready.providerWait.status, "range");
  assert.equal(b.timelines.production_ready.handsOn.status, "unknown");
  assert.deepEqual(b.timelines.production_ready.approvals.map((x) => x.approver), ["customer_admin"]);
});
