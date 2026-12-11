// Whether an optional research step may start. It must be able to finish, estimated from measured durations with a
// margin, while the stages after research keep their time (normalization, the support check, saving the guide), and the
// run's requests, model calls, searches and money must cover it. This replaces fixed time targets and a fixed
// validation reserve (2026-12-11).

/** Typical durations (measured on GPT-6.2 Sol runs, 2026-12-10), used until the run has measured its own. */
export const TYPICAL_MS = { search: 15_000, assessment: 40_000, fetch: 4_000, focusedAssessment: 15_000, perFocusedPage: 3_000 } as const;
/** An estimate is padded by this much before it is compared with the time left. */
const MARGIN = 1.15;
/** Findings one normalization call takes before the work is split into two parallel calls (normalize.ts). */
export const NORMALIZATION_BATCH = 14;
/** The longest one normalization call may run. */
export const NORMALIZATION_TIMEOUT_MS = 45_000;
/** The support check is always left at least this long (measured about 8 s). */
export const SUPPORT_CHECK_MS = 20_000;
export const PERSIST_MS = 10_000;

/** Expected normalization time for this many findings: about 38 s for 25 in one call; large sets run as two in parallel. */
export function normalizationMs(findings: number): number {
  const perCall = findings > NORMALIZATION_BATCH ? Math.ceil(findings / 2) : findings;
  return Math.min(NORMALIZATION_TIMEOUT_MS, 10_000 + 1_100 * perCall);
}

/** What the stages after research need once it ends: normalization with margin, the support check and persistence. */
export function downstreamMs(findings: number): number {
  return Math.min(NORMALIZATION_TIMEOUT_MS, Math.round(normalizationMs(findings) * 1.25)) + SUPPORT_CHECK_MS + PERSIST_MS;
}

export interface Operation { ms: number; calls: number; searches: number; usd: number; requests: number; /** Findings it is expected to add. */ findings: number }
export interface Room {
  elapsedMs: number;
  /** Research's own hard limit (enforced by cancellation). */
  hardMs: number;
  /** Research-clock time of the whole request's cutoff; absent for runs with no later stages. */
  cutoffMs?: number;
  /** Findings already waiting for the later stages. */
  findings: number;
  callsLeft: number;
  searchesLeft: number;
  usdLeft: number;
  requestsLeft: number;
}

/** The latest research-clock time work may end, leaving the later stages what they need for `findings` findings. */
export function researchDeadline(r: Pick<Room, "hardMs" | "cutoffMs">, findings: number): number {
  return Math.min(r.hardMs, r.cutoffMs === undefined ? Number.POSITIVE_INFINITY : r.cutoffMs - downstreamMs(findings));
}

export type Admission = { ok: true; deadlineMs: number } | { ok: false; reason: string };

export function admit(op: Operation, r: Room): Admission {
  const deadlineMs = researchDeadline(r, r.findings + op.findings);
  if (r.elapsedMs + op.ms * MARGIN > deadlineMs) return { ok: false, reason: "no_time" };
  if (op.calls > r.callsLeft) return { ok: false, reason: "no_model_calls" };
  if (op.searches > r.searchesLeft) return { ok: false, reason: "no_searches" };
  if (op.usd > r.usdLeft) return { ok: false, reason: "no_budget" };
  if (op.requests > r.requestsLeft) return { ok: false, reason: "no_requests" };
  return { ok: true, deadlineMs };
}
