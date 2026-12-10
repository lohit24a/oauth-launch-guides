// LlmPort: the only way research code talks to a model. The governed implementation enforces per-run call/search/fetch
// caps, the shared deadline and cancellation, and the write-ahead spend guard. There are NO client tools: the model can
// only return text/JSON, which callers parse as untrusted data.
import { NetworkPolicyError } from "../net/transport.ts";
import type { RunGovernor } from "../net/governor.ts";
import type { PaidClient, PaidParams, PaidResult } from "./client.ts";

export interface LlmCall {
  purpose: string;
  system: string;
  user: string;
  maxTokens: number;
  /** Anthropic server-side web search (results stay on Anthropic's side; we only see URLs and text). */
  webSearch?: { maxUses: number; allowedDomains?: string[] };
  /** Force the search tool to run (identity must be corroborated by real search results, not model memory). */
  requireSearch?: boolean;
  /** Anthropic server-side fetch: output is a research LEAD, never retained evidence. */
  nativeFetch?: { maxUses: number; allowedDomains?: string[] };
  /** Strict JSON output. Cannot be combined with server tools (documented API conflict). */
  jsonSchema?: Record<string, unknown>;
  /** Thinking depth. Thinking tokens count against maxTokens, so extraction calls keep it low. */
  effort?: "low" | "medium" | "high";
  /** Per-call timeout; still clipped to the remaining run deadline. Defaults to the run's call timeout. */
  timeoutMs?: number;
}

export interface LlmReply {
  ok: boolean;
  text: string;
  searchResultUrls: string[];
  citedUrls: string[];
  fetchedPages?: Array<{ url: string; excerpt: string }>;
  refused?: string;
  error?: string;
  billed?: "no" | "unknown";
  usage: { inputTokens: number; outputTokens: number; searches: number; fetches: number };
  /** Diagnostics from the reply itself, when the provider reports them (never text): */
  status?: string;
  incompleteReason?: string;
  /** The model identifier the provider says served the request (not the configured id). */
  servedModel?: string;
  reasoningTokens?: number;
  /** The model declined; its refusal text is model output and is never kept. */
  refusedByModel?: boolean;
  usd: number;
  elapsedMs: number;
}

export interface LlmPort { call(c: LlmCall): Promise<LlmReply> }

/** The text-free diagnostics of a reply, for the existing recorded metrics (only the fields the reply reports). */
export type ReplyDiagnostics = Pick<LlmReply, "status" | "incompleteReason" | "servedModel" | "reasoningTokens" | "refusedByModel">;
export function replyDiagnostics(r: LlmReply): ReplyDiagnostics | undefined {
  const d: ReplyDiagnostics = {
    ...(r.status !== undefined ? { status: r.status } : {}), ...(r.incompleteReason !== undefined ? { incompleteReason: r.incompleteReason } : {}),
    ...(r.servedModel !== undefined ? { servedModel: r.servedModel } : {}), ...(r.reasoningTokens !== undefined ? { reasoningTokens: r.reasoningTokens } : {}),
    ...(r.refusedByModel ? { refusedByModel: true } : {}),
  };
  return Object.keys(d).length ? d : undefined;
}

const EMPTY = { inputTokens: 0, outputTokens: 0, searches: 0, fetches: 0 };
const fail = (over: Partial<LlmReply>): LlmReply => ({ ok: false, text: "", searchResultUrls: [], citedUrls: [], usage: { ...EMPTY }, usd: 0, elapsedMs: 0, ...over });

export class GovernedLlm implements LlmPort {
  private readonly paid: PaidClient;
  private readonly gov: RunGovernor;
  constructor(paid: PaidClient, gov: RunGovernor) { this.paid = paid; this.gov = gov; }

