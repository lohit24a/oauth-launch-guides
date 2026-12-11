import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNormalizationInput, fallbackCandidates, normalizePacket, observationCandidates } from "../src/lib/evidence/normalize.ts";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";
import { asCited } from "./helpers/model.ts";
import { SRC, T, makePacket, mkSource, unresolvedField } from "./helpers/packet.ts";
import type { ResearchPacket } from "../src/lib/research/types.ts";
import { ACCESS_ROLES, GATE_ROLES } from "../src/lib/evidence/ledger.ts";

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
const call = (c: unknown[]) => new FakeLlm((x) => reply({ text: JSON.stringify({ claims: asCited(x.user, c) }), usage: { inputTokens: 1000, outputTokens: 400, searches: 0, fetches: 0 }, usd: 0.002 }));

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
  assert.match(c.user, /^\[(P\d+\.\d+)\] Starting March 3, 2027/m, "dated passages are shown");
  assert.match(c.user, /=== DATED PASSAGES[^\n]*\nP\d+\.\d+/);
  assert.ok(!c.user.includes("Some unverified page") && !c.user.includes(SRC.unverified), "unverified content never reaches the model as evidence");
  const schema = JSON.stringify(c.jsonSchema);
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
    out({ key: "d", evidence: [{ passages: ["src_aaaaaaaaaaaa"] }] }),
  ]);
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  // an invented source or a reworded quote cannot even be cited: there is no passage id for it
  assert.deepEqual(r.modelRejections.filter((x) => x.reasons[0]?.startsWith("citation:")).map((x) => x.key).sort(), ["a", "b", "d"]);
  const v = validateCandidates(r.candidates, ctxOf(p));
  assert.equal(v.claims.length, 0);
  assert.deepEqual(v.rejected.map((x) => [x.key, x.layer]), [["c", 3]], "an unsupported number is still caught by layer 3");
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
  p.fields = p.fields.map((f) => (f.field === "human_handover" ? unresolvedField("human_handover") : f));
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
  const truncated = (user: string) => {
    const [good, second] = asCited(user, [out(), out({ key: "n2", text: "Second claim." })]).map((x) => JSON.stringify(x));
    return `{"claims":[${good},${second},{"key":"n3","field":"production","topic":"gate","text":"cut of`;
  };
  const llm = new FakeLlm((x) => reply({ text: truncated(x.user), usage: { inputTokens: 1000, outputTokens: 6000, searches: 0, fetches: 0 } }));
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  assert.equal(r.status, "ok");
  assert.match(r.reason ?? "", /truncated_output_salvaged:2/);
  assert.deepEqual((r.candidates as Array<{ key: string }>).map((c) => c.key), ["n1", "n2"]);
  const none2 = await normalizePacket(p, ctxOf(p), new FakeLlm(() => reply({ text: '{"claims":[{"key":"n3","fie' })), { timeoutMs: 1000 });
  assert.equal(none2.status, "fallback", "nothing complete to salvage falls back");
  assert.ok(!JSON.stringify(r.candidates).includes("cut of"));
});

// ---- passage citations: normalization cites what it was shown; code fills the quote ----
const SECTIONED = [
  "Using the API",
  "We invite anyone to use our services so long as the licenses and our rules are followed.",
  "Our services include API access and data exports.",
  "You can use our services in your own applications, projects or research.",
  "Account rules",
  "Each person may hold one account.",
  "Accounts may be closed for abuse.",
  "Closed accounts lose API access.",
].join("\n");

function sectionedPacket(): ResearchPacket {
  const p = makePacket({ sources: [mkSource(SRC.official, SECTIONED)] });
  const prod = unresolvedField("production");
  prod.findings = [{ id: "F1", text: "Anyone may use the services.", evidence: { kind: "source", sourceId: SRC.official, quote: "Our services include API access and data exports." } }];
  prod.status = "partial";
  p.fields = p.fields.map((f) => (f.field === "production" ? prod : f));
  return p;
}

