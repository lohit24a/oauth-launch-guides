// Estimated spend guard for paid Claude calls. This is a conservative ESTIMATE,
// not a guaranteed billing cap: the real cap is the Anthropic Console spend limit.

import type { CostLedger } from "./ledger.ts";

type ModelKey = "haiku" | "sonnet" | "sol";
const MODELS: Record<string, ModelKey> = { "claude-haiku-5-5": "haiku", "claude-sonnet-5-5": "sonnet", "gpt-6.2-sol": "sol" };

// USD per token. Haiku 5.5 has a higher tier for prompts over 100K tokens.
const PRICE = {
  haiku: { in: 0.1e-6, out: 0.5e-6, bigIn: 0.5e-6, bigOut: 2.5e-6 },
  sonnet: { in: 2e-6, out: 10e-6, bigIn: 2e-6, bigOut: 10e-6 },
} as const;
// OpenAI GPT-6.2 Sol, Standard processing (pricing page, 2026-12-10): per token. Above 272K input tokens the whole request
// is billed at doubled input and cache rates and 1.5x output. Reasoning tokens are part of output tokens (billed once).
const SOL = { in: 2e-6, cached: 0.1e-6, cacheWrite: 2.5e-6, out: 10e-6, longAbove: 272_000, longIn: 2, longOut: 1.5 } as const;
const SEARCH_USD = 0.01;
const SEARCH_RESULT_TOKENS_ALLOWANCE = 20_000;
const TOKENIZER_MARGIN = 1.3;

export interface ReservationRequest {
  model: string;
  promptTokens: number;
  maxTokens: number;
  searchUses: number;
  fetchUses: number;
  maxContentTokens: number;
}

export function reservationUsd(r: ReservationRequest): number {
  const key = MODELS[r.model] ?? "sonnet";
  const effInput = r.promptTokens + r.fetchUses * r.maxContentTokens + r.searchUses * SEARCH_RESULT_TOKENS_ALLOWANCE;
  if (key === "sol") {
    // search content tokens are billed as input at model rates; reasoning is inside the requested output ceiling
    const long = effInput > SOL.longAbove;
    return TOKENIZER_MARGIN * SOL.in * (long ? SOL.longIn : 1) * effInput + SOL.out * (long ? SOL.longOut : 1) * r.maxTokens + r.searchUses * SEARCH_USD;
  }
  const p = PRICE[key];
  const big = effInput > 100_000;
  return TOKENIZER_MARGIN * (big ? p.bigIn : p.in) * effInput + (big ? p.bigOut : p.out) * r.maxTokens + r.searchUses * SEARCH_USD;
}

export interface Limits {
  maxRequests: number;
  maxSearchUses: number;
  maxFetchUses: number;
  maxSonnet: number;
  maxPerRequestSearch: number;
  maxPerRequestFetch: number;
  maxTokensPerRequest: number;
  maxPromptTokens: number;
}
const DEFAULT_LIMITS: Limits = {
  maxRequests: 25, maxSearchUses: 20, maxFetchUses: 20, maxSonnet: 6,
  maxPerRequestSearch: 4, maxPerRequestFetch: 4, maxTokensPerRequest: 6000, maxPromptTokens: 100_000,
};

export interface Usage { inputTokens: number; outputTokens: number; cacheTokens: number; searches: number; fetches?: number; /** OpenAI: cached and cache-write tokens are parts of inputTokens. */ cachedInputTokens?: number; cacheWriteTokens?: number }

/** Actual cost of one GPT-6.2 Sol response: uncached, cached and cache-write input apart, output (reasoning included) once, billable searches. */
export function solUsd(u: Usage): number {
  const long = u.inputTokens > SOL.longAbove;
  const m = long ? SOL.longIn : 1;
  const cached = Math.min(u.cachedInputTokens ?? 0, u.inputTokens);
  const write = Math.min(u.cacheWriteTokens ?? 0, u.inputTokens - cached);
  const uncached = Math.max(0, u.inputTokens - cached - write);
  return m * (uncached * SOL.in + cached * SOL.cached + write * SOL.cacheWrite) + (long ? SOL.longOut : 1) * u.outputTokens * SOL.out + u.searches * SEARCH_USD;
}
export type ReserveResult = { ok: true; id: string; reservationUsd: number } | { ok: false; reason: string };

