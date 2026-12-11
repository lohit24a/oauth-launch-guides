// The production model port (OpenAI Responses API) driven by mocked replies through its `hooks.send` seam: no network,
// no real model. Covers request accounting (billable searches vs page openings vs the native-fetch lead), reply
// diagnostics, the fixed model and reasoning effort, and a full research run that reaches field assessment.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BudgetGuard } from "../src/lib/claude/budgetGuard.ts";
import { MODEL } from "../src/lib/claude/model.ts";
import { ResponsesLlm, type ResponsesHooks } from "../src/lib/claude/responses.ts";
import type { LlmCall, LlmPort, LlmReply } from "../src/lib/claude/port.ts";
import { RunGovernor } from "../src/lib/net/governor.ts";
import { defaultLimits } from "../src/lib/research/limits.ts";
import { runResearch } from "../src/lib/research/run.ts";
import { startSite } from "./helpers/site.ts";
import { buildProvider, scriptedModel } from "./helpers/provider.ts";
import { FakeLlm } from "./helpers/llm.ts";

const guardFor = () => new BudgetGuard(1.5, { maxRequests: 12, maxSearchUses: 8, maxFetchUses: 1, maxSonnet: 0, maxPerRequestSearch: 3, maxPerRequestFetch: 1, maxTokensPerRequest: 12_000, maxPromptTokens: 60_000 });
function build(send: NonNullable<ResponsesHooks["send"]>) {
  const l = defaultLimits();
  l.deadlineHardMs = 5000;
  const gov = new RunGovernor(l);
  const guard = guardFor();
  return { llm: new ResponsesLlm("test-key", guard, gov, { send }), gov, guard };
}
const searchItem = (urls: string[]) => ({ type: "web_search_call", status: "completed", action: { type: "search", query: "q", sources: urls.map((url) => ({ type: "url", url })) } });
const openItem = (url: string) => ({ type: "web_search_call", status: "completed", action: { type: "open_page", url } });
const message = (text: string, cited: string[] = []) => ({ type: "message", role: "assistant", content: [{ type: "output_text", text, annotations: cited.map((url) => ({ type: "url_citation", url, title: "t", start_index: 0, end_index: 1 })) }] });
const usage = (input: number, output: number, reasoning = 0) => ({ input_tokens: input, output_tokens: output, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: reasoning } });

test("page openings inside an ordinary search are not native fetches; billable searches still count and are priced", async () => {
  const { llm, gov } = build(async () => ({
    status: "completed", model: "gpt-6.2-sol-2026-11-30",
    output: [searchItem(["https://docs.a.test/x"]), openItem("https://docs.a.test/x"), openItem("https://docs.a.test/y"), { type: "web_search_call", status: "completed", action: { type: "find_in_page", url: "https://docs.a.test/y" } }, message("found", ["https://docs.a.test/x"])],
    usage: usage(3000, 200), tool_usage: { web_search: { num_requests: 1 } },
  }));
  const r = await llm.call({ purpose: "official_discovery", system: "s", user: "u", maxTokens: 600, webSearch: { maxUses: 3, allowedDomains: ["a.test"] } });
  assert.equal(r.ok, true);
  assert.equal(r.usage.fetches, 0, "an open_page/find_in_page action is not a native fetch");
  assert.equal(r.usage.searches, 1);
  assert.equal(gov.claude.nativeFetches, 0);
  assert.ok(Math.abs(r.usd - (3000 * 2e-6 + 200 * 10e-6 + 0.01)) < 1e-9, "the billable search is priced");
  assert.deepEqual(r.fetchedPages?.map((p) => p.url), ["https://docs.a.test/x", "https://docs.a.test/y"], "openings stay available as discovery metadata");
  gov.dispose();
});

test("the native-fetch lead counts as one native fetch, and a search it performs still counts as a search", async () => {
  const { llm, gov } = build(async () => ({ status: "completed", output: [searchItem([]), openItem("https://docs.a.test/p"), message("lead")], usage: usage(900, 40), tool_usage: { web_search: { num_requests: 1 } } }));
  const r = await llm.call({ purpose: "native_fetch_lead", system: "s", user: "u", maxTokens: 400, nativeFetch: { maxUses: 1, allowedDomains: ["docs.a.test"] } });
  assert.equal(r.usage.fetches, 1);
  assert.equal(r.usage.searches, 1);
  assert.equal(gov.claude.nativeFetches, 1);
  assert.equal(gov.claude.searches, 1);
  gov.dispose();
});

