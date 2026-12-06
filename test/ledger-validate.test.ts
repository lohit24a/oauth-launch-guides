import { test } from "node:test";
import assert from "node:assert/strict";
import { contextFromPacket, isCritical, validateCandidates } from "../src/lib/evidence/validate.ts";
import { ClaimSchema } from "../src/lib/evidence/ledger.ts";
import { refFromProbe, renderObservationText } from "../src/lib/evidence/observations.ts";
import { T, SRC, makePacket } from "./helpers/packet.ts";

const packet = makePacket();
const ctx = contextFromPacket(packet, [], "2026-12-06");
const src = (quote: string, sourceId: string = SRC.official) => ({ kind: "source" as const, sourceId, quote });
const base = (over: Record<string, unknown> = {}) => ({ key: "k1", field: "production", topic: "gate", text: "A mandatory review precedes launch.", evidence: [src(T.review)], gate: { kind: "mandatory_approval", route: "own_production" }, ...over });
const one = (c: unknown) => validateCandidates([c], ctx);
const rej = (c: unknown) => { const r = one(c); assert.equal(r.claims.length, 0, "must be rejected"); return r.rejected[0]!; };

test("a well-supported Sourced claim passes all deterministic layers and gets a stable id, label and retrieval date", () => {
  const r = one(base());
  assert.equal(r.rejected.length, 0);
  const c = r.claims[0]!;
  assert.match(c.id, /^C-[0-9a-f]{8}$/);
  assert.equal(c.label, "Sourced");
  assert.equal(c.critical, true);
  assert.deepEqual(c.validation.layers, { schema: "pass", source: "pass", quote_numeric: "pass", observation: "n/a", semantic: "not_run" });
  assert.equal(c.validation.outcome, "unvalidated", "layers 1-4 alone never validate a critical claim: layer 5 is still required");
  assert.equal((c.evidence[0] as { retrievedAt?: string }).retrievedAt, "2026-12-06T10:00:00.000Z");
  assert.equal(ClaimSchema.safeParse(c).success, true);
  assert.equal(one(base()).claims[0]!.id, c.id, "ids are stable for identical input");
});

test("layer 1 (typed schema): structure, enums and topic/gate consistency", () => {
  assert.equal(rej({ ...base(), text: "" }).layer, 1);
  assert.equal(rej(base({ topic: "not_a_topic" })).layer, 1);
  assert.equal(rej(base({ unexpected: true })).layer, 1);
  assert.match(rej({ key: "u", field: "cost", topic: "descriptive", text: "Unknown cost", evidence: [] }).reasons.join(), /needs_evidence_or_gap/);
  assert.match(rej(base({ gate: undefined })).reasons.join(), /topic_requires_gate/);
  assert.match(rej(base({ topic: "timeline" })).reasons.join(), /gate_kind_not_allowed_for_topic/);
  assert.match(rej(base({ component: "nope" })).reasons.join(), /unknown_component/);
  assert.match(rej(base({ evidence: [src(T.review), { kind: "observation", observationId: "O-1", about: "rfc8414", relation: "response" }] })).reasons.join(), /mixed_evidence/);
  assert.match(rej(base({ gate: { kind: "wait_time", route: "own_production", range: { min: 10, max: 5, unit: "days" } }, topic: "timeline" })).reasons.join(), /range_min_exceeds_max/);
});

test("an Unknown claim needs a gap, may have no source, and is labelled Unknown", () => {
  const r = one({ key: "u1", field: "time", topic: "unknown_gap", text: "Review duration is not established.", evidence: [], gap: "no approval wait stated in retained evidence", component: "waiting_range" });
  assert.equal(r.claims[0]!.label, "Unknown");
  assert.equal(r.claims[0]!.critical, false);
  assert.match(rej({ key: "u2", field: "time", topic: "unknown_gap", text: "x", evidence: [src(T.wait)], gap: "g" }).reasons.join(), /unknown_cannot_have_evidence/);
});

test("layer 2 (source actually fetched): invented ids, leads and unverified sources are rejected", () => {
  assert.equal(rej(base({ evidence: [src(T.review, "src_invented00000")] })).layer, 2);
  assert.match(rej(base({ evidence: [src(T.review, "L1")] })).reasons.join(), /lead_is_not_evidence/);
  assert.match(rej(base({ evidence: [src("Some unverified page says Acme needs no review at all.", SRC.unverified)] })).reasons.join(), /unverified_source_cannot_support/);
});

test("labels are derived by code: Reported needs a dated third-party source; the model's label is not an input", () => {
  assert.match(rej(base({ topic: "descriptive", gate: undefined, evidence: [src(T.third, SRC.third)] })).reasons.join(), /reported_requires_dated_source/);
  const ok = one(base({ topic: "descriptive", gate: undefined, text: "Reviews reportedly took about 3 weeks.", evidence: [src(T.third, SRC.third)], policy: { publishedAt: "2026-08-01" } }));
  assert.equal(ok.claims[0]!.label, "Reported");
  assert.equal(one(base({ topic: "descriptive", gate: undefined, evidence: [src(T.review), src(T.third, SRC.third)] })).claims[0]!.label, "Sourced");
});

