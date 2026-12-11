// RunGovernor: the single funnel for every network request of a research run. It enforces shared request caps,
// per-host caps, bounded concurrency, one central retry policy, the run deadline and external cancellation.
import { DISCOVERY_RULES, type LaneRules, type ServiceRoute } from "./policy.ts";
import { defaultDeps, NetworkPolicyError, transportFetch, type TransportDeps, type TransportResult } from "./transport.ts";
import type { RunLimits } from "../research/limits.ts";

export class LimitError extends Error {
  readonly code: string;
  constructor(code: string, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "LimitError";
    this.code = code;
  }
}

export type FetchKind = "docs" | "probe" | "service";
export interface GovFetchInit {
  kind: FetchKind;
  /** Per-host slots this request must leave unused (documentation leaves room for the safety probes). */
  reserve?: number;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  rules?: LaneRules;
  routes?: readonly ServiceRoute[];
  /** Research-clock time after which this request is not started (page reading must leave the assessment its time). */
  startByMs?: number;
}

export interface GovernorOptions {
  signal?: AbortSignal;
  rules?: LaneRules;
  deps?: TransportDeps;
  now?: () => number;
}

export interface ClaudeCounters { calls: number; searches: number; nativeFetches: number; inputTokens: number; outputTokens: number; estimatedUsd: number; refused: number }

export class RunGovernor {
  readonly limits: RunLimits;
  readonly signal: AbortSignal;
  /** URL rules in force for uncredentialed discovery requests (production: https/80/443; tests: loopback fixtures). */
  readonly rules: LaneRules;
  private readonly ac = new AbortController();
  private reason: "cancelled" | "deadline" | null = null;
  private readonly deps: TransportDeps;
  private readonly now: () => number;
  private readonly startedAt: number;
  private timer: ReturnType<typeof setTimeout>;
  private hardMs: number;
  private readonly external?: AbortSignal;
  private readonly onExternal = () => this.abort("cancelled");
  private active = 0;
  private maxActive = 0;
  private readonly waiters: Array<() => void> = [];
  private httpTotal = 0;
  private httpRetries = 0;
  private readonly byHost = new Map<string, number>();
  readonly claude: ClaudeCounters = { calls: 0, searches: 0, nativeFetches: 0, inputTokens: 0, outputTokens: 0, estimatedUsd: 0, refused: 0 };

  constructor(limits: RunLimits, opts: GovernorOptions = {}) {
    this.limits = limits;
    this.rules = opts.rules ?? DISCOVERY_RULES;
    this.deps = opts.deps ?? defaultDeps;
    this.now = opts.now ?? (() => performance.now());
    this.startedAt = this.now();
    this.signal = this.ac.signal;
    this.hardMs = limits.deadlineHardMs;
    this.timer = setTimeout(() => this.abort("deadline"), this.hardMs);
    this.timer.unref?.();
    this.external = opts.signal;
    if (this.external) {
      if (this.external.aborted) this.abort("cancelled");
      else this.external.addEventListener("abort", this.onExternal, { once: true });
    }
  }

  private abort(reason: "cancelled" | "deadline") {
    if (this.reason === null) this.reason = reason;
    if (!this.ac.signal.aborted) this.ac.abort();
    // wake queued waiters so they can observe the abort
    for (const w of this.waiters.splice(0)) w();
  }