test("failed and refused replies report the same accounting and never carry refusal text", async () => {
  const refused = build(async () => ({ status: "completed", model: "gpt-6.2-sol", output: [searchItem([]), openItem("https://a.test/1"), openItem("https://a.test/2"), { type: "message", role: "assistant", content: [{ type: "refusal", refusal: "I will not do SECRET-REFUSAL-TEXT" }] }], usage: usage(100, 10) }));
  const r = await refused.llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 100, webSearch: { maxUses: 1 } });
  assert.equal(r.ok, false);
  assert.equal(r.usage.fetches, 0);
  assert.equal(r.refusedByModel, true);
  assert.ok(!JSON.stringify(r).includes("SECRET-REFUSAL-TEXT"), "refusal text is model output and is never kept");
  refused.gov.dispose();
  const failed = build(async () => ({ status: "failed", error: { message: "server_error" }, output: [openItem("https://a.test/1"), openItem("https://a.test/2")], usage: usage(100, 0) }));
  const f = await failed.llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 100, webSearch: { maxUses: 1 } });
  assert.equal(f.ok, false);
  assert.equal(f.usage.fetches, 0);
  assert.equal(f.status, "failed");
  failed.gov.dispose();
});

test("reply diagnostics: status, incomplete reason, the model OpenAI served and reasoning tokens; an incomplete reply keeps its text", async () => {
  const done = build(async () => ({ status: "completed", model: "gpt-6.2-sol-2026-11-30", output: [message('{"a":1}')], usage: usage(500, 300, 250) }));
  const c = await done.llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 1000, jsonSchema: { type: "object" } });
  assert.equal(c.status, "completed");
  assert.equal(c.servedModel, "gpt-6.2-sol-2026-11-30");
  assert.equal(c.reasoningTokens, 250);
  assert.equal(c.incompleteReason, undefined);
  done.gov.dispose();
  const cut = build(async () => ({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, model: "gpt-6.2-sol", output: [message('{"fields":[{"x":1},{"y"')], usage: usage(500, 5000, 4800) }));
  const i = await cut.llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 1000, jsonSchema: { type: "object" } });
  assert.equal(i.ok, true, "recoverable: callers salvage complete items");
  assert.equal(i.text, '{"fields":[{"x":1},{"y"');
  assert.equal(i.status, "incomplete");
  assert.equal(i.incompleteReason, "max_output_tokens");
  assert.equal(i.error, undefined, "incomplete metadata is never a fatal error");
  assert.ok(i.usd > 0, "recorded usage is settled");
  cut.gov.dispose();
});

test("every request uses gpt-6.2-sol with medium reasoning, whatever effort a caller asks for; a 429 retry reserves again", async () => {
  const bodies: Record<string, any>[] = [];
  let n = 0;
  const { llm, gov, guard } = build(async (body) => {
    bodies.push(body);
    if (++n === 1) throw Object.assign(new Error("rate limited"), { status: 429 });
    return { status: "completed", output: [message("ok")], usage: usage(10, 10) };
  });
  const r = await llm.call({ purpose: "t", system: "s", user: "u", maxTokens: 6000, effort: "low" });
  assert.equal(r.ok, true);
  assert.equal(bodies.length, 2);
  for (const b of bodies) { assert.equal(b["model"], MODEL); assert.deepEqual(b["reasoning"], { effort: "medium" }); assert.equal(b["store"], false); }
  assert.equal(gov.claude.calls, 2, "both attempts are counted");
  assert.equal(guard.snapshot().requests, 2, "both attempts reserved against the run guard");
  gov.dispose();
});

/** Responses-shaped replies from the scripted provider model: every search also opens three pages, as GPT-6.2 Sol does. */
function responsesPort(script: (c: LlmCall) => Promise<LlmReply>, gov: RunGovernor, guard: BudgetGuard): LlmPort {
  const pending = new Map<string, LlmCall>();
  const inner = new ResponsesLlm("test-key", guard, gov, {
    send: async (body) => {
      const c = pending.get((body["input"] as { content: string }[])[1]!.content)!;
      const r = await script(c);
      const searching = Boolean(c.webSearch || c.nativeFetch);
      return {
        status: "completed", model: "gpt-6.2-sol",
        output: [...(searching ? [searchItem(r.searchResultUrls), openItem("https://lichessish.test/a"), openItem("https://lichessish.test/b"), openItem("https://lichessish.test/c")] : []), message(r.text, r.citedUrls)],
        usage: usage(r.usage.inputTokens, r.usage.outputTokens), ...(searching ? { tool_usage: { web_search: { num_requests: Math.max(1, r.usage.searches) } } } : {}),
      };
    },
  });
  return { call: (c) => { pending.set(c.user, c); return inner.call(c); } };
}

