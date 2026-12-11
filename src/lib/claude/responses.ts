// The production model port: OpenAI Responses API, GPT-6.2 Sol with medium reasoning (model.ts), the only model the
// web application calls (owner decision 2026-12-10). Same contract and safeguards as the earlier port: governor caps,
// shared deadline and cancellation, the write-ahead spend guard before every request, one retry on overload, and NO
// client tools: the model returns text or JSON, which callers parse as untrusted data. Requests go through the pinned
// service lane (serviceFetch: HTTPS, allowlisted host, path and method, no redirects) and are not stored (store: false).
import OpenAI from "openai";
import type { RunGovernor } from "../net/governor.ts";
import { serviceFetch } from "./client.ts";
import type { BudgetGuard, ReservationRequest, Usage } from "./budgetGuard.ts";
import { MODEL, REASONING } from "./model.ts";
import type { LlmCall, LlmPort, LlmReply } from "./port.ts";

/** Reasoning tokens count against max_output_tokens: each call gets this much room on top of the answer it asks for. */
export const REASONING_ALLOWANCE = 4_000;
/** Search content tokens per billable search, for the reservation estimate (billed as input at model rates). */
const SEARCH_CONTENT_TOKENS = 20_000;
/** Conservative prompt-size estimate without a network call (characters per token, rounded down on purpose). */
const CHARS_PER_TOKEN = 2.5;

export interface ResponsesHooks {
  /** Test seam: the actual dispatch (the OpenAI SDK by default). */
  send?: (body: Record<string, unknown>, ctl: { signal: AbortSignal; timeoutMs: number }) => Promise<Record<string, any>>;
}

const EMPTY = { inputTokens: 0, outputTokens: 0, searches: 0, fetches: 0 };
const fail = (over: Partial<LlmReply>): LlmReply => ({ ok: false, text: "", searchResultUrls: [], citedUrls: [], usage: { ...EMPTY }, usd: 0, elapsedMs: 0, ...over });

export function makeOpenAI(apiKey: string): OpenAI {
  return new OpenAI({ apiKey, baseURL: "https://api.openai.com/v1", maxRetries: 0, timeout: 150_000, fetch: serviceFetch as never });
}

/** What a response says, in the port's terms. Billable searches are told apart from page openings (not billed). */
export function readResponse(res: Record<string, any>): { text: string; refusal: string | null; searchResultUrls: string[]; citedUrls: string[]; opened: string[]; searchActions: number; usage: Usage; reasoningTokens?: number } {
  const text: string[] = [];
  const searchResultUrls: string[] = [];
  const citedUrls: string[] = [];
  const opened: string[] = [];
  let refusal: string | null = null;
  let searchActions = 0;
  const add = (list: string[], u: unknown) => { if (typeof u === "string" && u && !list.includes(u)) list.push(u); };
  for (const item of Array.isArray(res["output"]) ? res["output"] : []) {
    if (item?.type === "message") {
      for (const part of Array.isArray(item.content) ? item.content : []) {
        if (part?.type === "output_text") {
          text.push(String(part.text ?? ""));
          for (const a of Array.isArray(part.annotations) ? part.annotations : []) if (a?.type === "url_citation") add(citedUrls, a.url);
        } else if (part?.type === "refusal") refusal = String(part.refusal ?? "refused");
      }
    } else if (item?.type === "web_search_call") {
      const action = item.action ?? {};
      if (action.type === "search") {
        searchActions++;
        for (const s of Array.isArray(action.sources) ? action.sources : []) add(searchResultUrls, s?.url);
      } else if (action.type === "open_page" || action.type === "find_in_page") add(opened, action.url);
    }
  }
  const u = res["usage"] ?? {};
  const billable = res["tool_usage"]?.web_search?.num_requests;
  const usage: Usage = {
    inputTokens: Number(u.input_tokens ?? 0),
    outputTokens: Number(u.output_tokens ?? 0), // includes reasoning tokens (output_tokens_details.reasoning_tokens)
    cacheTokens: 0,
    cachedInputTokens: Number(u.input_tokens_details?.cached_tokens ?? 0),
    cacheWriteTokens: Number(u.input_tokens_details?.cache_write_tokens ?? 0),
    searches: typeof billable === "number" ? billable : searchActions,
    fetches: 0,
  };
  const reasoning = u.output_tokens_details?.reasoning_tokens;
  return { text: text.join(""), refusal, searchResultUrls, citedUrls, opened, searchActions, usage, ...(typeof reasoning === "number" ? { reasoningTokens: reasoning } : {}) };
}