interface Entry { id: string; model: string; reservation: number; state: "outstanding" | "unknown" | "reconciled"; actual?: number; searchUses: number; fetchUses: number; protectedUsd?: number }

export class BudgetGuard {
  private entries: Entry[] = [];
  private spentUsd = 0;
  private requests = 0;
  private searches = 0;
  private fetches = 0;
  private sonnet = 0;
  private seq = 0;
  private baseUnknown = 0;
  private readonly limits: Limits;

  readonly capUsd: number;
  private readonly ledger?: CostLedger;
  private readonly runId: string;
  private readonly taskCapUsd: number;
  private ledgerDegraded = false;
  constructor(capUsd: number, limits: Partial<Limits> = {}, opts: { ledger?: CostLedger; runId?: string; taskCapUsd?: number } = {}) {
    this.capUsd = capUsd;
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.ledger = opts.ledger;
    this.runId = opts.runId ?? `run-${Math.random().toString(36).slice(2, 10)}`;
    this.taskCapUsd = opts.taskCapUsd ?? Number.POSITIVE_INFINITY;
  }

  snapshot() {
    const outstanding = this.sum("outstanding");
    const unknown = this.sum("unknown") + this.baseUnknown;
    return { spent: this.spentUsd, outstanding, unknown, total: this.spentUsd + outstanding + unknown, requests: this.requests, searches: this.searches, fetches: this.fetches, sonnet: this.sonnet };
  }
  private sum(state: Entry["state"]) { return this.entries.filter((e) => e.state === state).reduce((a, e) => a + e.reservation, 0); }

  private holdUsd = 0;
  private holdRequests = 0;
  /** Keep calls and money back for later stages of the same run (e.g. validation); release with zeros. */
  setHold(h: { usd: number; requests: number }) { this.holdUsd = h.usd; this.holdRequests = h.requests; }

  private protectedUsd = 0;
  /**
   * End the holdback: the money held back becomes PROTECTED budget for the stage it was kept for. A reservation the
   * protected amount covers is exempt from the 50% and 75% tightening rules (the hard cap, per-request limits and the
   * write-ahead record still apply), so those rules cannot refuse validation within its own reserved budget.
   */
  releaseHold() { this.protectedUsd += this.holdUsd; this.holdUsd = 0; this.holdRequests = 0; }

  /**
   * Money a new call could still reserve now: the cap minus spent, outstanding, unknown and held-back amounts, and the
   * cross-run task cap when a ledger is kept. With `search`, 0 once the 50% rule would refuse a search anyway.
   */
  remainingUsd(o: { search?: boolean } = {}): number {
    const total = this.snapshot().total;
    if (o.search && total / this.capUsd >= 0.5) return 0;
    let room = this.capUsd - total - this.holdUsd;
    if (this.ledger && Number.isFinite(this.taskCapUsd)) room = Math.min(room, this.taskCapUsd - this.ledger.totals().totalUsd);
    return Math.max(0, room);
  }

  /** Record spend known from outside (e.g. Console reconciliation). */
  injectSpend(usd: number) { this.spentUsd += usd; }

  /** Reload counters from a previously saved snapshot (separate processes share one ledger file). */
  restore(s: { spent: number; unknown: number; requests: number; searches: number; fetches: number; sonnet: number }) {
    this.spentUsd = s.spent; this.baseUnknown = s.unknown; this.requests = s.requests;
    this.searches = s.searches; this.fetches = s.fetches; this.sonnet = s.sonnet;
  }