test("a run whose searches open several pages still reaches field assessment (P0-1 regression)", async () => {
  const site = await startSite();
  try {
    buildProvider(site);
    const guard = guardFor();
    const calls: string[] = [];
    const script = scriptedModel(site);
    const packet = await runResearch("Lichessish", {
      llm: (gov) => { const p = responsesPort((c) => { calls.push(c.purpose); return script(c); }, gov, guard); return p; },
      http: { rules: site.rules, deps: site.deps },
    });
    assert.ok(calls.includes("field_assessment"), `assessment was sent (calls: ${calls.join(", ")})`);
    assert.ok(!packet.fields.some((f) => f.gap?.reason === "assessment_unavailable:llm_native_fetches"));
    assert.equal(packet.fields.find((f) => f.field === "authentication")?.status, "supported");
  } finally { await site.close(); }
});

test("the research packet records each call's reply diagnostics in its model metrics, with no reply text", async () => {
  const site = await startSite();
  try {
    buildProvider(site);
    const guard = guardFor();
    const script = scriptedModel(site);
    const packet = await runResearch("Lichessish", { llm: (gov) => responsesPort(script, gov, guard), http: { rules: site.rules, deps: site.deps } });
    const replies = packet.metrics.claude.replies ?? [];
    assert.ok(replies.length >= 3 && replies.length <= 24);
    assert.ok(replies.every((r) => r.status === "completed" && r.servedModel === "gpt-6.2-sol" && typeof r.purpose === "string"));
    assert.ok(replies.some((r) => r.purpose === "field_assessment"));
    assert.ok(!packet.events.some((e) => /model_reply/.test(e.kind)), "no new activity event kind");
  } finally { await site.close(); }
});

test("a full run stores each rejected citation with its real reason and round, and no new activity kind (F3A)", async () => {
  const site = await startSite();
  try {
    buildProvider(site);
    const script = scriptedModel(site);
    const llm = new FakeLlm(async (c) => {
      const r = await script(c);
      if (c.purpose !== "field_assessment") return r;
      const out = JSON.parse(r.text) as { fields: Array<{ field: string; findings: Array<{ evidence: { passages?: string[] } }> }> };
      for (const f of out.fields) if (f.field === "registration") for (const x of f.findings) x.evidence.passages = ["P9.99"];
      return { ...r, text: JSON.stringify(out) };
    });
    const packet = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps } });
    const issues = packet.metrics.diagnostics?.citationIssues ?? [];
    const reg = issues.find((i) => i.field === "registration");
    assert.ok(reg, JSON.stringify(issues));
    assert.equal(reg!.reason, "unseen_passage:P9.99");
    assert.equal(reg!.round, 0);
    assert.ok(packet.events.every((e) => e.kind !== "citation_issue"));
  } finally { await site.close(); }
});

test("a caller's longer deadline replaces the default call timeout, and a retry gets only what is left of it", async () => {
  const seen: number[] = [];
  const l = defaultLimits();
  l.deadlineHardMs = 120_000;
  l.claude.callTimeoutMs = 45_000;
  const gov = new RunGovernor(l);
  const llm = new ResponsesLlm("test-key", guardFor(), gov, { send: async (_body, ctl) => {
    seen.push(ctl.timeoutMs);
    if (seen.length === 1) { await new Promise((r) => setTimeout(r, 80)); throw Object.assign(new Error("rate limited"), { status: 429 }); }
    return { status: "completed", output: [message("ok")], usage: usage(10, 10) };
  } });
  const r = await llm.call({ purpose: "normalization", system: "s", user: "u", maxTokens: 100, timeoutMs: 56_000 });
  assert.equal(r.ok, true);
  assert.equal(seen[0], 56_000);
  assert.ok(seen[1]! <= 55_930 && seen[1]! > 50_000, String(seen[1]));
  gov.dispose();
});
