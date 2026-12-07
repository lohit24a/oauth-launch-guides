// Deployment-wide rate, concurrency and spending control. The real implementation is two database functions (atomic,
// shared by every instance, unaffected by cold starts). Anything unexpected refuses the run (fail closed).
import { createHmac } from "node:crypto";
import { supabaseCall, type SupabaseOptions } from "./store.ts";

export type Reservation = { ok: true; id: string } | { ok: false; reason: string };
export interface GenerationControl {
  reserve(visitorKey: string): Promise<Reservation>;
  /** Record actual estimated spend. If this never happens, the full reservation stays counted. */
  finish(id: string, usd: number, status: "completed" | "failed" | "cancelled"): Promise<void>;
}

/** In-memory control for tests only (a process-local counter is never used for the public endpoint). */
export class MemoryControl implements GenerationControl {
  private seq = 0;
  private readonly runs = new Map<string, { usd: number; running: boolean }>();
  private readonly o: { maxConcurrent: number; totalUsd: number; reserveUsd: number };
  constructor(o: { maxConcurrent: number; totalUsd: number; reserveUsd: number }) { this.o = o; }
  async reserve(_visitorKey: string): Promise<Reservation> {
    if ([...this.runs.values()].filter((r) => r.running).length >= this.o.maxConcurrent) return { ok: false, reason: "concurrency_limit" };
    const spent = [...this.runs.values()].reduce((a, r) => a + r.usd, 0);
    if (spent + this.o.reserveUsd > this.o.totalUsd) return { ok: false, reason: "total_budget" };
    const id = `mem-${++this.seq}`;
    this.runs.set(id, { usd: this.o.reserveUsd, running: true });
    return { ok: true, id };
  }
  async finish(id: string, usd: number, _status: "completed" | "failed" | "cancelled"): Promise<void> { const r = this.runs.get(id); if (r?.running) { r.usd = usd; r.running = false; } }
  spentUsd(): number { return [...this.runs.values()].reduce((a, r) => a + r.usd, 0); }
}

export class SupabaseControl implements GenerationControl {
  private readonly o: SupabaseOptions;
  constructor(o: SupabaseOptions) { this.o = o; }
  async reserve(visitorKey: string): Promise<Reservation> {
    try {
      const r = await supabaseCall(this.o, "POST", "/rest/v1/rpc/reserve_generation", { p_visitor_hash: visitorKey });
      const row = Array.isArray(r.json) ? (r.json[0] as { ok?: unknown; reservation_id?: unknown; reason?: unknown } | undefined) : undefined;
      if (r.status !== 200 || !row || typeof row.ok !== "boolean") return { ok: false, reason: "limits_unavailable" };
      if (row.ok) return typeof row.reservation_id === "string" ? { ok: true, id: row.reservation_id } : { ok: false, reason: "limits_unavailable" };
      return { ok: false, reason: typeof row.reason === "string" && /^[a-z_]{3,40}$/.test(row.reason) ? row.reason : "refused" };
    } catch { return { ok: false, reason: "limits_unavailable" }; }
  }
  async finish(id: string, usd: number, status: "completed" | "failed" | "cancelled"): Promise<void> {
    const r = await supabaseCall(this.o, "POST", "/rest/v1/rpc/finish_generation", { p_id: id, p_actual_usd: Number(usd.toFixed(6)), p_status: status });
    if (r.status >= 300) throw new Error(`finish_http_${r.status}`);
  }
}

/**
 * HMAC (dedicated stable server secret) of the platform-provided client address. Forwarded headers are trusted only on
 * Vercel, which sets them itself; elsewhere everyone shares one bucket. Returns null without a usable secret.
 */
export function visitorKey(headers: Headers, env: Record<string, string | undefined>): string | null {
  const secret = env["VISITOR_HASH_SECRET"];
  if (!secret || secret.length < 16) return null;
  const ip = env["VERCEL"] ? (headers.get("x-vercel-forwarded-for") ?? headers.get("x-real-ip") ?? "unknown").split(",")[0]!.trim() || "unknown" : "local";
  return createHmac("sha256", secret).update(`visitor:${ip}`).digest("hex");
}
