import { test } from "node:test";
import assert from "node:assert/strict";
import { fallbackCandidates, normalizePacket, observationCandidates } from "../src/lib/evidence/normalize.ts";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";
import { SRC, T, makePacket, unresolvedField } from "./helpers/packet.ts";
import type { ResearchPacket } from "../src/lib/research/types.ts";

function withFindings(): ResearchPacket {
  const p = makePacket();
  const prod = unresolvedField("production");
  prod.findings = [
    { id: "F1", text: "A mandatory review is required before launch.", evidence: { kind: "source", sourceId: SRC.official, quote: T.review } },
    { id: "F2", text: "Supports PKCE.", evidence: { kind: "source", sourceId: SRC.official, quote: T.pkce } },
    { id: "F3", text: "No OIDC metadata is published.", evidence: { kind: "observation", observationId: "O-1" } },
  ];
  prod.components = prod.components.map((c) => (c.id === "mandatory_approval" ? { ...c, status: "satisfied" as const, findingIds: ["F1"] } : c));
  prod.status = "partial";
  p.fields = p.fields.map((f) => (f.field === "production" ? prod : f));
  return p;
}
const ctxOf = (p: ResearchPacket) => contextFromPacket(p, [], "2026-12-06");
const none = { kind: "none", route: "any", requirement: "", optional: false, stage: "none", total: false, rangeMin: 0, rangeMax: 0, rangeUnit: "none", capabilityId: "", scopes: [], property: 0, value: "none" };
const out = (over: Record<string, unknown> = {}) => ({ key: "n1", field: "production", topic: "gate", text: "A mandatory review precedes launch.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.review }], gate: { ...none, kind: "mandatory_approval", route: "own_production" }, component: "mandatory_approval", componentStatus: "satisfied", appliesTo: "", when: { capability: [], audience: [], data: [] }, policy: { status: "current", publishedAt: "", effectiveAt: "", supersededByKey: "" }, findingId: "F1", ...over });
const call = (c: unknown[]) => new FakeLlm(() => reply({ text: JSON.stringify({ claims: c }), usage: { inputTokens: 1000, outputTokens: 400, searches: 0, fetches: 0 }, usd: 0.002 }));

test("one bounded tool-less strict-JSON call; findings are offered as UNVALIDATED candidates; ids are restricted to retained non-unverified sources", async () => {
  const p = withFindings();
  const llm = call([out()]);
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 35_000 });
  assert.equal(llm.calls.length, 1);
  const c = llm.calls[0]!;
  assert.equal(c.purpose, "normalization");
  assert.ok(c.jsonSchema && !c.webSearch && !c.nativeFetch && c.timeoutMs === 35_000);
  assert.match(c.user, /FINDING F1 field=production/);
  assert.match(c.user, /unvalidated/i);
  assert.match(c.user, /DATELINE src_aaaaaaaaaaaa: "Starting March 3, 2027/);
  assert.ok(!c.user.includes("Some unverified page"), "unverified content never reaches the model as evidence");
  const schema = JSON.stringify(c.jsonSchema);
  assert.ok(schema.includes(SRC.official) && schema.includes(SRC.third) && !schema.includes(SRC.unverified));
  assert.ok(!/"observation"/.test(schema), "the model cannot author observation claims; probe facts are rendered by code");
  assert.equal(r.status, "ok");
  assert.equal(r.candidates.length, 1);
});

test("model output is converted to candidates: sentinel values dropped, gate/range/when/policy mapped", async () => {
  const p = withFindings();
  const llm = call([out({ key: "w", field: "time", topic: "timeline", text: "Review takes 5 to 10 business days.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.wait }], gate: { ...none, kind: "wait_time", route: "own_production", stage: "production_ready", total: true, rangeMin: 5, rangeMax: 10, rangeUnit: "business_days" }, component: "waiting_range", appliesTo: "new apps", when: { capability: [], audience: ["public"], data: [] } }),
  out({ key: "u", field: "production", topic: "gate", text: "New apps must complete a security assessment from March 3, 2027.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.future }], gate: { ...none, kind: "security_assessment", route: "own_production" }, component: "", policy: { status: "upcoming", publishedAt: "", effectiveAt: "March 3, 2027", supersededByKey: "" } })]);
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  const [cand, up] = r.candidates as Array<Record<string, any>>;
  assert.deepEqual(cand!.gate, { kind: "wait_time", route: "own_production", stage: "production_ready", total: true, range: { min: 5, max: 10, unit: "business_days" } });
  assert.deepEqual(cand!.conditions, { appliesTo: "new apps", when: { audience: ["public"] } });
  assert.deepEqual(up!.policy, { status: "upcoming", effectiveAt: "March 3, 2027" });
  assert.equal(up!.component, undefined);
  assert.equal(cand!.origin, "normalization");
  const v = validateCandidates(r.candidates, ctxOf(p));
  assert.equal(v.claims.length, 2, JSON.stringify(v.rejected));
});

test("the redundant topic is derived from the gate by code: a mismatched model topic is repaired, never trusted", async () => {
  const p = withFindings();
  const llm = call([
    out({ key: "g", field: "testing", topic: "test_access", text: "Requests need a User-Agent header.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.pkce }], gate: { ...none, kind: "prerequisite", route: "any", requirement: "user_agent" }, component: "test_access" }),
    out({ key: "d", field: "production", topic: "cost", text: "Registration is free.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.free }], gate: none, component: "" }),
  ]);
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  const [g, d] = r.candidates as Array<{ topic: string; gate?: unknown }>;
  assert.equal(g!.topic, "gate");
  assert.equal(d!.topic, "descriptive");
  assert.equal(d!.gate, undefined, "no gate fact is invented for a descriptive claim");
  assert.equal(validateCandidates(r.candidates, ctxOf(p)).claims.length, 2);
});

test("untrusted output cannot smuggle invented ids, wrong quotes or unsupported numbers past validation", async () => {
  const p = withFindings();
  const llm = call([
    out({ key: "a", evidence: [{ kind: "source", sourceId: "src_invented00000", quote: T.review }] }),
    out({ key: "b", evidence: [{ kind: "source", sourceId: SRC.official, quote: "Production apps require a mandatory review by the Zeta team." }] }),
    out({ key: "c", text: "Review takes 99 days.", topic: "descriptive", gate: none }),
  ]);
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  const v = validateCandidates(r.candidates, ctxOf(p));
  assert.equal(v.claims.length, 0);
  assert.deepEqual(v.rejected.map((x) => x.layer).sort(), [2, 3, 3]);
});

test("malformed items are dropped individually; the rest survive; the cap is enforced", async () => {
  const p = withFindings();
  const many = Array.from({ length: 40 }, (_, i) => out({ key: `n${i}`, text: `Claim number ${i}.` }));
  const r = await normalizePacket(p, ctxOf(p), call([{ nonsense: true }, ...many]), { timeoutMs: 1000, maxClaims: 24 });
  assert.equal(r.status, "ok");
  assert.equal(r.candidates.length, 24);
  const malformed = r.modelRejections.filter((x) => !x.reasons.includes("claim_limit"));
  assert.equal(malformed.length, 1);
  assert.equal(malformed[0]!.layer, 1);
  const overLimit = r.modelRejections.filter((x) => x.reasons.includes("claim_limit"));
  assert.equal(overLimit.length, 16, "requirement claims over the limit stay visible as unresolved");
  assert.ok(overLimit.every((x) => x.critical && x.gate?.kind === "mandatory_approval"));
});

test("model failure, refusal or unparseable output falls back; nothing paraphrased is promoted (S1)", async () => {
  const p = withFindings();
  for (const llm of [new FakeLlm(() => reply({ ok: false, text: "", error: "boom" })), new FakeLlm(() => reply({ ok: false, text: "", refused: "llm_calls" })), new FakeLlm(() => reply({ text: "not json" }))]) {
    const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
    assert.equal(r.status, "fallback");
    assert.ok(r.reason);
    const cands = r.candidates as Array<{ text: string; component?: string; gate?: unknown; evidence: Array<{ quote: string }> }>;
    assert.equal(cands.length, 2, "only the two source findings, as verbatim excerpts");
    for (const c of cands) {
      assert.match(c.text, /^The official source states: "/);
      assert.ok(c.text.includes(c.evidence[0]!.quote));
      assert.equal(c.component, undefined, "no component credit without validation");
      assert.equal(c.gate, undefined, "no gate facts without the model");
    }
    assert.ok(r.modelRejections.some((x) => x.reasons.includes("paraphrase_not_validated") && x.text.includes("mandatory review is required")));
    const v = validateCandidates(r.candidates, ctxOf(p));
    assert.equal(v.claims.length, 2);
    assert.equal(v.claims.find((c) => /mandatory review/.test(c.text))!.validation.outcome, "unvalidated", "approval-like verbatim text is critical and cannot support a verdict");
    assert.equal(v.claims.find((c) => /PKCE/.test(c.text))!.validation.outcome, "validated");
  }
  assert.equal(fallbackCandidates(p).candidates.length, 2);
});

test("a reply cut off at the token limit keeps its complete claims; the cut-off item is dropped, never repaired", async () => {
  const p = withFindings();
  const good = JSON.stringify(out());
  const second = JSON.stringify(out({ key: "n2", text: "Second claim." }));
  const truncated = `{"claims":[${good},${second},{"key":"n3","field":"production","topic":"gate","text":"cut of`;
  const llm = new FakeLlm(() => reply({ text: truncated, usage: { inputTokens: 1000, outputTokens: 6000, searches: 0, fetches: 0 } }));
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  assert.equal(r.status, "ok");
  assert.match(r.reason ?? "", /truncated_output_salvaged:2/);
  assert.deepEqual((r.candidates as Array<{ key: string }>).map((c) => c.key), ["n1", "n2"]);
  const none2 = await normalizePacket(p, ctxOf(p), new FakeLlm(() => reply({ text: '{"claims":[{"key":"n3","fie' })), { timeoutMs: 1000 });
  assert.equal(none2.status, "fallback", "nothing complete to salvage falls back");
  assert.ok(!JSON.stringify(r.candidates).includes("cut of"));
});

test("nothing to normalize means no paid call", async () => {
  const p = makePacket({ sources: [] });
  const llm = new FakeLlm(() => reply());
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  assert.equal(r.status, "skipped");
  assert.equal(llm.calls.length, 0);
});

test("probe observations become code-rendered Tested claims (response, stopping point, next action) that pass layer 4", () => {
  const p = makePacket();
  const cands = observationCandidates(p);
  assert.equal(cands.length, 6);
  const v = validateCandidates(cands, ctxOf(p));
  assert.equal(v.rejected.length, 0, JSON.stringify(v.rejected));
  assert.ok(v.claims.every((c) => c.label === "Tested" && c.validation.outcome === "validated"));
  assert.ok(v.claims.every((c) => !c.gate), "a probe response never carries a gate fact");
  assert.ok(v.claims.some((c) => /not evidence that OAuth is unsupported/.test(c.text)));
});
