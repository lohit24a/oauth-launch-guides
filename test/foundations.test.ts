import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractMaterialNumbers, quoteKeySet } from "../src/lib/evidence/numbers.ts";
import { extractMaterialNumbers as phase1Extract } from "../experiments/phase1/src/packet/validate.ts";
import { CappedLlm, GovernedLlm } from "../src/lib/claude/port.ts";
import { PaidClient, type CallControl, type PaidMessage, type PaidParams } from "../src/lib/claude/client.ts";
import { BudgetGuard } from "../src/lib/claude/budgetGuard.ts";
import { loadOrCreateBaseline } from "../src/lib/claude/taskBaseline.ts";
import { RunGovernor } from "../src/lib/net/governor.ts";
import { continuationLimits, defaultLimits } from "../src/lib/research/limits.ts";
import { EventSink } from "../src/lib/research/events.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";

test("number extraction lives in src/lib and the Phase 1 export is the same function", () => {
  assert.equal(extractMaterialNumbers, phase1Extract);
  const keys = extractMaterialNumbers("The fee is $1,000 and review takes 14 days; effective March 3, 2026.");
  assert.ok(keys.includes("1000") && keys.includes("14") && keys.includes("date:2026-03-03"));
  assert.ok(quoteKeySet("Effective March 3, 2026").has("year:2026"));
});

test("CappedLlm refuses calls beyond the cap without calling the model and counts only real calls", async () => {
  const fake = new FakeLlm(() => reply({ text: "ok" }));
  const capped = new CappedLlm(fake, 2);
  const c = { purpose: "t", system: "s", user: "u", maxTokens: 10 };
  assert.equal((await capped.call(c)).ok, true);
  assert.equal((await capped.call(c)).ok, true);
  const third = await capped.call(c);
  assert.equal(third.ok, false);
  assert.equal(third.refused, "llm_calls");
  assert.equal(fake.calls.length, 2);
  assert.deepEqual({ calls: capped.calls, refused: capped.refused }, { calls: 2, refused: 1 });
});

test("continuation limits come from the recorded usage: shared deadline, remaining calls, no tools, per-build cost", () => {
  const base = defaultLimits();
  const a = continuationLimits(base, { elapsedMs: 67_895, claudeCalls: 6 });
  assert.equal(a.deadlineTargetMs, 120_000 - 67_895);
  assert.equal(a.deadlineHardMs, 180_000 - 67_895);
  assert.equal(a.claude.maxCalls, 3, "the smaller of the build limit (3) and the remaining end-to-end allowance (12-6)");
  assert.equal(a.claude.maxSearches, 0);
  assert.equal(a.claude.maxNativeFetches, 0);
  assert.equal(a.cost.perRunUsd, 0.4, "the protected validation allowance (owner decision 2026-12-10)");
  const b = continuationLimits(base, { elapsedMs: 67_895, claudeCalls: 11 });
  assert.equal(b.claude.maxCalls, 1, "the end-to-end allowance is the smaller limit");
  const c = continuationLimits(base, { elapsedMs: 70_000, claudeCalls: 12 });
  assert.equal(c.claude.maxCalls, 0);
  const d = continuationLimits(base, { elapsedMs: 200_000, claudeCalls: 0 });
  assert.ok(d.deadlineHardMs <= 1, "past the cutoff nothing may start");
  assert.equal(base.claude.maxCalls, 12, "the base limits are not mutated");
});

test("the task spending baseline is captured once and reused across reruns and restarts; invalid files fail closed", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "baseline-"));
  const file = path.join(dir, "task.json");
  const first = loadOrCreateBaseline(file, 0.1935, 0.4, new Date("2026-12-06T15:00:00Z"));
  assert.equal(first.baselineUsd, 0.1935);
  assert.ok(Math.abs(first.ceilingUsd - 0.5935) < 1e-9);
  assert.match(first.createdAtIst, /IST$/);
  const again = loadOrCreateBaseline(file, 0.25, 0.4); // spending moved on; the ceiling must not
  assert.deepEqual(again, first);
  fs.writeFileSync(file, "{not json");
  assert.throws(() => loadOrCreateBaseline(file, 0.3, 0.4), /task_baseline_invalid/);
  fs.writeFileSync(file, JSON.stringify({ baselineUsd: 1, ceilingUsd: 0.5, createdAtIst: "x IST" }));
  assert.throws(() => loadOrCreateBaseline(file, 0.3, 0.4), /task_baseline_invalid/);
});

test("a per-call timeout overrides the default but is still clipped by the run deadline", async () => {
  const seen: number[] = [];
  const l = defaultLimits();
  l.deadlineHardMs = 20_000;
  const gov = new RunGovernor(l);
  const guard = new BudgetGuard(0.5, { maxRequests: 12, maxSearchUses: 0, maxFetchUses: 0, maxSonnet: 0, maxPerRequestSearch: 0, maxPerRequestFetch: 0, maxTokensPerRequest: 5000, maxPromptTokens: 60000 });
  const send = async (_p: PaidParams, ctl: CallControl): Promise<PaidMessage> => { seen.push(ctl.timeoutMs ?? -1); return { content: [{ type: "text", text: "x" }], usage: { input_tokens: 10, output_tokens: 1 } }; };
  const llm = new GovernedLlm(new PaidClient("test-key", guard, undefined, { countTokens: async () => 100, send }), gov);
  await llm.call({ purpose: "a", system: "s", user: "u", maxTokens: 100, timeoutMs: 5_000 });
  await llm.call({ purpose: "b", system: "s", user: "u", maxTokens: 100, timeoutMs: 90_000 });
  assert.equal(seen[0], 5_000);
  assert.ok(seen[1]! <= 20_000, "clipped to the remaining hard deadline");
  gov.dispose();
});

test("ledger-stage events are typed and sanitized like research events", () => {
  const sink = new EventSink({ secrets: ["sk-secret-value"] });
  const e = sink.emit("ledger_started", "Evidence ledger started sk-secret-value", { claims: 3 });
  assert.ok(!e.message.includes("sk-secret-value"));
  for (const k of ["normalization_finished", "claim_rejected", "semantic_check_finished", "ledger_finished", "guide_built"] as const) assert.equal(sink.emit(k, k).kind, k);
});