/** Bounded, text-free diagnostics of a reply: status, incomplete reason, the model OpenAI served, reasoning tokens. */
function diagnostics(res: Record<string, any>, reasoningTokens: number | undefined): Pick<LlmReply, "status" | "incompleteReason" | "servedModel" | "reasoningTokens"> {
  const clip = (v: unknown) => (typeof v === "string" && v ? v.replace(/[^\w.:-]/g, "_").slice(0, 80) : undefined);
  const status = clip(res["status"]);
  const incompleteReason = clip(res["incomplete_details"]?.reason);
  const servedModel = clip(res["model"]);
  return { ...(status ? { status } : {}), ...(incompleteReason ? { incompleteReason } : {}), ...(servedModel ? { servedModel } : {}), ...(reasoningTokens !== undefined ? { reasoningTokens } : {}) };
}

export class ResponsesLlm implements LlmPort {
  private readonly client: OpenAI;
  private readonly guard: BudgetGuard;
  private readonly gov: RunGovernor;
  private readonly hooks: ResponsesHooks;
  constructor(apiKey: string, guard: BudgetGuard, gov: RunGovernor, hooks: ResponsesHooks = {}) {
    this.client = makeOpenAI(apiKey);
    this.guard = guard; this.gov = gov; this.hooks = hooks;
  }

  async call(c: LlmCall): Promise<LlmReply> {
    const L = this.gov.limits.claude;
    if (L.model !== MODEL) return fail({ refused: `model_not_allowed:${L.model}` }); // no fallback model, ever
    if ((c.webSearch || c.nativeFetch) && c.jsonSchema) return fail({ refused: "incompatible_tools_and_schema" });
    if (this.gov.abortReason()) return fail({ refused: this.gov.abortReason()! });
    // the native-fetch lead is a web search restricted to that page's host: reserved, capped and priced as a search
    const search = c.webSearch ? { uses: Math.min(c.webSearch.maxUses, L.maxSearchesPerCall), domains: c.webSearch.allowedDomains }
      : c.nativeFetch ? { uses: Math.min(c.nativeFetch.maxUses, L.maxNativeFetches), domains: c.nativeFetch.allowedDomains } : null;
    if (search && search.uses < 1) return fail({ refused: "llm_searches" });
    const body: Record<string, unknown> = {
      model: MODEL,
      reasoning: { ...REASONING },
      input: [{ role: "developer", content: c.system }, { role: "user", content: c.user }],
      max_output_tokens: Math.min(L.maxTokens, c.maxTokens + REASONING_ALLOWANCE),
      store: false,
      service_tier: "default",
      ...(search ? {
        tools: [{ type: "web_search", ...(search.domains?.length ? { filters: { allowed_domains: search.domains.slice(0, 100) } } : {}) }],
        max_tool_calls: search.uses,
        include: ["web_search_call.action.sources"],
        tool_choice: c.requireSearch && c.webSearch ? "required" : "auto",
      } : {}),
      ...(c.jsonSchema ? { text: { format: { type: "json_schema", name: c.purpose.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64) || "reply", schema: c.jsonSchema, strict: true } } } : {}),
    };
    // the run guard enforces its own prompt-size limit on this (conservative) estimate, as before
    const promptTokens = Math.ceil(JSON.stringify(body).length / CHARS_PER_TOKEN);
    const req: ReservationRequest = { model: MODEL, promptTokens, maxTokens: body["max_output_tokens"] as number, searchUses: search?.uses ?? 0, fetchUses: 0, maxContentTokens: SEARCH_CONTENT_TOKENS };