  reserve(req: ReservationRequest, opts: { plannedComparison?: boolean } = {}): ReserveResult {
    const key = MODELS[req.model];
    if (!key) return { ok: false, reason: `model_not_allowed:${req.model}` };
    const L = this.limits;
    if (req.maxTokens > L.maxTokensPerRequest) return { ok: false, reason: "max_tokens_over_cap" };
    if (req.promptTokens > L.maxPromptTokens) return { ok: false, reason: "prompt_over_cap" };
    if (req.searchUses > L.maxPerRequestSearch) return { ok: false, reason: "per_request_search_cap" };
    if (req.fetchUses > L.maxPerRequestFetch) return { ok: false, reason: "per_request_fetch_cap" };
    if (this.requests + 1 + this.holdRequests > L.maxRequests) return { ok: false, reason: "request_count_cap" };
    if (this.searches + req.searchUses > L.maxSearchUses) return { ok: false, reason: "search_total_cap" };
    if (this.fetches + req.fetchUses > L.maxFetchUses) return { ok: false, reason: "fetch_total_cap" };
    if (key === "sonnet" && this.sonnet + 1 > L.maxSonnet) return { ok: false, reason: "sonnet_total_cap" };

    const reservation = reservationUsd(req);
    const snap = this.snapshot();
    if (snap.total + reservation + this.holdUsd > this.capUsd) return { ok: false, reason: "would_exceed_cap" };

    const used = snap.total / this.capUsd;
    if (used >= 1) return { ok: false, reason: "cap_reached" };
    const covered = reservation <= this.protectedUsd;
    if (!covered && used >= 0.75 && reservation > 0.1) return { ok: false, reason: "tightened_75pct_reservation_over_0.10" };
    if (!covered && used >= 0.5 && !opts.plannedComparison && (key === "sonnet" || req.searchUses > 0)) return { ok: false, reason: "tightened_50pct_no_sonnet_or_search" };

    const id = `${this.runId}:${++this.seq}`;
    if (this.ledger) {
      // write-ahead: the reservation must be durable before the caller may dispatch the request
      if (this.ledgerDegraded) return { ok: false, reason: "ledger_write_failed" };
      if (this.ledger.totals().totalUsd + reservation > this.taskCapUsd) return { ok: false, reason: "would_exceed_task_cap" };
      try {
        this.ledger.append({ t: "reserve", id, runId: this.runId, model: req.model, reservationUsd: reservation, plan: { searchUses: req.searchUses, fetchUses: req.fetchUses }, at: new Date().toISOString() });
      } catch {
        this.ledgerDegraded = true;
        return { ok: false, reason: "ledger_write_failed" };
      }
    }
    if (covered) this.protectedUsd -= reservation;
    this.entries.push({ id, model: req.model, reservation, state: "outstanding", searchUses: req.searchUses, fetchUses: req.fetchUses, ...(covered ? { protectedUsd: reservation } : {}) });
    this.requests++; this.searches += req.searchUses; this.fetches += req.fetchUses;
    if (key === "sonnet") this.sonnet++;
    return { ok: true, id, reservationUsd: reservation };
  }

  reconcile(id: string, u: Usage): number {
    const e = this.entries.find((x) => x.id === id);
    if (!e) throw new Error(`unknown reservation ${id}`);
    const key = MODELS[e.model] ?? "sonnet";
    const p = PRICE[key === "sol" ? "sonnet" : key];
    const big = u.inputTokens > 100_000;
    const actual = key === "sol" ? solUsd(u) : u.inputTokens * (big ? p.bigIn : p.in) + u.outputTokens * (big ? p.bigOut : p.out) + u.cacheTokens * p.in * 1.25 + u.searches * SEARCH_USD;
    e.state = "reconciled"; e.actual = actual;
    if (e.protectedUsd) this.protectedUsd += Math.max(0, e.protectedUsd - actual); // unused protected money returns
    this.spentUsd += actual;
    // release unused tool-use allowance (billing is known, so the reservation is no longer needed)
    this.searches += u.searches - e.searchUses;
    if (u.fetches !== undefined) this.fetches += u.fetches - e.fetchUses;
    if (this.ledger) {
      try {
        this.ledger.append({ t: "reconcile", id, actualUsd: actual, usage: { inputTokens: u.inputTokens, outputTokens: u.outputTokens, cacheTokens: u.cacheTokens, searches: u.searches, fetches: u.fetches ?? 0 }, at: new Date().toISOString() });
      } catch { this.ledgerDegraded = true; } // fail closed for the NEXT reservation
    }
    return actual;
  }

  /** Timeout / abort / unparsable body: billing unknown, keep the whole reservation charged. */
  markUnknown(id: string) {
    const e = this.entries.find((x) => x.id === id);
    if (e && e.state === "outstanding") {
      e.state = "unknown";
      if (this.ledger) {
        try { this.ledger.append({ t: "unknown", id, reason: "timeout_or_abort", at: new Date().toISOString() }); } catch { this.ledgerDegraded = true; }
      }
    }
  }

  toJSON() { return { capUsd: this.capUsd, snapshot: this.snapshot(), entries: this.entries }; }
}
