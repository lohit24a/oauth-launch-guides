// Anthropic client pinned to the shared service-lane transport (HTTPS, allowlisted host/path/method,
// no redirects, no hidden SDK retries) with the estimated spend guard in front of every paid call.
import fs from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { SERVICE_ROUTES, SERVICE_RULES } from "../net/policy.ts";
import { NetworkPolicyError, transportFetch } from "../net/transport.ts";
import { BudgetGuard, type ReservationRequest, type Usage } from "./budgetGuard.ts";

export const serviceFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const headers: Record<string, string> = {};
  const h = init?.headers;
  if (h instanceof Headers) h.forEach((v, k) => { headers[k] = v; });
  else if (Array.isArray(h)) for (const [k, v] of h) headers[k] = v;
  else if (h) for (const [k, v] of Object.entries(h as Record<string, string>)) headers[k] = v;
  const body = init?.body;
  if (body !== undefined && body !== null && typeof body !== "string") throw new NetworkPolicyError("unsupported_body_type");
  const res = await transportFetch(
    url,
    { method: init?.method ?? "GET", headers, body: body ?? undefined, timeoutMs: 150_000, maxBytes: 8_000_000, signal: init?.signal ?? undefined },
    SERVICE_RULES, undefined, SERVICE_ROUTES,
  );
  const outHeaders = new Headers();
  for (const [k, v] of Object.entries(res.headers)) if (k !== "content-encoding" && k !== "content-length" && k !== "transfer-encoding") outHeaders.set(k, v);
  return new Response(res.status === 204 ? null : new Uint8Array(res.body), { status: res.status, headers: outHeaders });
};

export function makeClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey, baseURL: "https://api.anthropic.com", maxRetries: 0, timeout: 150_000, fetch: serviceFetch as never });
}

export interface PlanInfo { searchUses: number; fetchUses: number; maxContentTokens: number; plannedComparison?: boolean }
export interface PaidParams {
  model: string;
  max_tokens: number;
  messages: Array<{ role: "user" | "assistant"; content: unknown }>;
  system?: string;
  tools?: unknown[];
  tool_choice?: unknown;
  output_config?: unknown;
}
export interface PaidMessage { content: Array<Record<string, any>>; usage: Record<string, any>; stop_reason?: string; model?: string; id?: string }
export interface PaidResult {
  ok: boolean;
  refused?: string;
  error?: { status?: number | string; message: string; billed: "no" | "unknown" };
  message?: PaidMessage;
  actualUsd?: number;
  reservationUsd?: number;
  elapsedMs: number;
  promptTokens: number;
}
export interface CallControl { signal?: AbortSignal; timeoutMs?: number }
export interface PaidClientHooks {
  /** Test seam: token counting (free endpoint by default). */
  countTokens?: (p: PaidParams) => Promise<number>;
  /** Test seam: the actual dispatch (the SDK by default). */
  send?: (p: PaidParams, ctl: CallControl) => Promise<PaidMessage>;
}

export class PaidClient {
  readonly guard: BudgetGuard;
  readonly client: Anthropic;
  private readonly ledgerPath?: string;
  private readonly hooks: PaidClientHooks;
  constructor(apiKey: string, guard: BudgetGuard, ledgerPath?: string, hooks: PaidClientHooks = {}) {
    this.client = makeClient(apiKey);
    this.guard = guard;
    this.ledgerPath = ledgerPath;
    this.hooks = hooks;
  }
  /** Phase 1 snapshot file (kept for the historical scripts); the Phase 2A durable record is CostLedger. */
  private save() { if (this.ledgerPath) fs.writeFileSync(this.ledgerPath, JSON.stringify(this.guard.toJSON(), null, 1)); }

  async countTokens(p: PaidParams): Promise<number> {
    if (this.hooks.countTokens) return this.hooks.countTokens(p);
    const body: Record<string, unknown> = { model: p.model, messages: p.messages };
    if (p.system) body["system"] = p.system;
    if (p.tools) body["tools"] = p.tools;
    try {
      const r = (await this.client.messages.countTokens(body as never)) as unknown as { input_tokens: number };
      return r.input_tokens;
    } catch {
      // conservative fallback: ~2.5 chars per token
      return Math.ceil(JSON.stringify(body).length / 2.5);
    }
  }

  async call(p: PaidParams, plan: PlanInfo, ctl: CallControl = {}): Promise<PaidResult> {
    const started = performance.now();
    if (ctl.signal?.aborted) return { ok: false, refused: "cancelled", elapsedMs: 0, promptTokens: 0 };
    const promptTokens = await this.countTokens(p);
    const req: ReservationRequest = { model: p.model, promptTokens, maxTokens: p.max_tokens, searchUses: plan.searchUses, fetchUses: plan.fetchUses, maxContentTokens: plan.maxContentTokens };
    const r = this.guard.reserve(req, { plannedComparison: plan.plannedComparison });
    if (!r.ok) { this.save(); return { ok: false, refused: r.reason, elapsedMs: 0, promptTokens }; }
    try {
      const msg = this.hooks.send
        ? await this.hooks.send(p, ctl)
        : ((await this.client.messages.create(p as never, { signal: ctl.signal, timeout: ctl.timeoutMs })) as unknown as PaidMessage);
      const u = msg.usage as Record<string, any>;
      const usage: Usage = {
        inputTokens: u["input_tokens"] ?? 0,
        outputTokens: u["output_tokens"] ?? 0,
        cacheTokens: (u["cache_creation_input_tokens"] ?? 0) + (u["cache_read_input_tokens"] ?? 0),
        searches: u["server_tool_use"]?.web_search_requests ?? 0,
        fetches: u["server_tool_use"]?.web_fetch_requests ?? 0,
      };
      const actual = this.guard.reconcile(r.id, usage);
      this.save();
      return { ok: true, message: msg, actualUsd: actual, reservationUsd: r.reservationUsd, elapsedMs: Math.round(performance.now() - started), promptTokens };
    } catch (e) {
      const status = (e as { status?: number }).status;
      const deterministic4xx = typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429;
      if (deterministic4xx) this.guard.reconcile(r.id, { inputTokens: 0, outputTokens: 0, cacheTokens: 0, searches: 0, fetches: 0 });
      else this.guard.markUnknown(r.id);
      this.save();
      return { ok: false, error: { status: status ?? (e as { reason?: string }).reason ?? "error", message: String((e as Error).message).slice(0, 400), billed: deterministic4xx ? "no" : "unknown" }, reservationUsd: r.reservationUsd, elapsedMs: Math.round(performance.now() - started), promptTokens };
    }
  }
}