    const began = performance.now();
    const allowance = c.timeoutMs ?? L.callTimeoutMs;
    for (let attempt = 0; ; attempt++) {
      const remaining = this.gov.remainingToHardMs();
      if (remaining <= 0 || this.gov.abortReason()) return fail({ refused: this.gov.abortReason() ?? "deadline" });
      // a retry gets what is left of the caller's allowance, so it never takes time reserved for what follows
      const timeoutMs = Math.min(attempt === 0 ? allowance : Math.max(1, Math.round(allowance - (performance.now() - began))), remaining);
      const signal = AbortSignal.any([this.gov.signal, AbortSignal.timeout(timeoutMs)]);
      // every attempt (retries included) reserves against the same run-level guard before it is sent
      const r = this.guard.reserve(req);
      if (!r.ok) { this.gov.claude.refused++; return fail({ refused: r.reason }); }
      this.gov.claude.calls++;
      const started = performance.now();
      let res: Record<string, any>;
      try {
        res = this.hooks.send
          ? await this.hooks.send(body, { signal, timeoutMs })
          : ((await this.client.responses.create(body as never, { signal, timeout: timeoutMs })) as unknown as Record<string, any>);
      } catch (e) {
        const status = (e as { status?: number }).status;
        const deterministic4xx = typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429;
        if (deterministic4xx) this.guard.reconcile(r.id, { inputTokens: 0, outputTokens: 0, cacheTokens: 0, searches: 0, fetches: 0 });
        else this.guard.markUnknown(r.id); // billing unknown: the whole reservation stays counted
        const elapsedMs = Math.round(performance.now() - started);
        if ((status === 429 || status === 503 || status === 529) && attempt === 0 && this.gov.remainingToHardMs() > 2000 && !this.gov.abortReason()) continue; // one retry
        const cancelled = this.gov.abortReason();
        return fail({ error: cancelled ?? String((e as Error).message).slice(0, 400), billed: deterministic4xx ? "no" : "unknown", elapsedMs });
      }
      const elapsedMs = Math.round(performance.now() - started);
      const out = readResponse(res);
      // recorded usage is always settled, also for incomplete and failed responses
      const usd = this.guard.reconcile(r.id, out.usage);
      this.gov.claude.inputTokens += out.usage.inputTokens;
      this.gov.claude.outputTokens += out.usage.outputTokens;
      this.gov.claude.searches += out.usage.searches; // billable searches, native-fetch leads included
      this.gov.claude.nativeFetches += c.nativeFetch ? 1 : 0;
      this.gov.claude.estimatedUsd += usd;
      // only the dedicated native-fetch lead is a native fetch; page openings inside an ordinary search are not
      // (they are discovery metadata, returned below as fetchedPages), so they never consume the native-fetch allowance
      const usage = { inputTokens: out.usage.inputTokens, outputTokens: out.usage.outputTokens, searches: out.usage.searches, fetches: c.nativeFetch ? 1 : 0 };
      const diag = diagnostics(res, out.reasoningTokens);
      if (res["status"] === "failed" || res["error"]) return fail({ error: String(res["error"]?.message ?? "response_failed").slice(0, 400), billed: "unknown", usage, usd, elapsedMs, ...diag });
      // the refusal text is model output: never kept, only the fact that the model declined
      if (out.refusal !== null) return fail({ error: "model_refusal", refusedByModel: true, billed: "unknown", usage, usd, elapsedMs, ...diag });
      // an incomplete reply (max_output_tokens) keeps its text: callers already salvage complete items from a cut-off reply
      return {
        ok: true, text: out.text, searchResultUrls: out.searchResultUrls, citedUrls: out.citedUrls,
        ...(out.opened.length ? { fetchedPages: out.opened.map((url) => ({ url, excerpt: "" })) } : {}),
        usage, usd, elapsedMs, ...diag,
      };
    }
  }
}
