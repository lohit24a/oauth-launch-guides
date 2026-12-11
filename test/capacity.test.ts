// Normalization capacity (correction 2) and concurrency-safe spending (safeguard 3): many findings never become a new
// bottleneck, and the support check's call and money survive two parallel normalization calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePacket } from "../src/lib/evidence/normalize.ts";
import { buildLedger, mergeEquivalent, NORMALIZATION_RESERVE_USD, SUPPORT_CHECK_RESERVE_USD } from "../src/lib/evidence/build.ts";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import { BudgetGuard } from "../src/lib/claude/budgetGuard.ts";
import { MODEL } from "../src/lib/claude/model.ts";
import type { LlmCall } from "../src/lib/claude/port.ts";
import type { FieldId } from "../src/lib/research/types.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";
import { ledgerModel, mc } from "./helpers/model.ts";
import { makePacket, mkSource, SRC, T } from "./helpers/packet.ts";

const D = "2026-12-08";
const SENTENCES = Array.from({ length: 40 }, (_, i) => `Rule ${i} says that apps in group ${i} must complete step ${i} before launch.`);
const found = (id: string, quote: string) => ({ id, text: `Statement ${id}.`, evidence: { kind: "source" as const, sourceId: SRC.official, quote } });
function bigPacket() {
  const p = makePacket({ sources: [mkSource(SRC.official, SENTENCES.join(" "))] });
  const take = (from: number, to: number, prefix: string) => SENTENCES.slice(from, to).map((s, i) => found(`${prefix}${i}`, s));
  const by: Partial<Record<FieldId, ReturnType<typeof take>>> = { production: take(0, 20, "p"), testing: take(20, 32, "t"), registration: take(32, 40, "g") };
  p.fields = p.fields.map((f) => (by[f.field] ? { ...f, findings: by[f.field]! } : f));
  return p;
}
/** Claims for the first few findings a prompt holds, citing what the prompt showed. */
const echo = (user: string) => [...user.matchAll(/^FINDING (\S+) field=(\w+) [^\n]*\n  assessed text: ([^\n]*)\n  cites: ([^\n]*)$/gm)].slice(0, 4).map((m) => mc({ key: m[1], field: m[2], text: m[3], evidence: [{ passages: m[4]!.split(/,\s*/) }] }));

test("forty findings run as two parallel calls and every one of them is sent", async () => {
  const prompts: string[] = [];
  const llm = new FakeLlm((c) => { prompts.push(c.user); return reply({ text: JSON.stringify({ claims: echo(c.user) }) }); });
  const packet = bigPacket();
  const r = await normalizePacket(packet, contextFromPacket(packet, [], D), llm, { timeoutMs: 1000 });
  assert.equal(prompts.length, 2);
  for (const f of packet.fields.flatMap((x) => x.findings)) assert.equal(prompts.filter((u) => u.includes(`FINDING ${f.id} `)).length, 1, f.id);
  assert.deepEqual(r.unprocessed, []);
  assert.equal(new Set((r.candidates as Array<{ key: string }>).map((c) => c.key)).size, r.candidates.length, "keys from the two calls stay distinct");
  assert.equal(r.status, "ok");
});

test("one failed call of two keeps the other's claims and records the failed call's setup fields", async () => {
  let n = 0;
  const llm = new FakeLlm((c) => (n++ === 0 ? reply({ ok: false, text: "", error: "timeout" }) : reply({ text: JSON.stringify({ claims: echo(c.user) }) })));
  const packet = bigPacket();
  const r = await normalizePacket(packet, contextFromPacket(packet, [], D), llm, { timeoutMs: 1000 });
  assert.equal(r.status, "ok");
  assert.ok(r.failed!.length > 0, "what the failed call held is recorded, never silently dropped");
  assert.deepEqual(r.unprocessed, [], "a failed call is not the claim limit");
  assert.deepEqual(r.calls!.map((c) => c.status).sort(), ["fallback", "ok"]);
});

/** A model that reserves and bills the most each call can cost, replying one tick later so parallel calls overlap. */
function billedModel(guard: BudgetGuard, seen: Array<[string, boolean]>) {
  const base = ledgerModel();
  return new FakeLlm(async (c: LlmCall) => {
    const promptTokens = c.purpose === "semantic_check" ? 40_000 : 12_000;
    const res = guard.reserve({ model: MODEL, promptTokens, maxTokens: 12_000, searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
    seen.push([c.purpose, res.ok]);
    if (!res.ok) return reply({ ok: false, text: "", refused: res.reason });
    await new Promise((r) => setImmediate(r));
    guard.reconcile(res.id, { inputTokens: Math.floor(promptTokens * 1.3), outputTokens: 12_000, cacheTokens: 0, searches: 0 });
    return c.purpose === "normalization" ? reply({ text: JSON.stringify({ claims: echo(c.user) }) }) : base.call(c);
  });
}
/** A run's guard after research, with exactly `left` still unspent (the validation holdback already released). */
function guardWith(left: number) {
  const guard = new BudgetGuard(1.5, { maxRequests: 12, maxTokensPerRequest: 12_000, maxPromptTokens: 60_000, maxSonnet: 0 });
  guard.setHold({ usd: 0.4, requests: 3 });
  guard.injectSpend(1.5 - left);
  guard.releaseHold();
  return guard;
}

test("the support check survives two normalization calls billed at their maximum", async () => {
  const guard = guardWith(2 * NORMALIZATION_RESERVE_USD + SUPPORT_CHECK_RESERVE_USD + 0.002);
  const seen: Array<[string, boolean]> = [];
  await buildLedger(bigPacket(), { llm: billedModel(guard, seen), evaluationDate: D, spend: guard });
  assert.deepEqual(seen, [["normalization", true], ["normalization", true], ["semantic_check", true]]);
  assert.ok(guard.snapshot().total <= 1.5);
});

test("with money for only one normalization, one runs and the support check still happens", async () => {
  const guard = guardWith(NORMALIZATION_RESERVE_USD + SUPPORT_CHECK_RESERVE_USD + 0.002);
  const seen: Array<[string, boolean]> = [];
  await buildLedger(bigPacket(), { llm: billedModel(guard, seen), evaluationDate: D, spend: guard });
  assert.deepEqual(seen, [["normalization", true], ["semantic_check", true]]);
});

test("when even one normalization cannot be paid, the support check's money is never taken by it", async () => {
  const guard = guardWith(SUPPORT_CHECK_RESERVE_USD + 0.002);
  const seen: Array<[string, boolean]> = [];
  const ledger = await buildLedger(bigPacket(), { llm: billedModel(guard, seen), evaluationDate: D, spend: guard });
  assert.deepEqual(seen[0], ["normalization", false]);
  assert.equal(ledger.pipeline.normalization.status, "fallback");
});

test("one fact stated twice is checked once; two different requirements are both kept", () => {
  const packet = makePacket();
  const ctx = contextFromPacket(packet, [], D);
  const req = (key: string, text: string, requirement: string) => ({ key, field: "production" as const, topic: "gate" as const, text, evidence: [{ kind: "source" as const, sourceId: SRC.official, quote: T.prereq }], gate: { kind: "prerequisite" as const, route: "own_production" as const, requirement } });
  const { claims } = validateCandidates([req("a", "A privacy policy URL is required.", "privacy_policy"), req("b", "Publish a privacy policy URL before review.", "privacy_policy"), req("c", "Submit for review.", "submission")], ctx);
  assert.equal(claims.length, 3);
  assert.deepEqual(mergeEquivalent(claims).map((c) => c.key), ["a", "c"]);

});
