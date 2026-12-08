import { test } from "node:test";
import assert from "node:assert/strict";
import { BudgetGuard } from "../src/lib/claude/budgetGuard.ts";
import { findCredentialHeaders, DISCOVERY_RULES } from "../src/lib/net/policy.ts";
import { transportFetch } from "../src/lib/net/transport.ts";

const limits = { maxRequests: 12, maxSearchUses: 8, maxFetchUses: 1, maxSonnet: 0, maxPerRequestSearch: 3, maxPerRequestFetch: 1, maxTokensPerRequest: 6000, maxPromptTokens: 60000 };
const req = { model: "claude-haiku-5-5", promptTokens: 1000, maxTokens: 1000, searchUses: 0, fetchUses: 0, maxContentTokens: 0 };

test("a hold keeps calls and money away from research and releases them for validation", () => {
  const guard = new BudgetGuard(0.5, limits);
  guard.setHold({ usd: 0.1, requests: 3 });
  let granted = 0;
  while (guard.reserve(req).ok) granted++;
  assert.equal(granted, 9, "research may use at most 12 - 3 calls");
  assert.equal((guard.reserve(req) as { reason: string }).reason, "request_count_cap");
  guard.setHold({ usd: 0, requests: 0 });
  assert.ok(guard.reserve(req).ok && guard.reserve(req).ok && guard.reserve(req).ok, "the reserved three are available to the ledger stage");
  assert.equal(guard.reserve(req).ok, false);
});

test("the money hold refuses research spending that would eat the validation allowance", () => {
  const guard = new BudgetGuard(0.5, limits);
  guard.injectSpend(0.399);
  guard.setHold({ usd: 0.1, requests: 3 });
  const r = guard.reserve({ ...req, maxTokens: 5000 });
  assert.equal(r.ok, false);
  assert.equal((r as { reason: string }).reason, "would_exceed_cap");
  guard.setHold({ usd: 0, requests: 0 });
  assert.equal(guard.reserve({ ...req, maxTokens: 5000 }).ok, true);
});

test("the Supabase apikey header is a credential: the uncredentialed discovery lane refuses it", async () => {
  assert.deepEqual(findCredentialHeaders({ apikey: "x" }), ["apikey"]);
  await assert.rejects(transportFetch("https://example.com/", { method: "GET", headers: { apikey: "sb_secret_not_real" }, timeoutMs: 1000, maxBytes: 1000 }, DISCOVERY_RULES), /credential_header_not_allowed/);
});

test("a task-wide cap refuses calls once earlier runs have used it, whatever the per-run cap allows", async () => {
  const fs = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
  const { CostLedger } = await import("../src/lib/claude/ledger.ts");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cap-")), "ledger.jsonl");
  const call = { model: "claude-haiku-5-5", promptTokens: 1000, maxTokens: 1000, searchUses: 1, fetchUses: 0, maxContentTokens: 0 };
  assert.ok(new BudgetGuard(0.5, {}, { ledger: new CostLedger(file), taskCapUsd: 0.02, runId: "a" }).reserve(call).ok);
  const second = new BudgetGuard(0.5, {}, { ledger: new CostLedger(file), taskCapUsd: 0.02, runId: "b" }).reserve(call);
  assert.deepEqual(second, { ok: false, reason: "would_exceed_task_cap" });
});
