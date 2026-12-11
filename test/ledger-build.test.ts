import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildLedger } from "../src/lib/evidence/build.ts";
import { LedgerSchema, type Ledger } from "../src/lib/evidence/ledger.ts";
import { loadHumanObservations } from "../src/lib/evidence/humanObs.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { GuideSchema, type Guide } from "../src/lib/guide/types.ts";
import { EventSink } from "../src/lib/research/events.ts";
import { ledgerModel, mc, NONE_GATE, ids, standardClaims } from "./helpers/model.ts";
import { SRC, T, makePacket, mkObservation, unresolvedField } from "./helpers/packet.ts";
import type { ResearchPacket } from "../src/lib/research/types.ts";

const D = "2026-12-06";
function packetWithFindings(over: Parameters<typeof makePacket>[0] = {}): ResearchPacket {
  const p = makePacket(over);
  const prod = unresolvedField("production");
  prod.findings = [{ id: "F1", text: "A mandatory review is required.", evidence: { kind: "source", sourceId: SRC.official, quote: T.review } }];
  p.fields = p.fields.map((f) => (f.field === "production" ? prod : f));
  return p;
}
const guideOf = (l: Ledger, s = {}, mode: "live" | "curated" = "live"): Guide => { const r = buildGuide(l, s, D, { mode }); assert.equal(r.kind, "guide"); return (r as { kind: "guide"; guide: Guide }).guide; };
const verdicts = (g: Guide) => Object.fromEntries(g.routes.map((r) => [r.route, r.verdict]));

test("a packet becomes ONE validated ledger with two model calls (normalization + one batched check), no tools, shared timeouts", async () => {
  const llm = ledgerModel();
  const events = new EventSink();
  const l = await buildLedger(packetWithFindings(), { llm, evaluationDate: D, events });
  assert.deepEqual(llm.calls.map((c) => c.purpose), ["normalization", "semantic_check"]);
  assert.ok(llm.calls.every((c) => c.jsonSchema && !c.webSearch && !c.nativeFetch));
  assert.deepEqual(llm.calls.map((c) => c.timeoutMs), [45_000, 30_000]);
  assert.equal(LedgerSchema.safeParse(l).success, true);
  assert.equal(l.pipeline.normalization.status, "ok");
  assert.equal(l.pipeline.semantic.status, "ok");
  assert.match(l.pipeline.semantic.disclaimer, /not human review/);
  assert.ok(l.claims.every((c) => c.label && c.evidence.length + (c.gap ? 1 : 0) > 0), "every claim has a label and inspectable references or a gap");
  assert.ok(l.claims.filter((c) => c.critical).every((c) => c.validation.outcome === "validated" && c.validation.layers.semantic === "pass"));
  assert.equal(l.fields.length, 10);
  assert.ok(events.events().some((e) => e.kind === "ledger_started") && events.events().some((e) => e.kind === "ledger_finished"));
  assert.ok(l.claims.some((c) => c.label === "Tested" && c.topic === "probe_result"), "probe facts are code-rendered Tested claims");
  assert.ok(l.claims.some((c) => c.label === "Unknown" && c.gap), "unresolved components are explicit Unknown claims with a gap");
});

test("the ledger drives route verdicts, timelines, policy and the capability question without another model call", async () => {
  const llm = ledgerModel();
  const l = await buildLedger(packetWithFindings(), { llm, evaluationDate: D });
  const n = llm.calls.length;
  const g = guideOf(l);
  assert.equal(GuideSchema.safeParse(g).success, true);
  assert.deepEqual(verdicts(g), { own_test: "self_service", own_production: "approval_required", managed: "unknown" });
  assert.equal(g.timelines.production_ready.providerWait.status, "range");
  assert.equal(g.timelines.test_ready.providerWait.status, "unknown", "no verdict establishes that there is no wait");
  assert.equal(g.upcomingPolicy?.length, 1, "the announced security assessment is shown separately");
  assert.equal(g.routes[1]!.prerequisites.length, 1);
  assert.deepEqual(g.questions.map((x) => x.id), ["capability"]);
  const read = guideOf(l, { capability: "read" });
  assert.equal(read.scenario.capability, "read");
  assert.equal(llm.calls.length, n, "scenario selection used no further model call");
  const laterResult = buildGuide(l, {}, "2027-03-03"); // the SAME ledger, evaluated on the announced effective date
  assert.equal(laterResult.kind, "guide");
  const after = (laterResult as { kind: "guide"; guide: Guide }).guide;
  assert.equal(llm.calls.length, n, "re-evaluating at another date used no model call");
  assert.equal(verdicts(after).own_production, "approval_required");
  assert.equal(after.upcomingPolicy, undefined);
  assert.ok(after.routes[1]!.approvals.length === 2, "on the effective date the assessment is part of today's requirements");
});

