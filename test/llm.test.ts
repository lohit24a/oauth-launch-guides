import { test } from "node:test";
import assert from "node:assert/strict";
import { BudgetGuard } from "../src/lib/claude/budgetGuard.ts";
import { PaidClient, type PaidMessage, type PaidParams, type CallControl } from "../src/lib/claude/client.ts";
import { GovernedLlm } from "../src/lib/claude/port.ts";
import { RunGovernor } from "../src/lib/net/governor.ts";
import { defaultLimits } from "../src/lib/research/limits.ts";

function msg(over: Partial<PaidMessage> = {}): PaidMessage {
  return { content: [{ type: "text", text: "hello" }], usage: { input_tokens: 2000, output_tokens: 100 }, stop_reason: "end_turn", ...over };
}
function build(send: (p: PaidParams, ctl: CallControl) => Promise<PaidMessage>, opts: { hardMs?: number; guardLimits?: ConstructorParameters<typeof BudgetGuard>[1]; signal?: AbortSignal } = {}) {
  const l = defaultLimits();
  // the legacy Anthropic port (Phase 1 and rollback code) under its own Haiku limits; production is covered by responses.test.ts
  l.claude.model = "claude-haiku-5-5";
  l.claude.maxTokens = 6000;
  l.deadlineHardMs = opts.hardMs ?? 5000;
  const gov = new RunGovernor(l, { signal: opts.signal });
  const guard = new BudgetGuard(0.5, opts.guardLimits ?? { maxRequests: 12, maxSearchUses: 8, maxFetchUses: 1, maxSonnet: 0, maxPerRequestSearch: 3, maxPerRequestFetch: 1, maxTokensPerRequest: 6000, maxPromptTokens: 60000 });
  const paid = new PaidClient("test-key", guard, undefined, { countTokens: async () => 2000, send });
  return { llm: new GovernedLlm(paid, gov), gov, guard };
}

test("a reply exposes text, search-result URLs, citations, usage and the reconciled cost", async () => {
  const { llm, gov } = build(async () => msg({
    content: [
      { type: "server_tool_use", name: "web_search", input: { query: "q" } },
      { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://docs.example.com/a", title: "A" }, { type: "web_search_result", url: "https://github.com/x/y", title: "B" }] },
      { type: "text", text: "answer", citations: [{ type: "web_search_result_location", url: "https://docs.example.com/a", cited_text: "..." }] },
    ],
    usage: { input_tokens: 3000, output_tokens: 200, server_tool_use: { web_search_requests: 1 } },
  }));
  const r = await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 1000, webSearch: { maxUses: 2, allowedDomains: ["example.com"] } });
  assert.equal(r.ok, true);
  assert.equal(r.text, "answer");
  assert.deepEqual(r.searchResultUrls, ["https://docs.example.com/a", "https://github.com/x/y"]);
  assert.deepEqual(r.citedUrls, ["https://docs.example.com/a"]);
  assert.equal(r.usage.searches, 1);
  assert.ok(Math.abs(r.usd - (3000 * 0.1e-6 + 200 * 0.5e-6 + 0.01)) < 1e-9);
  assert.equal(gov.claude.calls, 1);
  assert.equal(gov.claude.searches, 1);
  gov.dispose();
});

test("tool configuration: search is domain-restricted, only the haiku model is used, no client tools exist", async () => {
  let seen: PaidParams | null = null;
  const { llm, gov } = build(async (p) => { seen = p; return msg(); });
  await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 9999, webSearch: { maxUses: 3, allowedDomains: ["a.test"] } });
  assert.ok(seen);
  const p = seen as PaidParams;
  assert.equal(p.model, "claude-haiku-5-5");
  assert.ok(p.max_tokens <= 6000, "max_tokens is clipped to the run limit");
  const tools = p.tools as Array<Record<string, unknown>>;
  assert.equal(tools.length, 1);
  assert.equal(tools[0]!["name"], "web_search");
  assert.deepEqual(tools[0]!["allowed_domains"], ["a.test"]);
  assert.equal(tools[0]!["max_uses"], 3);
  gov.dispose();
});