test("layer 3 (quote and numbers): a quote must be in THAT source, numbers must come from the cited text", () => {
  assert.match(rej(base({ evidence: [src("Production apps require a mandatory review by the Zeta team.")] })).reasons.join(), /quote_not_in_source/);
  assert.match(rej(base({ evidence: [src(T.review, SRC.other)] })).reasons.join(), /quote_not_in_source/, "a quote from a different source is not found");
  assert.match(rej(base({ evidence: [src("mandatory")] })).reasons.join(), /quote_too_short/);
  assert.match(rej(base({ topic: "descriptive", gate: undefined, text: "Review takes 7 business days.", evidence: [src(T.wait)] })).reasons.join(), /number_not_supported:7/);
  const wait = (range: Record<string, unknown>) => base({ topic: "timeline", field: "time", text: "Review takes 5 to 10 business days.", evidence: [src(T.wait)], gate: { kind: "wait_time", route: "own_production", stage: "production_ready", total: true, range } });
  assert.equal(one(wait({ min: 5, max: 10, unit: "business_days" })).claims.length, 1);
  assert.match(rej(wait({ min: 5, max: 14, unit: "business_days" })).reasons.join(), /range_not_in_quote/);
  assert.match(rej(wait({ min: 5, max: 10, unit: "weeks" })).reasons.join(), /unit_not_in_quote/);
  assert.match(rej(base({ topic: "scope_mapping", field: "capabilities", text: "Sending mail needs mail.send.", evidence: [src(T.scopes)], gate: { kind: "scope_mapping", route: "any", capabilityId: "send", scopes: ["mail.delete"] } })).reasons.join(), /scope_not_in_quote:mail.delete/);
  assert.match(rej(base({ topic: "policy_change", gate: undefined, text: "New apps need a security assessment.", evidence: [src(T.future)], policy: { status: "upcoming", effectiveAt: "2027-04-01" } })).reasons.join(), /date_not_in_quote/);
  const dated = one(base({ topic: "policy_change", gate: undefined, field: "production", text: "New apps must complete a security assessment from March 3, 2027.", evidence: [src(T.future)], policy: { status: "upcoming", effectiveAt: "March 3, 2027" } }));
  assert.equal(dated.claims.length, 1);
});

test("layer 4 (observation support): existence, kind, topic, code-rendered text and gate prohibition", () => {
  const o1 = refFromProbe(packet.observations[0]!);
  const text = renderObservationText(o1, "response")!;
  const obs = (over: Record<string, unknown> = {}) => ({ key: "o1", field: "authentication", topic: "probe_result", text, evidence: [{ kind: "observation", observationId: "O-1", about: "rfc8414", relation: "response" }], ...over });
  const ok = one(obs());
  assert.equal(ok.claims[0]!.label, "Tested");
  assert.equal(ok.claims[0]!.validation.layers.semantic, "n/a", "descriptive code-rendered observation facts need no AI check");
  assert.equal(ok.claims[0]!.validation.outcome, "validated");
  assert.match(rej(obs({ evidence: [{ kind: "observation", observationId: "O-99", about: "rfc8414", relation: "response" }] })).reasons.join(), /unknown_observation_id/);
  assert.match(rej(obs({ evidence: [{ kind: "observation", observationId: "O-1", about: "oidc", relation: "response" }] })).reasons.join(), /observation_kind_mismatch/, "an OIDC claim cannot cite the RFC 8414 probe");
  assert.match(rej(obs({ text: "OAuth is not supported by Acme." })).reasons.join(), /text_not_code_rendered/);
  assert.match(rej(obs({ topic: "gate", gate: { kind: "route_unavailable", route: "own_test" }, text })).reasons.join(), /observation_cannot_establish_gate/);
  assert.match(rej(obs({ topic: "gate", gate: { kind: "mandatory_approval", route: "own_production" } })).reasons.join(), /observation_cannot_establish_gate/);
  assert.match(rej(obs({ topic: "descriptive" })).reasons.join(), /observation_topic_mismatch/);
  assert.match(rej(obs({ evidence: [{ kind: "observation", observationId: "O-1", about: "rfc8414", relation: "bogus" }] })).reasons.join(), /invalid_relation/);
});

test("criticality is derived by code: any decision-bearing fact or approval-like wording", () => {
  assert.equal(isCritical({ gate: { kind: "route_available", route: "own_test" }, text: "x", quotes: [] }), true);
  assert.equal(isCritical({ text: "Lichess supports PKCE.", quotes: ["authorization code flow"] }), false);
  assert.equal(isCritical({ text: "Apps need a security assessment.", quotes: [] }), true);
  assert.equal(isCritical({ text: "Plain.", quotes: ["a mandatory review applies"] }), true);
});

test("identical candidates are de-duplicated; the second is rejected as a duplicate", () => {
  const r = validateCandidates([base(), base({ key: "k2" })], ctx);
  assert.equal(r.claims.length, 1);
  assert.match(r.rejected[0]!.reasons.join(), /duplicate_claim/);
});