test("5 a failed, unparseable or skipped semantic check blocks confident verdicts on affected critical claims", async () => {
  for (const mode of ["fail", "garbage"] as const) {
    const l = await buildLedger(packetWithFindings(), { llm: ledgerModel({ semantic: mode }), evaluationDate: D });
    assert.equal(l.pipeline.semantic.status, "failed");
    assert.ok(l.claims.filter((c) => c.critical).every((c) => c.validation.outcome === "unvalidated"));
    const g = guideOf(l);
    assert.deepEqual(verdicts(g), { own_test: "unknown", own_production: "unknown", managed: "unknown" });
    assert.ok(g.verdict.biggestBlocker, "the gap is named");
    assert.ok(l.claims.some((c) => !c.critical && c.validation.outcome === "validated" && c.label === "Tested"), "independent facts survive");
  }
});

test("R1 text supported but gate structure judged wrong: the claim is rejected and the route stays Unknown", async () => {
  const llm = ledgerModel({ semantic: (_id, block) => (/kind=no_approval_required/.test(block) ? { structureSupported: "no" } : {}) });
  const g = guideOf(await buildLedger(packetWithFindings(), { llm, evaluationDate: D }));
  assert.equal(verdicts(g).own_test, "unknown");
  assert.equal(verdicts(g).own_production, "approval_required", "other routes keep their well-supported verdicts");
  assert.ok(g.evidence.rejected.some((r) => r.layer === 5 && r.gate?.kind === "no_approval_required"));
});

