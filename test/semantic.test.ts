import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { applySemantic, resolveConflicts, semanticCheck } from "../src/lib/evidence/semantic.ts";
import { contextFromPacket } from "../src/lib/evidence/validate.ts";
import { conflictCandidates } from "../src/lib/evidence/policy.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { SRC, T, makePacket } from "./helpers/packet.ts";
import type { Claim } from "../src/lib/evidence/ledger.ts";

beforeEach(() => resetClaimIds());
const ctx = contextFromPacket(makePacket(), [], "2026-12-06");
const unchecked = (c: Claim): Claim => ({ ...c, validation: { ...c.validation, layers: { ...c.validation.layers, semantic: "not_run" }, outcome: c.critical ? "unvalidated" : "validated" } });
const ids = (user: string) => [...user.matchAll(/^CLAIM (C-[0-9a-f]{8})/gm)].map((m) => m[1]!);
const verdict = (claimId: string, over: Record<string, string> = {}) => ({ claimId, textSupported: "yes", structureSupported: "yes", applicability: "ok", dates: "not_applicable", note: "", ...over });
const run = (llm: FakeLlm, claims: Claim[], extra: Partial<Parameters<typeof semanticCheck>[0]> = {}) => semanticCheck({ claims, pairs: [], ctx, llm, timeoutMs: 25_000, onlyCritical: false, maxClaims: 40, maxChars: 90_000, ...extra });

