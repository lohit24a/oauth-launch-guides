import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CostLedger } from "../src/lib/claude/ledger.ts";
import { BudgetGuard, type ReservationRequest } from "../src/lib/claude/budgetGuard.ts";
import { PaidClient, makeClient, serviceFetch } from "../src/lib/claude/client.ts";
import { NetworkPolicyError } from "../src/lib/net/transport.ts";

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ledger-")), "cost.jsonl");
const req: ReservationRequest = { model: "claude-haiku-5-5", promptTokens: 10_000, maxTokens: 4000, searchUses: 2, fetchUses: 0, maxContentTokens: 0 };
const lines = (p: string) => fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);

test("a reservation is durable on disk BEFORE reserve() returns (write-ahead)", () => {
  const p = tmp();
  const g = new BudgetGuard(0.5, {}, { ledger: new CostLedger(p), runId: "run-1", taskCapUsd: 2.5 });
  const r = g.reserve(req);
  assert.ok(r.ok);
  const l = lines(p);
  assert.equal(l.length, 1);
  assert.equal(l[0]!["t"], "reserve");
  assert.equal(l[0]!["runId"], "run-1");
  assert.ok(Number(l[0]!["reservationUsd"]) > 0);
});

test("reconcile and unknown outcomes are appended and survive a restart", () => {
  const p = tmp();
  const g = new BudgetGuard(0.5, {}, { ledger: new CostLedger(p), runId: "a", taskCapUsd: 2.5 });
  const a = g.reserve(req); assert.ok(a.ok);
  const actual = g.reconcile(a.ok ? a.id : "", { inputTokens: 8000, outputTokens: 500, cacheTokens: 0, searches: 2, fetches: 0 });
  const b = g.reserve(req); assert.ok(b.ok);
  g.markUnknown(b.ok ? b.id : "");
  const restarted = new CostLedger(p).totals();
  assert.ok(Math.abs(restarted.spentUsd - actual) < 1e-9);
  assert.ok(restarted.unknownUsd > 0);
});

test("a dangling reservation (crash before reconcile) becomes unknown billing and stays charged", () => {
  const p = tmp();
  const g = new BudgetGuard(0.5, {}, { ledger: new CostLedger(p), runId: "crash", taskCapUsd: 2.5 });
  const r = g.reserve(req); assert.ok(r.ok);
  // process "dies" here: no reconcile, no unknown
  const reopened = new CostLedger(p);
  const t = reopened.totals();
  assert.equal(t.outstandingUsd, 0);
  assert.ok(t.unknownUsd > 0);
  assert.ok(lines(p).some((x) => x["t"] === "unknown" && x["reason"] === "recovered_after_restart"));
  // and a second restart does not double count
  assert.ok(Math.abs(new CostLedger(p).totals().unknownUsd - t.unknownUsd) < 1e-12);
});

test("task-wide cap is enforced across runs and restarts", () => {
  const p = tmp();
  const l1 = new CostLedger(p);
  const g1 = new BudgetGuard(0.5, {}, { ledger: l1, runId: "r1", taskCapUsd: 0.06 });
  const a = g1.reserve({ ...req, searchUses: 0 }); assert.ok(a.ok);
  g1.markUnknown(a.ok ? a.id : "");
  const g2 = new BudgetGuard(0.5, {}, { ledger: new CostLedger(p), runId: "r2", taskCapUsd: 0.06 });
  let refused = 0;
  for (let i = 0; i < 40; i++) { const r = g2.reserve({ ...req, searchUses: 0 }); if (!r.ok) { refused++; assert.equal(r.reason, "would_exceed_task_cap"); break; } }
  assert.equal(refused, 1);
});

test("fails closed: if the ledger cannot be written the paid call is refused", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-"));
  const blocker = path.join(dir, "file");
  fs.writeFileSync(blocker, "x");
  const ledger = new CostLedger(path.join(blocker, "cost.jsonl")); // parent is a file: appends must fail
  const g = new BudgetGuard(0.5, {}, { ledger, runId: "x", taskCapUsd: 2.5 });
  const r = g.reserve(req);
  assert.equal(r.ok, false);
  assert.equal(r.ok ? "" : r.reason, "ledger_write_failed");
  assert.equal(g.snapshot().outstanding, 0);
});

test("PaidClient writes the reservation before dispatch and keeps unknown billing on timeout", async () => {
  const p = tmp();
  const guard = new BudgetGuard(0.5, {}, { ledger: new CostLedger(p), runId: "pc", taskCapUsd: 2.5 });
  let sawReserveBeforeSend = false;
  const pc = new PaidClient("test-key", guard, undefined, {
    countTokens: async () => 1000,
    send: async () => { sawReserveBeforeSend = lines(p).some((x) => x["t"] === "reserve"); throw Object.assign(new Error("timed out"), { status: undefined }); },
  });
  const r = await pc.call({ model: "claude-haiku-5-5", max_tokens: 500, messages: [{ role: "user", content: "hi" }] }, { searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
  assert.equal(sawReserveBeforeSend, true);
  assert.equal(r.ok, false);
  assert.equal(r.error?.billed, "unknown");
  assert.ok(lines(p).some((x) => x["t"] === "unknown"));
  assert.ok(guard.snapshot().unknown > 0);
});

test("PaidClient reconciles actual usage on success and treats deterministic 4xx as not billed", async () => {
  const p = tmp();
  const guard = new BudgetGuard(0.5, {}, { ledger: new CostLedger(p), runId: "pc2", taskCapUsd: 2.5 });
  const ok = new PaidClient("k", guard, undefined, { countTokens: async () => 1000, send: async () => ({ content: [], usage: { input_tokens: 1000, output_tokens: 100 }, stop_reason: "end_turn" }) });
  const a = await ok.call({ model: "claude-haiku-5-5", max_tokens: 500, messages: [{ role: "user", content: "x" }] }, { searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
  assert.equal(a.ok, true);
  assert.ok(Math.abs((a.actualUsd ?? 0) - (1000 * 0.1e-6 + 100 * 0.5e-6)) < 1e-9);
  const bad = new PaidClient("k", guard, undefined, { countTokens: async () => 1000, send: async () => { throw Object.assign(new Error("bad request"), { status: 400 }); } });
  const b = await bad.call({ model: "claude-haiku-5-5", max_tokens: 500, messages: [{ role: "user", content: "x" }] }, { searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
  assert.equal(b.error?.billed, "no");
  assert.equal(new CostLedger(p).totals().unknownUsd, 0);
});

test("the SDK is built with hidden retries disabled and a transport that honors cancellation", async () => {
  const c = makeClient("test-key") as unknown as { maxRetries: number };
  assert.equal(c.maxRetries, 0);
  const ac = new AbortController(); ac.abort();
  await assert.rejects(serviceFetch("https://api.anthropic.com/v1/models", { signal: ac.signal }), (e: unknown) => e instanceof NetworkPolicyError && e.reason === "cancelled");
  // not on the allowlist: refused without any I/O
  await assert.rejects(serviceFetch("https://api.anthropic.com/v1/files", { method: "POST", body: "{}" }), (e: unknown) => e instanceof NetworkPolicyError && e.reason === "route_not_allowed");
});