test("normalization shows each finding's passages with its section heading and neighbours, never the next section", () => {
  const p = sectionedPacket();
  const input = buildNormalizationInput(p, ctxOf(p));
  assert.match(input.user, /^## Using the API$/m, "headings are context without an id");
  assert.match(input.user, /^\[P1\.2\] We invite anyone/m);
  assert.match(input.user, /^\[P1\.4\] You can use our services/m);
  assert.doesNotMatch(input.user, /Each person may hold one account/, "neighbours stop at the next heading");
  assert.match(input.user, /FINDING F1 field=production[^\n]*\n  assessed text: [^\n]*\n  cites: P1\.3$/m);
  assert.doesNotMatch(JSON.stringify(input.schema), /"quote"/, "the model never types a quotation");
});

test("normalization claims cite consecutive ids; code fills the exact quote with its qualifier", async () => {
  const p = sectionedPacket();
  const llm = call([out({ key: "open", topic: "descriptive", text: "Anyone may use the services, including API access, in their own applications if the rules are followed.", evidence: [{ passages: ["P1.2", "P1.3", "P1.4"] }], gate: none, component: "eligibility_gates", componentStatus: "not_applicable" })]);
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  const c = r.candidates[0] as { evidence: Array<{ sourceId: string; quote: string }> };
  assert.deepEqual(c.evidence, [{ kind: "source", sourceId: SRC.official, quote: "We invite anyone to use our services so long as the licenses and our rules are followed. Our services include API access and data exports. You can use our services in your own applications, projects or research." }]);
  assert.equal(validateCandidates(r.candidates, ctxOf(p)).claims.length, 1);
});

test("an invalid citation is rejected: critical for a gate or an access statement, with what it asserted; not critical for a descriptive claim", async () => {
  const p = sectionedPacket();
  const llm = call([
    out({ key: "gate-bad", evidence: [{ passages: ["P1.6"] }] }),
    out({ key: "access-bad", topic: "descriptive", text: "Use is open.", evidence: [{ passages: ["P1.2", "P1.4"] }], gate: none, component: "eligibility_gates", componentStatus: "not_applicable" }),
    out({ key: "plain-bad", topic: "descriptive", text: "Accounts exist.", evidence: [{ passages: ["P9.1"] }], gate: none, component: "" }),
  ]);
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  assert.equal(r.candidates.length, 0);
  const by = (k: string) => r.modelRejections.find((x) => x.key === k)!;
  assert.deepEqual([by("gate-bad").critical, by("gate-bad").gate?.kind, by("gate-bad").reasons[0]?.split(":").slice(0, 2).join(":")], [true, "mandatory_approval", "citation:unseen_passage"]);
  assert.deepEqual([by("access-bad").critical, by("access-bad").component, by("access-bad").componentStatus, by("access-bad").reasons[0]?.split(":").slice(0, 2).join(":")], [true, "eligibility_gates", "not_applicable", "citation:gapped_citation"]);
  assert.equal(by("plain-bad").critical, false);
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

test("'up to N' arrives as a range starting at 0 (the reply schema needs a number); it is read as an upper bound, not a stated 0 (Spotify replay, 2026-12-08)", async () => {
  const WAIT = "The app review team will test out your app and send you feedback by email. This review process can take up to six weeks.";
  const p = makePacket({ sources: [mkSource(SRC.official, WAIT)] });
  const time = unresolvedField("time");
  time.findings = [{ id: "F1", text: "Review can take up to six weeks.", evidence: { kind: "source", sourceId: SRC.official, quote: WAIT } }];
  p.fields = p.fields.map((f) => (f.field === "time" ? time : f));
  const llm = call([out({ key: "w", field: "time", topic: "timeline", text: "The app review process can take up to six weeks.", evidence: [{ kind: "source", sourceId: SRC.official, quote: WAIT }], gate: { ...none, kind: "wait_time", route: "own_production", stage: "production_ready", total: true, rangeMin: 0, rangeMax: 6, rangeUnit: "weeks" }, component: "waiting_range", findingId: "F1" })]);
  const r = await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  assert.deepEqual((r.candidates[0] as Record<string, any>).gate.range, { max: 6, unit: "weeks" });
  const v = validateCandidates(r.candidates, ctxOf(p));
  assert.equal(v.claims.length, 1, JSON.stringify(v.rejected));
});

// ---- 2026-12-10, from the live Miro benchmark ----
test("a claim with empty text is set aside on its own, with its pages; the rest of the reply is kept and nothing empty reaches the support check", async () => {
  const p = withFindings();
  const r = await normalizePacket(p, ctxOf(p), call([out({ key: "empty", text: "   " }), out({ key: "kept" })]), { timeoutMs: 1000 });
  assert.deepEqual(r.candidates.map((c) => (c as { key: string }).key), ["kept"]);
  const e = r.modelRejections.find((x) => x.key === "empty")!;
  assert.deepEqual([e.layer, e.reasons, e.critical, e.gate?.kind, e.sourceIds], [1, ["empty_text"], true, "mandatory_approval", [SRC.official]]);
  assert.ok((e.quotes ?? []).length > 0, "its exact evidence stays with it");
});

test("normalization rules: self-service credentials without widening the route on silence; administrator approval apart from installation; ordinary terms are prerequisites", () => {
  const p = withFindings();
  const sys = buildNormalizationInput(p, ctxOf(p)).system;
  assert.match(sys, /component registration_path, gate kind route_available/);
  assert.match(sys, /never choose any because the passages are silent/);
  assert.match(sys, /Credentials that need an application, partner approval, a sales contact or a waitlist are restricted_access or mandatory_approval, never route_available/);
  assert.match(sys, /formally approve the app before their users can connect is mandatory_approval with approver customer_admin/);
  assert.match(sys, /install or enable the app \(an action, not a review\) is a prerequisite with approver customer_admin/);
  assert.match(sys, /minimum age[^"]*are prerequisites, never restricted_access/);
  assert.match(sys, /`text` non-empty/);
  assert.ok(sys.includes(GATE_ROLES.restricted_access) && /minimum age/.test(GATE_ROLES.restricted_access), "the support check reads the same narrower definition");
  assert.ok(sys.includes(ACCESS_ROLES.test_access) && /team or workspace/.test(ACCESS_ROLES.test_access));
  assert.match(ACCESS_ROLES.test_access, /before a provider review unless the evidence says so/);
});

test("normalization keeps the reply diagnostics (status, incomplete reason, served model, reasoning tokens) and says why a reply was unusable", async () => {
  const p = withFindings();
  const cut = await normalizePacket(p, ctxOf(p), new FakeLlm(() => reply({ text: '{"claims":[{"key":"n1","fie', status: "incomplete", incompleteReason: "max_output_tokens", servedModel: "gpt-6.2-sol-2026-11-30", reasoningTokens: 7000 })), { timeoutMs: 1000 });
  assert.equal(cut.status, "fallback");
  assert.equal(cut.reason, "unparseable_output:incomplete_max_output_tokens");
  assert.deepEqual(cut.reply, { status: "incomplete", incompleteReason: "max_output_tokens", servedModel: "gpt-6.2-sol-2026-11-30", reasoningTokens: 7000 });
  const refused = await normalizePacket(p, ctxOf(p), new FakeLlm(() => reply({ ok: false, text: "", error: "model_refusal", refusedByModel: true, status: "completed" })), { timeoutMs: 1000 });
  assert.equal(refused.reply?.refusedByModel, true);
});

test("the normalizer never offers a listing as an example of an optional gate; optional needs cited evidence for the route", async () => {
  const p = withFindings();
  const llm = call([out()]);
  await normalizePacket(p, ctxOf(p), llm, { timeoutMs: 1000 });
  const prompt = llm.calls[0]!.system + llm.calls[0]!.user;
  assert.doesNotMatch(prompt, /optional gates such as a marketplace listing/);
  assert.match(prompt, /optional=true only when the cited evidence establishes that this specific listing or review is optional for the route being evaluated/);
  assert.match(prompt, /not optional merely because it is a listing/);
  assert.match(prompt, /not a requirement for direct distribution/);
});