  async call(c: LlmCall): Promise<LlmReply> {
    const L = this.gov.limits.claude;
    if ((c.webSearch || c.nativeFetch) && c.jsonSchema) return fail({ refused: "incompatible_tools_and_schema" });
    if (this.gov.abortReason()) return fail({ refused: this.gov.abortReason()! });
    const tools: unknown[] = [];
    if (c.webSearch) tools.push({ type: "web_search_20250305", name: "web_search", max_uses: Math.min(c.webSearch.maxUses, L.maxSearchesPerCall), ...(c.webSearch.allowedDomains?.length ? { allowed_domains: c.webSearch.allowedDomains } : {}) });
    if (c.nativeFetch) tools.push({ type: "web_fetch_20250910", name: "web_fetch", max_uses: Math.min(c.nativeFetch.maxUses, L.maxNativeFetches), max_content_tokens: 15_000, citations: { enabled: true }, ...(c.nativeFetch.allowedDomains?.length ? { allowed_domains: c.nativeFetch.allowedDomains } : {}) });
    const params: PaidParams = {
      model: L.model,
      max_tokens: Math.min(c.maxTokens, L.maxTokens),
      system: c.system,
      messages: [{ role: "user", content: c.user }],
      ...(tools.length ? { tools } : {}),
      ...(c.requireSearch && c.webSearch ? { tool_choice: { type: "tool", name: "web_search" } } : {}),
      ...(c.jsonSchema || c.effort ? { output_config: { ...(c.jsonSchema ? { format: { type: "json_schema", schema: c.jsonSchema } } : {}), ...(c.effort ? { effort: c.effort } : {}) } } : {}),
    };
    const plan = { searchUses: c.webSearch ? Math.min(c.webSearch.maxUses, L.maxSearchesPerCall) : 0, fetchUses: c.nativeFetch ? Math.min(c.nativeFetch.maxUses, L.maxNativeFetches) : 0, maxContentTokens: 15_000 };

    for (let attempt = 0; ; attempt++) {
      const remaining = this.gov.remainingToHardMs();
      if (remaining <= 0 || this.gov.abortReason()) return fail({ refused: this.gov.abortReason() ?? "deadline" });
      const timeoutMs = Math.min(c.timeoutMs ?? L.callTimeoutMs, remaining);
      const signal = AbortSignal.any([this.gov.signal, AbortSignal.timeout(timeoutMs)]);
      const res = await this.paid.call(params, plan, { signal, timeoutMs });
      if (res.refused) { this.gov.claude.refused++; return fail({ refused: res.refused, elapsedMs: res.elapsedMs }); }
      this.gov.claude.calls++;
      const status = res.error?.status;
      if (!res.ok && (status === 429 || status === 529) && attempt === 0 && this.gov.remainingToHardMs() > 2000 && !this.gov.abortReason()) continue; // one retry, counted as a call
      return this.toReply(res, plan);
    }
  }

  private toReply(res: PaidResult, plan: { searchUses: number; fetchUses: number }): LlmReply {
    if (!res.ok || !res.message) {
      const e = res.error;
      const cancelled = this.gov.abortReason();
      return fail({ error: cancelled ?? e?.message ?? "error", billed: e?.billed ?? "unknown", elapsedMs: res.elapsedMs, usd: 0 });
    }
    const m = res.message;
    const text: string[] = [];
    const searchResultUrls: string[] = [];
    const citedUrls: string[] = [];
    const fetchedPages: Array<{ url: string; excerpt: string }> = [];
    for (const b of m.content) {
      if (b["type"] === "text") {
        text.push(String(b["text"] ?? ""));
        for (const ct of b["citations"] ?? []) if (ct?.url && !citedUrls.includes(ct.url)) citedUrls.push(ct.url);
      } else if (b["type"] === "web_search_tool_result" && Array.isArray(b["content"])) {
        for (const r of b["content"]) if (r?.url && !searchResultUrls.includes(r.url)) searchResultUrls.push(r.url);
      } else if (b["type"] === "web_fetch_tool_result" && b["content"]?.url) {
        const data = b["content"]?.content?.source?.data;
        fetchedPages.push({ url: String(b["content"].url), excerpt: typeof data === "string" ? data.slice(0, 500) : "" });
      }
    }
    const u = m.usage as Record<string, any>;
    const usage = {
      inputTokens: Number(u["input_tokens"] ?? 0),
      outputTokens: Number(u["output_tokens"] ?? 0),
      searches: Number(u["server_tool_use"]?.web_search_requests ?? 0),
      fetches: Number(u["server_tool_use"]?.web_fetch_requests ?? 0),
    };
    this.gov.claude.inputTokens += usage.inputTokens;
    this.gov.claude.outputTokens += usage.outputTokens;
    this.gov.claude.searches += usage.searches;
    this.gov.claude.nativeFetches += usage.fetches;
    this.gov.claude.estimatedUsd += res.actualUsd ?? 0;
    void plan;
    return { ok: true, text: text.join(""), searchResultUrls, citedUrls, ...(fetchedPages.length ? { fetchedPages } : {}), usage, usd: res.actualUsd ?? 0, elapsedMs: res.elapsedMs };
  }
}

/** Caps the number of model calls made through a port (a stage's share of the run's remaining call allowance). */
export class CappedLlm implements LlmPort {
  private readonly base: LlmPort;
  private readonly max: number;
  calls = 0;
  refused = 0;
  constructor(base: LlmPort, maxCalls: number) { this.base = base; this.max = maxCalls; }
  async call(c: LlmCall): Promise<LlmReply> {
    if (this.calls >= this.max) { this.refused++; return fail({ refused: "llm_calls" }); }
    this.calls++;
    const r = await this.base.call(c);
    if (r.refused) { this.calls--; this.refused++; }
    return r;
  }
}

export { NetworkPolicyError };