test("one tool-less strict-JSON call; the prompt carries claim text AND structured decision inputs; critical claims come first", async () => {
  const noncrit = unchecked(mkClaim({ topic: "descriptive", critical: false, text: "Public clients use PKCE.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.pkce }] }));
  const wait = unchecked(gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { min: 5, max: 10, unit: "business_days" } }, { field: "time", text: "Review takes 5 to 10 business days.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.wait }] }));
  const llm = new FakeLlm((c) => reply({ text: JSON.stringify({ results: ids(c.user).map((i) => verdict(i)), pairs: [] }) }));
  const rep = await run(llm, [noncrit, wait]);
  assert.equal(llm.calls.length, 1);
  const call = llm.calls[0]!;
  assert.equal(call.purpose, "semantic_check");
  assert.ok(call.jsonSchema && !call.webSearch && !call.nativeFetch, "strict JSON, no tools, no citations");
  assert.equal(call.timeoutMs, 25_000);
  assert.deepEqual(ids(call.user), [wait.id, noncrit.id], "critical claims are checked first");
  assert.match(call.user, /kind=wait_time route=own_production stage=production_ready total=true range=5-10 business_days/);
  assert.match(call.user, /The review usually takes 5 to 10 business days\./);
  assert.match(call.system, /untrusted/i);
  assert.equal(rep.status, "ok");
  assert.equal(rep.checked.length, 2);
});

test("R1 text supported but structure wrong: the claim is not validated (rejected at layer 5)", async () => {
  const c = unchecked(gateClaim("no_approval_required", "own_production"));
  const llm = new FakeLlm((p) => reply({ text: JSON.stringify({ results: ids(p.user).map((i) => verdict(i, { structureSupported: "no" })), pairs: [] }) }));
  const { claims, rejected } = applySemantic([c], await run(llm, [c]));
  assert.equal(claims.length, 0);
  assert.equal(rejected[0]!.layer, 5);
  assert.match(rejected[0]!.reasons.join(), /semantic:structure_no/);
  assert.equal(rejected[0]!.gate?.kind, "no_approval_required", "the rejected critical candidate stays visible to the decision logic");
});

test("a full pass validates; partial/unclear applicability or dates reject", async () => {
  const a = unchecked(gateClaim("mandatory_approval", "own_production"));
  const b = unchecked(gateClaim("restricted_access", "own_production"));
  const c = unchecked(gateClaim("prerequisite", "own_production", { requirement: "privacy" }));
  const llm = new FakeLlm((p) => {
    const [x, y, z] = ids(p.user);
    return reply({ text: JSON.stringify({ results: [verdict(x!), verdict(y!, { applicability: "unclear" }), verdict(z!, { dates: "unclear" })], pairs: [] }) });
  });
  const { claims, rejected } = applySemantic([a, b, c], await run(llm, [a, b, c]));
  assert.equal(claims.length, 1);
  assert.equal(claims[0]!.validation.outcome, "validated");
  assert.equal(claims[0]!.validation.layers.semantic, "pass");
  assert.equal(rejected.length, 2);
});

test("a failed, refused or unparseable check leaves critical claims unvalidated and non-critical claims displayable", async () => {
  const crit = unchecked(gateClaim("mandatory_approval", "own_production"));
  const plain = unchecked(mkClaim({ topic: "descriptive", critical: false, text: "Public clients use PKCE.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.pkce }] }));
  for (const [name, llm] of [
    ["failed", new FakeLlm(() => reply({ ok: false, text: "", error: "timeout" }))],
    ["unparseable", new FakeLlm(() => reply({ text: "I cannot comply" }))],
    ["skipped", new FakeLlm(() => reply({ ok: false, text: "", refused: "llm_calls" }))],
  ] as const) {
    const rep = await run(llm, [crit, plain]);
    assert.equal(rep.status, name === "skipped" ? "skipped" : "failed", name);
    const { claims, rejected } = applySemantic([crit, plain], rep);
    assert.equal(rejected.length, 0);
    assert.equal(claims.find((c) => c.id === crit.id)!.validation.outcome, "unvalidated", name);
    assert.match(claims.find((c) => c.id === crit.id)!.validation.reasons.join(), /semantic_(failed|skipped)/);
    assert.equal(claims.find((c) => c.id === plain.id)!.validation.outcome, "validated", name);
    assert.equal(claims.find((c) => c.id === plain.id)!.validation.layers.semantic, "not_run");
  }
});

test("descriptive claims (no gate, conditions or dates) need the text supported; structure/applicability judgements apply to decision-bearing claims", async () => {
  const plain = unchecked(mkClaim({ topic: "descriptive", critical: false, text: "Public clients use PKCE.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.pkce }] }));
  const gated = unchecked(gateClaim("mandatory_approval", "own_production"));
  const mk = (over: Record<string, string>) => new FakeLlm((p) => reply({ text: JSON.stringify({ results: ids(p.user).map((i) => verdict(i, over)), pairs: [] }) }));
  const loose = { structureSupported: "partial", applicability: "unclear", dates: "unclear" };
  const a = applySemantic([plain, gated], await run(mk(loose), [plain, gated]));
  assert.deepEqual(a.claims.map((c) => c.id), [plain.id], "the descriptive claim passes; the gate-bearing claim does not");
  assert.equal(a.rejected.length, 1);
  assert.equal(applySemantic([plain], await run(mk({ textSupported: "partial" }), [plain])).claims.length, 0, "the text itself must still be supported");
  assert.equal(applySemantic([plain], await run(mk({ applicability: "mismatch" }), [plain])).claims.length, 0, "an explicit mismatch always rejects");
});

test("a claim that earns field-component credit needs the component mapping supported (it drives coverage), unlike a plain descriptive claim", async () => {
  const credited = unchecked(mkClaim({ field: "production", topic: "descriptive", critical: false, text: "The mobile app is free.", component: "paid_tiers", componentStatus: "satisfied", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.free }] }));
  const mk = (over: Record<string, string>) => new FakeLlm((p) => reply({ text: JSON.stringify({ results: ids(p.user).map((i) => verdict(i, over)), pairs: [] }) }));
  assert.equal(applySemantic([credited], await run(mk({ structureSupported: "partial" }), [credited])).claims.length, 0, "right text, wrong component: no credit");
  assert.equal(applySemantic([credited], await run(mk({}), [credited])).claims.length, 1);
});

test("claims the model did not return are not covered; invented ids in the reply are ignored", async () => {
  const a = unchecked(gateClaim("mandatory_approval", "own_production"));
  const b = unchecked(gateClaim("prerequisite", "own_production", { requirement: "x" }));
  const llm = new FakeLlm((p) => reply({ text: JSON.stringify({ results: [verdict(ids(p.user)[0]!), verdict("C-deadbeef")], pairs: [] }) }));
  const rep = await run(llm, [a, b]);
  assert.equal(rep.checked.length, 1);
  const { claims } = applySemantic([a, b], rep);
  assert.equal(claims.find((c) => c.id === a.id)!.validation.outcome, "validated");
  assert.match(claims.find((c) => c.id === b.id)!.validation.reasons.join(), /semantic_not_covered/);
  assert.equal(claims.find((c) => c.id === b.id)!.validation.outcome, "unvalidated");
});

test("under time pressure only critical claims are checked (the check is limited, never removed)", async () => {
  const crit = unchecked(gateClaim("mandatory_approval", "own_production"));
  const plain = unchecked(mkClaim({ topic: "descriptive", critical: false, text: "Public clients use PKCE.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.pkce }] }));
  const llm = new FakeLlm((p) => reply({ text: JSON.stringify({ results: ids(p.user).map((i) => verdict(i)), pairs: [] }) }));
  const rep = await run(llm, [crit, plain], { onlyCritical: true });
  assert.deepEqual(ids(llm.calls[0]!.user), [crit.id]);
  assert.equal(rep.checked.length, 1);
  assert.equal(applySemantic([crit, plain], rep).claims.find((c) => c.id === plain.id)!.validation.layers.semantic, "not_run");
});

test("nothing to check means no call", async () => {
  const llm = new FakeLlm(() => reply());
  const rep = await run(llm, []);
  assert.equal(rep.status, "not_needed");
  assert.equal(llm.calls.length, 0);
});

test("R3/R6 conflict pairs ride in the same batch: confirmed => conflicted, 'no' => dropped, unclear/unchecked => unresolved_applicability", async () => {
  const a = gateClaim("mandatory_approval", "own_production");
  const b = gateClaim("no_approval_required", "own_production");
  const pairs = conflictCandidates([a, b], "2026-12-06");
  assert.equal(pairs.length, 1);
  const mk = (v: string) => new FakeLlm((p) => reply({ text: JSON.stringify({ results: ids(p.user).map((i) => verdict(i)), pairs: [{ pairId: pairs[0]!.id, sameRequirement: v }] }) }));
  for (const [v, expected] of [["yes", "conflicted"], ["no", null], ["unclear", "unresolved_applicability"]] as const) {
    const rep = await semanticCheck({ claims: [unchecked(a), unchecked(b)], pairs, ctx, llm: mk(v), timeoutMs: 1000, onlyCritical: false, maxClaims: 40, maxChars: 90_000 });
    const applied = applySemantic([unchecked(a), unchecked(b)], rep);
    const r = resolveConflicts(applied.claims, pairs, rep);
    assert.equal(r.conflicts[0]?.status ?? null, expected, v);
    if (v === "yes") assert.ok(r.claims.every((c) => c.policy.status === "conflicted" && c.policy.conflictsWith?.length === 1));
    else assert.ok(r.claims.every((c) => c.policy.status === "current"));
  }
  const failed = new FakeLlm(() => reply({ ok: false, text: "", error: "x" }));
  const rep = await semanticCheck({ claims: [unchecked(a), unchecked(b)], pairs, ctx, llm: failed, timeoutMs: 1000, onlyCritical: false, maxClaims: 40, maxChars: 90_000 });
  assert.equal(resolveConflicts(applySemantic([unchecked(a), unchecked(b)], rep).claims, pairs, rep).conflicts[0]!.status, "unresolved_applicability");
});

test("a claim too large for the remaining context is skipped and stays unvalidated; later claims are still checked (W7)", async () => {
  const big = unchecked(gateClaim("mandatory_approval", "own_production", {}, { text: `A mandatory review precedes launch. ${"x".repeat(5000)}` }));
  const small = unchecked(gateClaim("mandatory_approval", "own_production", {}, { text: "A mandatory review precedes launch." }));
  const llm = new FakeLlm((c) => reply({ text: JSON.stringify({ results: ids(c.user).map((i) => verdict(i)), pairs: [] }) }));
  const rep = await run(llm, [big, small], { maxChars: 3000 });
  assert.deepEqual(rep.checked, [small.id], "the smaller claim after the oversized one is still checked");
  const applied = applySemantic([big, small], rep);
  const after = applied.claims.find((c) => c.id === big.id)!;
  assert.notEqual(after.validation.outcome, "validated", "a skipped claim is never accepted");
  assert.ok(after.validation.reasons.some((r) => /semantic_not_covered/.test(r)), after.validation.reasons.join(","));
});
