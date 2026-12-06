import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { humanCandidates, loadHumanObservations, matchesIdentity, parseHumanObservation, refFromHuman } from "../src/lib/evidence/humanObs.ts";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import { renderObservationText } from "../src/lib/evidence/observations.ts";
import { summarizeLedger } from "../src/lib/evidence/summary.ts";
import { makePacket } from "./helpers/packet.ts";
import { cover, mkLedger } from "./helpers/ledger.ts";

const dir = path.join("experiments", "phase1", "human-observations");
const raw = () => JSON.parse(fs.readFileSync(path.join(dir, "google-gmail-2026-12-06-1.json"), "utf8")) as Record<string, any>;

test("the real Gmail record parses in the existing template format and keeps what was and was not measured explicit", () => {
  const [rec] = loadHumanObservations(dir);
  assert.ok(rec);
  assert.equal(rec!.activeMinutes, "unknown");
  assert.equal(rec!.providerWaitMinutes, "unknown");
  assert.deepEqual(rec!.steps.filter((s) => s.outcome === "not-attempted").map((s) => s.step), ["End-to-end OAuth authentication", "Production approval or verification submission", "Security assessment"]);
  assert.ok(rec!.steps.filter((s) => s.outcome === "completed").every((s) => s.support === "user_confirmed"));
  assert.ok(rec!.findings.every((f) => f.generalizesTo === "none" && f.scope.startsWith("observed_testing_configuration")));
  assert.deepEqual(rec!.findings.filter((f) => f.support === "screenshot_described").map((f) => f.id), ["HF-6", "HF-7"]);
  assert.ok(rec!.steps.every((s) => !/\.(png|jpe?g|gif)\b/i.test(s.evidenceRef)), "no invented screenshot filenames");
  assert.match(rec!.provenance, /not retained in this repository and were not inspected by the agent/);
});

test("records with secrets, credential fields, bad shapes or unknown keys are refused", () => {
  assert.throws(() => parseHumanObservation({ ...raw(), account: "label sk-live-secret-value-123" }, ["sk-live-secret-value-123"]), /secret/);
  assert.throws(() => parseHumanObservation({ ...raw(), account: 'x "client_secret": "abc"' }), /credential/);
  assert.throws(() => parseHumanObservation({ ...raw(), recordedBy: "agent" }));
  assert.throws(() => parseHumanObservation({ ...raw(), surprise: 1 }));
  assert.throws(() => parseHumanObservation({ ...raw(), findings: [{ ...raw().findings[0], generalizesTo: "production" }] }));
});

test("identity matching is by exact configured keys only", () => {
  const rec = parseHumanObservation(raw());
  assert.equal(matchesIdentity(rec, { canonicalName: "Gmail", officialHosts: [] }), true);
  assert.equal(matchesIdentity(rec, { canonicalName: "Lichess", officialHosts: ["lichess.org"] }), false);
  assert.equal(matchesIdentity(rec, { canonicalName: "Slack", provider: "Gmail Clone", officialHosts: [] }), false);
});

test("human claims are code-rendered, need provenance, and cannot exceed the observed testing scope", () => {
  const rec = parseHumanObservation(raw());
  const ctx = contextFromPacket(makePacket(), [refFromHuman(rec)], "2026-12-06");
  const cands = humanCandidates(rec);
  assert.equal(validateCandidates(cands, ctx).rejected.length, 0);
  const gate = cands.find((c) => c.findingId === "HF-6")!;
  const bad = (over: Record<string, unknown>) => validateCandidates([{ ...gate, key: "x", ...over }], ctx).rejected[0]!.reasons.join();
  assert.match(bad({ gate: { kind: "no_approval_required", route: "own_production" } }), /human_observation_scope_exceeded/);
  assert.match(bad({ observedScope: "general" }), /human_observation_scope_exceeded/);
  assert.match(bad({ gate: { kind: "mandatory_approval", route: "own_test" } }), /observation_cannot_establish_gate/);
  assert.match(bad({ support: undefined }), /human_claim_requires_support/);
  assert.match(bad({ text: "Verification is never needed for Gmail apps." }), /text_not_code_rendered/);
  assert.match(bad({ evidence: [{ kind: "observation", observationId: "H-gmail-001", about: "human", relation: "statement:HF-99" }] }), /invalid_relation/);
  assert.equal(renderObservationText(refFromHuman(rec), "statement:HF-6")!.startsWith("Observed by the user on 2026-12-06 (screenshot-described by the user"), true);
});

test("ledger summary counts validated, unvalidated, Unknown and rejected-by-layer claims", () => {
  const l = mkLedger([cover("testing", "test_access"), cover("testing", "test_blockers")], { rejected: [{ key: "r", text: "x", critical: true, layer: 5, reasons: ["semantic:structure_no"] }] });
  const s = summarizeLedger(l);
  assert.equal(s.validated, 2);
  assert.equal(s.rejected, 1);
  assert.deepEqual(s.rejectedByLayer, { 5: 1 });
  assert.equal(s.critical.rejected, 1);
  assert.equal(s.fields["testing"], "supported");
});