test("requireSearch forces the search tool so identity can never rest on the model's memory", async () => {
  let seen: (PaidParams & { tool_choice?: unknown }) | null = null;
  const { llm, gov } = build(async (p) => { seen = p as PaidParams & { tool_choice?: unknown }; return msg(); });
  await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 500, webSearch: { maxUses: 2 }, requireSearch: true });
  assert.deepEqual((seen as unknown as { tool_choice: unknown }).tool_choice, { type: "tool", name: "web_search" });
  await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 500, webSearch: { maxUses: 2 } });
  assert.equal((seen as unknown as { tool_choice?: unknown }).tool_choice, undefined);
  gov.dispose();
});

test("structured output and server tools in one request are refused client-side (documented API conflict)", async () => {
  let sent = 0;
  const { llm, gov } = build(async () => { sent++; return msg(); });
  const r = await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 500, webSearch: { maxUses: 1 }, jsonSchema: { type: "object" } });
  assert.equal(r.ok, false);
  assert.equal(r.refused, "incompatible_tools_and_schema");
  assert.equal(sent, 0);
  gov.dispose();
});

test("per-run call and search caps are enforced and counted as refusals", async () => {
  let sent = 0;
  const { llm, gov } = build(async () => { sent++; return msg(); }, { guardLimits: { maxRequests: 1, maxSearchUses: 8, maxFetchUses: 1, maxSonnet: 0, maxPerRequestSearch: 3, maxPerRequestFetch: 1, maxTokensPerRequest: 6000, maxPromptTokens: 60000 } });
  assert.equal((await llm.call({ purpose: "a", system: "s", user: "u", maxTokens: 500 })).ok, true);
  const second = await llm.call({ purpose: "b", system: "s", user: "u", maxTokens: 500 });
  assert.equal(second.ok, false);
  assert.equal(second.refused, "request_count_cap");
  assert.equal(sent, 1);
  assert.equal(gov.claude.refused, 1);
  gov.dispose();
});

test("cancellation during a paid call returns a controlled failure and keeps the reservation as unknown billing", { timeout: 6000 }, async () => {
  const ac = new AbortController();
  const { llm, gov, guard } = build((_p, ctl) => new Promise((_resolve, reject) => { ctl.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))); }), { signal: ac.signal });
  setTimeout(() => ac.abort(), 60);
  const r = await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 500 });
  assert.equal(r.ok, false);
  assert.equal(r.billed, "unknown");
  assert.ok(guard.snapshot().unknown > 0);
  assert.equal(gov.abortReason(), "cancelled");
  gov.dispose();
});

test("the run deadline bounds a hanging paid call", { timeout: 6000 }, async () => {
  const { llm, gov } = build((_p, ctl) => new Promise((_resolve, reject) => { ctl.signal?.addEventListener("abort", () => reject(new Error("aborted"))); }), { hardMs: 200 });
  const t0 = performance.now();
  const r = await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 500 });
  assert.equal(r.ok, false);
  assert.ok(performance.now() - t0 < 2000);
  gov.dispose();
});

test("a 429 is retried once when time allows; both attempts are counted", async () => {
  let n = 0;
  const { llm, gov } = build(async () => { n++; if (n === 1) throw Object.assign(new Error("rate limited"), { status: 429 }); return msg(); });
  const r = await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 500 });
  assert.equal(r.ok, true);
  assert.equal(n, 2);
  assert.equal(gov.claude.calls, 2);
  gov.dispose();
});

test("an extraction call can request low effort, so thinking does not consume the reply allowance", async () => {
  const seen: PaidParams[] = [];
  const { llm, gov } = build(async (p) => { seen.push(p); return msg(); });
  await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 500, jsonSchema: { type: "object" }, effort: "low" });
  await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 500 });
  assert.deepEqual(seen[0]!.output_config, { format: { type: "json_schema", schema: { type: "object" } }, effort: "low" });
  assert.equal(seen[1]!.output_config, undefined, "other calls are unchanged");
  gov.dispose();
});