test("S1 normalization failure keeps only verbatim excerpts and code-rendered observations; routes become Unknown", async () => {
  for (const mode of ["fail", "garbage"] as const) {
    const llm = ledgerModel({ normalize: mode });
    const l = await buildLedger(packetWithFindings(), { llm, evaluationDate: D });
    assert.equal(l.pipeline.normalization.status, "fallback");
    assert.ok(l.claims.every((c) => !c.gate), "no gate facts without the model");
    assert.ok(l.claims.some((c) => /^The official source states: "/.test(c.text)));
    assert.ok(l.rejected.some((r) => r.reasons.includes("paraphrase_not_validated")));
    assert.deepEqual(verdicts(guideOf(l)), { own_test: "unknown", own_production: "unknown", managed: "unknown" });
  }
});

test("a passed deadline makes no model call; critical claims stay unvalidated; limits are explicit", async () => {
  const llm = ledgerModel();
  const clock = { elapsedMs: () => 181_000, remainingToTargetMs: () => 0, remainingToHardMs: () => 0 };
  const l = await buildLedger(packetWithFindings(), { llm, evaluationDate: D, clock });
  assert.equal(llm.calls.length, 0);
  assert.equal(l.pipeline.semantic.status, "skipped");
  assert.equal(l.pipeline.normalization.reason, "deadline_before_normalization");
});

test("after the useful-result target only critical claims are batched (limited, never removed)", async () => {
  const llm = ledgerModel();
  const clock = { elapsedMs: () => 125_000, remainingToTargetMs: () => 0, remainingToHardMs: () => 40_000 };
  await buildLedger(packetWithFindings(), { llm, evaluationDate: D, clock });
  const sem = llm.calls.find((c) => c.purpose === "semantic_check")!;
  assert.ok(ids(sem.user).length > 0);
  assert.ok(!/\[descriptive\]/.test(sem.user), "no non-critical claim is in the batch");
});

test("made-up, ambiguous or unresolved applications make no model call and yield no guide", async () => {
  for (const status of ["unresolved", "ambiguous", "rejected"] as const) {
    const llm = ledgerModel();
    const p = makePacket({ identity: { status, canonicalName: undefined, provider: undefined, homepageUrl: undefined, officialHosts: [], candidates: [{ name: "Acmé One", homepageUrl: "https://a.test/", entityKey: "a.test", verified: true, matchStrength: "exact", reason: "x" }] }, status: status === "unresolved" ? "identity_unresolved" : status === "ambiguous" ? "identity_ambiguous" : "rejected_input", sources: [] });
    const l = await buildLedger(p, { llm, evaluationDate: D });
    assert.equal(llm.calls.length, 0, status);
    assert.equal(l.claims.length, 0);
    const r = buildGuide(l, {}, D);
    assert.equal(r.kind, "no_guide");
  }
});

test("no discovery metadata (404s) never concludes OAuth is unsupported; no model call is needed for observations alone", async () => {
  const llm = ledgerModel();
  const l = await buildLedger(makePacket({ sources: [] }), { llm, evaluationDate: D });
  assert.equal(llm.calls.length, 0);
  const g = guideOf(l);
  assert.ok(g.routes.every((r) => r.verdict === "unknown"), "a missing .well-known document is an observation, not a verdict");
  assert.ok(!JSON.stringify(g.routes).includes("not_supported"));
  assert.ok(g.observations.code.every((o) => o.status === 404 && o.claimIds.length > 0));
  assert.ok(l.claims.some((c) => /not evidence that OAuth is unsupported/.test(c.text) && c.label === "Tested"));
});

test("a model claim that tries to infer 'not supported' from a 404 cannot cite the observation and a stray source quote fails validation", async () => {
  const claims = [mc({ key: "bad1", field: "authentication", topic: "gate", text: "OAuth is not supported.", evidence: [{ kind: "observation", observationId: "O-1", about: "rfc8414", relation: "response" }], gate: { ...NONE_GATE, kind: "route_unavailable", route: "own_test" } }),
    mc({ key: "bad2", field: "authentication", topic: "gate", text: "OAuth is not supported for this app.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.free }], gate: { ...NONE_GATE, kind: "route_unavailable", route: "own_test" } })];
  const llm = ledgerModel({ claims, semantic: (_id, b) => (/route_unavailable/.test(b) ? { textSupported: "no", structureSupported: "no" } : {}) });
  const g = guideOf(await buildLedger(packetWithFindings(), { llm, evaluationDate: D }));
  assert.notEqual(verdicts(g).own_test, "not_supported");
  assert.ok(g.evidence.rejected.some((r) => r.key === "bad1"), "the observation-backed claim is rejected before any AI check");
  assert.ok(g.evidence.rejected.some((r) => r.key === "bad2" && r.layer === 5));
});

test("an invented source id, a mismatched quote and an unsupported number never reach the ledger", async () => {
  const claims = [
    mc({ key: "inv", text: "A review applies.", evidence: [{ kind: "source", sourceId: "src_invented00000", quote: T.review }] }),
    mc({ key: "mis", text: "A review applies.", evidence: [{ kind: "source", sourceId: SRC.official, quote: "Production apps require a mandatory review by the Zeta team." }] }),
    mc({ key: "num", text: "The review takes 99 days.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.wait }] }),
  ];
  const l = await buildLedger(packetWithFindings(), { llm: ledgerModel({ claims }), evaluationDate: D });
  // an invented source or a reworded quote has no passage id at all; an unsupported number is still caught by layer 3
  assert.deepEqual(l.rejected.filter((r) => ["inv", "mis", "num"].includes(r.key)).map((r) => [r.key, r.layer, r.reasons[0]!.split(":")[0]]).sort(), [["inv", 1, "citation"], ["mis", 1, "citation"], ["num", 3, "number_not_supported"]]);
  assert.ok(!l.claims.some((c) => ["inv", "mis", "num"].includes(c.key)));
  void standardClaims;
});

test("Gmail human record: Tested, narrowly scoped, user-confirmed and screenshot-described stay distinct; production is not inferred", async () => {
  const human = loadHumanObservations(path.join("experiments", "phase1", "human-observations"));
  assert.deepEqual(human.map((h) => h.id).sort(), ["H-github-001", "H-gmail-001", "H-slack-001"]);
  // both records are loaded, but only the Gmail one may attach to a Gmail ledger (exact identity keys): the count of 8 below proves it
  const gmail = packetWithFindings({ identity: { canonicalName: "Gmail", provider: "Google", officialHosts: ["mail.google.com"] } });
  const llm = ledgerModel({ claims: [] });
  const l = await buildLedger(gmail, { llm, evaluationDate: D, human });
  const hc = l.claims.filter((c) => c.provenance.origin === "human_record");
  assert.equal(hc.length, 8);
  assert.ok(hc.every((c) => c.label === "Tested" && c.validation.outcome === "validated"));
  assert.deepEqual([...new Set(hc.map((c) => c.support))].sort(), ["screenshot_described", "user_confirmed"]);
  const hf6 = hc.find((c) => c.provenance.findingId === "HF-6")!;
  assert.equal(hf6.support, "screenshot_described");
  assert.match(hf6.text, /screenshot-described by the user \(screenshots are not retained in the repository and were not inspected by the agent\)/);
  assert.match(hf6.text, /verification was not required/);
  assert.equal(hc.find((c) => c.provenance.findingId === "HF-4")!.support, "user_confirmed");
  assert.equal(hc.find((c) => c.provenance.findingId === "HF-6")!.observedScope?.startsWith("observed_testing"), true);
  const unanswered = guideOf(l);
  assert.equal(verdicts(unanswered).own_test, "unknown", "audience unanswered: the observed configuration is not assumed");
  const dev = guideOf(l, { audience: "developer" });
  assert.equal(verdicts(dev).own_test, "self_service", "for the observed testing configuration only");
  assert.equal(verdicts(dev).own_production, "unknown", "production eligibility is never inferred from testing configuration");
  assert.equal(guideOf(l, { audience: "public" }).routes[0]!.verdict, "unknown", "not generalized to other audiences");
  assert.equal(dev.timelines.test_ready.measured.humanActiveMinutes, null, "time was not measured and is never estimated");
  assert.deepEqual(dev.observations.human[0]!.statements.map((s) => s.support).sort(), ["screenshot_described", "screenshot_described", "user_confirmed", "user_confirmed", "user_confirmed", "user_confirmed", "user_confirmed", "user_confirmed"]);
  const raw = fs.readFileSync(path.join("experiments", "phase1", "human-observations", "google-gmail-2026-12-06-1.json"), "utf8");
  assert.ok(!/@/.test(raw) && !/(client_secret|access_token|password)/i.test(raw));
});

test("identity components credited by Phase 2A's deterministic verification (retrieval + brand match) are code-verified and skip the AI check", async () => {
  const p = packetWithFindings();
  const idf = unresolvedField("application_identity");
  idf.findings = [{ id: "id1", text: "Provider and domain verified by retrieving the official homepage.", evidence: { kind: "source", sourceId: SRC.official, quote: T.register } }];
  idf.components = idf.components.map((c) => (c.id === "provider" || c.id === "domain" ? { ...c, status: "satisfied" as const, findingIds: ["id1"] } : c));
  p.fields = p.fields.map((f) => (f.field === "application_identity" ? idf : f));
  const llm = ledgerModel();
  const l = await buildLedger(p, { llm, evaluationDate: D });
  const idc = l.claims.filter((c) => c.provenance.origin === "phase2a_finding" && c.field === "application_identity");
  assert.deepEqual(idc.map((c) => c.component).sort(), ["domain", "provider"]);
  assert.ok(idc.every((c) => c.validation.layers.semantic === "n/a" && c.validation.outcome === "validated"));
  assert.ok(!ids(llm.calls.find((c) => c.purpose === "semantic_check")!.user).some((i) => idc.some((c) => c.id === i)), "not sent to the AI check");
  assert.equal(l.fields.find((f) => f.field === "application_identity")!.components.filter((c) => c.status === "satisfied").length, 2);
});

test("identical packet, model replies, scenario and evaluation date give identical guides", async () => {
  const a = guideOf(await buildLedger(packetWithFindings(), { llm: ledgerModel(), evaluationDate: D, now: new Date("2026-12-06T10:00:00Z") }), { capability: "send" });
  const b = guideOf(await buildLedger(packetWithFindings(), { llm: ledgerModel(), evaluationDate: D, now: new Date("2026-12-06T10:00:00Z") }), { capability: "send" });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  void mkObservation;
});

test("the ledger keeps each stage's reply diagnostics (normalization and the AI support check), never reply text", async () => {
  const inner = ledgerModel();
  const llm = { calls: inner.calls, call: async (c: Parameters<typeof inner.call>[0]) => ({ ...(await inner.call(c)), status: "completed", servedModel: "gpt-6.2-sol-2026-11-30", reasoningTokens: c.purpose === "normalization" ? 3100 : 2200 }) };
  const l = await buildLedger(packetWithFindings(), { llm, evaluationDate: D });
  assert.equal(LedgerSchema.safeParse(l).success, true);
  assert.deepEqual(l.pipeline.normalization.reply, { status: "completed", servedModel: "gpt-6.2-sol-2026-11-30", reasoningTokens: 3100 });
  assert.deepEqual(l.pipeline.semantic.reply, { status: "completed", servedModel: "gpt-6.2-sol-2026-11-30", reasoningTokens: 2200 });
  const plain = await buildLedger(packetWithFindings(), { llm: ledgerModel(), evaluationDate: D });
  assert.equal(plain.pipeline.normalization.reply, undefined, "nothing is invented when the reply reports nothing");
});

// ---- 2026-12-11: a live run lost every production finding when normalization hit a fixed 45 s with time to spare ----
const clockOf = (left: number) => ({ elapsedMs: () => 0, remainingToTargetMs: () => 30_000, remainingToHardMs: () => left });

test("with a run clock, normalization gets all but the support check's 20 s, and the check gets all that is left", async () => {
  const llm = ledgerModel();
  await buildLedger(packetWithFindings(), { llm, evaluationDate: D, clock: clockOf(76_000) });
  assert.deepEqual(llm.calls.map((c) => [c.purpose, c.timeoutMs]), [["normalization", 56_000], ["semantic_check", 76_000]]);
});

test("when only the support check's time is left, normalization is not started and takes none of it", async () => {
  const llm = ledgerModel();
  const l = await buildLedger(packetWithFindings(), { llm, evaluationDate: D, clock: clockOf(20_500) });
  assert.ok(!llm.calls.some((c) => c.purpose === "normalization"));
  for (const c of llm.calls) assert.equal(c.timeoutMs, 20_500);
  assert.equal(l.pipeline.normalization.status, "fallback");
  assert.equal(l.pipeline.normalization.reason, "no_time_for_normalization");
  assert.ok(l.claims.some((c) => c.field === "production" && c.gap?.startsWith("assessment_unavailable:normalization_failed")));
});

test("a normalization call that fails is reported as a failure, never as the claim limit, with what each call took", async () => {
  let summary = "";
  const l = await buildLedger(packetWithFindings(), { llm: ledgerModel({ normalize: "fail" }), evaluationDate: D, onNormalization: (s) => { summary = s; } });
  const gaps = l.claims.flatMap((c) => (c.field === "production" && c.gap ? [c.gap] : []));
  assert.ok(gaps.some((g) => g.startsWith("assessment_unavailable:normalization_failed")), gaps.join(" | "));
  assert.ok(!l.claims.some((c) => c.gap?.includes("claim_limit")));
  assert.match(summary, /^1:fallback:\d+ms of 45000ms:model_boom$/);
});
