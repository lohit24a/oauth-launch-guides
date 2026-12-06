import { test } from "node:test";
import assert from "node:assert/strict";
import { BudgetGuard, reservationUsd } from "../src/claude/budgetGuard.ts";

const base = { model: "claude-haiku-5-5", promptTokens: 10_000, maxTokens: 4_096, searchUses: 0, fetchUses: 0, maxContentTokens: 25_000 };

test("reservation formula: 1.3x input incl. fetch/search allowances + full max_tokens + $0.01 per search", () => {
  // Haiku 5.5, 10K prompt, no tools: 1.3*0.10/1e6*10_000 + 0.50/1e6*4096
  const r = reservationUsd(base);
  assert.ok(Math.abs(r - (1.3 * 0.1e-6 * 10_000 + 0.5e-6 * 4096)) < 1e-9);
  // with 4 searches and 4 fetches (25K each): +1.3*in*(100K + 80K) + 4*0.01
  const t = reservationUsd({ ...base, searchUses: 4, fetchUses: 4 });
  const input = 10_000 + 4 * 25_000 + 4 * 20_000; // 190K -> over the 100K cheap-tier boundary for Haiku
  const expected = 1.3 * 0.5e-6 * input + 2.5e-6 * 4096 + 0.04;
  assert.ok(Math.abs(t - expected) < 1e-9, `${t} vs ${expected}`);
});

test("sonnet reservation uses sonnet prices", () => {
  const r = reservationUsd({ ...base, model: "claude-sonnet-5-5" });
  assert.ok(Math.abs(r - (1.3 * 2e-6 * 10_000 + 10e-6 * 4096)) < 1e-9);
});

test("disallowed models are refused (no Opus/Fable)", () => {
  const g = new BudgetGuard(4);
  const r = g.reserve({ ...base, model: "claude-opus-5-5" });
  assert.equal(r.ok, false);
  assert.equal(g.reserve({ ...base, model: "claude-fable-5-2" }).ok, false);
});

test("calls are refused when spent + outstanding + reservation would exceed the cap", () => {
  const g = new BudgetGuard(0.05);
  const a = g.reserve({ ...base, model: "claude-sonnet-5-5" }); // ~ $0.0668
  assert.equal(a.ok, false);
});

test("reconcile replaces the reservation with actual usage cost", () => {
  const g = new BudgetGuard(4);
  const r = g.reserve({ ...base, searchUses: 1 });
  assert.ok(r.ok);
  const before = g.snapshot();
  assert.ok(before.outstanding > 0);
  const actual = g.reconcile(r.ok ? r.id : "", { inputTokens: 5000, outputTokens: 500, cacheTokens: 0, searches: 1 });
  assert.ok(Math.abs(actual - (5000 * 0.1e-6 + 500 * 0.5e-6 + 0.01)) < 1e-9);
  const after = g.snapshot();
  assert.equal(after.outstanding, 0);
  assert.ok(Math.abs(after.spent - actual) < 1e-12);
});

test("reconcile releases unused search/fetch allowance but unknown billing keeps it reserved", () => {
  const g = new BudgetGuard(4);
  const r = g.reserve({ ...base, searchUses: 4, fetchUses: 4 });
  assert.ok(r.ok);
  assert.equal(g.snapshot().searches, 4);
  g.reconcile(r.ok ? r.id : "", { inputTokens: 1000, outputTokens: 100, cacheTokens: 0, searches: 1, fetches: 0 });
  assert.equal(g.snapshot().searches, 1);
  assert.equal(g.snapshot().fetches, 0);
  const u = g.reserve({ ...base, searchUses: 4, fetchUses: 4 });
  assert.ok(u.ok);
  g.markUnknown(u.ok ? u.id : "");
  assert.equal(g.snapshot().searches, 5); // 1 actual + 4 still reserved
});

test("restore() reloads a saved snapshot", () => {
  const g = new BudgetGuard(4);
  g.restore({ spent: 0.5, unknown: 0.1, requests: 3, searches: 7, fetches: 2, sonnet: 1 });
  const s = g.snapshot();
  assert.equal(s.spent, 0.5); assert.equal(s.unknown, 0.1); assert.equal(s.requests, 3); assert.equal(s.searches, 7); assert.equal(s.fetches, 2); assert.equal(s.sonnet, 1);
});

test("unknown billing keeps the full reservation charged", () => {
  const g = new BudgetGuard(4);
  const r = g.reserve({ ...base, model: "claude-sonnet-5-5" });
  assert.ok(r.ok);
  g.markUnknown(r.ok ? r.id : "");
  const s = g.snapshot();
  assert.equal(s.outstanding, 0);
  assert.ok(s.unknown > 0);
  assert.ok(Math.abs(s.total - s.unknown) < 1e-12);
});

test("tightening: >=50% blocks sonnet and search calls unless it is the planned comparison", () => {
  const g = new BudgetGuard(1);
  const big = g.reserve({ ...base, model: "claude-sonnet-5-5", maxTokens: 4096, promptTokens: 40_000 }); // ~ $0.14
  assert.ok(big.ok);
  // push usage to 55% through reconciled spend
  g.reconcile(big.ok ? big.id : "", { inputTokens: 0, outputTokens: 0, cacheTokens: 0, searches: 0 });
  g.injectSpend(0.55);
  assert.equal(g.reserve({ ...base, model: "claude-sonnet-5-5" }).ok, false);
  assert.equal(g.reserve({ ...base, searchUses: 1 }).ok, false);
  assert.equal(g.reserve({ ...base, model: "claude-sonnet-5-5" }, { plannedComparison: true }).ok, true);
  assert.equal(g.reserve({ ...base }).ok, true); // plain haiku still fine
});

test("tightening: >=75% only allows reservations <= $0.10; >=100% stops everything", () => {
  const g = new BudgetGuard(1);
  g.injectSpend(0.8);
  assert.equal(g.reserve({ ...base, model: "claude-haiku-5-5", promptTokens: 10_000 }).ok, true);
  assert.equal(g.reserve({ ...base, model: "claude-haiku-5-5", promptTokens: 90_000, maxTokens: 6000, searchUses: 0 }).ok, true);
  const g2 = new BudgetGuard(1);
  g2.injectSpend(0.8);
  assert.equal(g2.reserve({ ...base, model: "claude-haiku-5-5", searchUses: 4, fetchUses: 4 }).ok, false); // >$0.10
  const g3 = new BudgetGuard(1);
  g3.injectSpend(1.0);
  assert.equal(g3.reserve(base).ok, false);
});

test("hard request caps: max_tokens, tool uses and estimated input are enforced", () => {
  const g = new BudgetGuard(4);
  assert.equal(g.reserve({ ...base, maxTokens: 9000 }).ok, false);
  assert.equal(g.reserve({ ...base, searchUses: 5 }).ok, false);
  assert.equal(g.reserve({ ...base, fetchUses: 5 }).ok, false);
  assert.equal(g.reserve({ ...base, promptTokens: 150_000 }).ok, false);
});

test("totals of search uses and paid requests are capped", () => {
  const g = new BudgetGuard(4, { maxRequests: 2, maxSearchUses: 3, maxFetchUses: 3, maxSonnet: 1 });
  assert.ok(g.reserve({ ...base, searchUses: 2 }).ok);
  assert.equal(g.reserve({ ...base, searchUses: 2 }).ok, false); // would be 4 > 3
  assert.ok(g.reserve({ ...base }).ok);
  assert.equal(g.reserve({ ...base }).ok, false); // request cap 2
});