  abortReason(): "cancelled" | "deadline" | null { return this.reason; }
  elapsedMs(): number { return Math.round(this.now() - this.startedAt); }
  remainingToTargetMs(): number { return Math.max(0, this.limits.deadlineTargetMs - this.elapsedMs()); }
  remainingToHardMs(): number { return Math.max(0, this.hardMs - this.elapsedMs()); }
  /**
   * Moves the hard deadline later (never earlier), for work that may use time the later stages do not need. What a run
   * may start is still decided against its own research limit.
   */
  extendDeadline(toMs: number) {
    if (this.reason !== null || toMs <= this.hardMs) return;
    this.hardMs = toMs;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.abort("deadline"), Math.max(0, toMs - this.elapsedMs()));
    this.timer.unref?.();
  }
  private trusted: ((host: string) => boolean) | null = null;
  /** Hosts this says yes to (verified official ones) are bounded by the run's request total, not the per-host limit. */
  trust(isOfficial: (host: string) => boolean) { this.trusted = isOfficial; }
  private hostLimit(host: string): number {
    let official = false;
    try { official = !!host && !!this.trusted?.(host); } catch { official = false; }
    return official ? this.limits.http.maxRequests : this.limits.http.maxPerHost;
  }

  counters() {
    return {
      http: { total: this.httpTotal, retries: this.httpRetries, byHost: Object.fromEntries(this.byHost), maxInFlight: this.maxActive },
      claude: { ...this.claude },
    };
  }

  private assertOpen() {
    if (this.reason === "deadline") throw new LimitError("deadline");
    if (this.reason === "cancelled" || this.ac.signal.aborted) throw new NetworkPolicyError("cancelled");
  }

  private async acquire(): Promise<() => void> {
    while (this.active >= this.limits.http.maxConcurrent) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
      this.assertOpen();
    }
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active--;
      const next = this.waiters.shift();
      if (next) next();
    };
  }

  private canCount(host: string): boolean {
    return this.httpTotal < this.limits.http.maxRequests && (this.byHost.get(host) ?? 0) < this.hostLimit(host);
  }

  async fetch(url: string, init: GovFetchInit): Promise<TransportResult> {
    this.assertOpen();
    let host = "";
    try { host = new URL(url).hostname.toLowerCase(); } catch { /* transport reports the bad URL */ }
    const method = (init.method ?? "GET").toUpperCase();
    const retriable = init.kind === "docs" && (method === "GET" || method === "HEAD");
    for (let attempt = 0; ; attempt++) {
      const release = await this.acquire();
      try {
        this.assertOpen();
        if (this.httpTotal >= this.limits.http.maxRequests) throw new LimitError("http_requests", `${this.limits.http.maxRequests}`);
        if ((this.byHost.get(host) ?? 0) >= this.hostLimit(host) - (init.reserve ?? 0)) throw new LimitError("http_per_host", host);
        const remaining = this.remainingToHardMs();
        if (remaining <= 0) throw new LimitError("deadline");
        const defaultTimeout = init.kind === "probe" ? this.limits.http.probeTimeoutMs : this.limits.http.docsTimeoutMs;
        // decided once a slot is free: a request that waited past its start time is not made, and a late one is short
        const untilStart = init.startByMs === undefined ? undefined : init.startByMs - this.elapsedMs();
        if (untilStart !== undefined && untilStart <= 0) throw new LimitError("retrieval_time");
        const timeoutMs = Math.min(init.timeoutMs ?? defaultTimeout, remaining + 25, ...(untilStart === undefined ? [] : [untilStart + 3_000])); // +25 ms so the deadline abort wins the race
        const maxBytes = init.maxBytes ?? (init.kind === "probe" ? this.limits.http.probeMaxBytes : this.limits.http.docsMaxBytes);
        this.httpTotal++;
        if (attempt > 0) this.httpRetries++;
        this.byHost.set(host, (this.byHost.get(host) ?? 0) + 1);
        let res: TransportResult | undefined;
        let err: unknown;
        try {
          res = await transportFetch(url, { method, headers: init.headers, body: init.body, timeoutMs, maxBytes, signal: this.signal }, init.rules ?? this.rules, this.deps, init.routes);
        } catch (e) {
          err = e;
        }
        if (this.reason === "deadline" && err) throw new LimitError("deadline");
        const retryable = retriable && attempt < this.limits.http.maxRetries && this.canCount(host) && this.reason === null;
        if (err) {
          const r = err instanceof NetworkPolicyError ? err.reason : "error";
          if (retryable && (r === "network_error" || r === "timeout")) { await this.sleep(150); continue; }
          throw err;
        }
        if (res && res.status >= 500 && retryable) { await this.sleep(150); continue; }
        return res!;
      } finally {
        release();
      }
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      this.ac.signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
    });
  }

  dispose() {
    clearTimeout(this.timer);
    this.external?.removeEventListener("abort", this.onExternal);
    for (const w of this.waiters.splice(0)) w();
  }
}
