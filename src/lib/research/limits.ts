// Per-run resource limits (conservative defaults). Targets are provisional and measured, not guarantees.
import { MODEL } from "../claude/model.ts";
export interface RunLimits {
  /** Intended research-stage target: no optional work projected to finish after it. */
  deadlineTargetMs: number;
  /** Exceptional hard cutoff: abort in-flight work and return a partial packet. */
  deadlineHardMs: number;
  http: {
    maxRequests: number;
    maxPerHost: number;
    maxConcurrent: number;
    docsTimeoutMs: number;
    probeTimeoutMs: number;
    docsMaxBytes: number;
    probeMaxBytes: number;
    maxRetries: number;
  };
  claude: {
    model: string;
    maxCalls: number;
    maxSearches: number;
    maxSearchesPerCall: number;
    maxNativeFetches: number;
    maxTokens: number;
    maxPromptTokens: number;
    callTimeoutMs: number;
  };
  cost: { perRunUsd: number; taskUsd: number };
  /** How many pages a run reads is bounded by its requests and total text, not by a page count. */
  text: { maxCharsPerSource: number; maxCharsTotal: number };
  rounds: { targeted: number; gap: number };
  probes: { maxProbes: number; maxPerHost: number };
  composio: { enabled: boolean; maxRequests: number };
}

export interface StageLimits { usefulMs: number; cutoffMs: number; buildMaxCalls: number; buildUsd: number; normalizationTimeoutMs: number; semanticTimeoutMs: number; maxPromptTokens: number; maxTokens: number }

/**
 * One request, one deadline and one allowance (web orchestration). Research may use at most totalCalls - ledgerCalls
 * calls and totalUsd - ledgerUsd; the time left after its hard cutoff covers normalization, the support check and saving.
 */
export const RUN_PLAN = {
  // GPT-6.2 Sol (2026-12-10): $1.50 per run, equal to the database reservation. The validation holdback covers the
  // normalization (~$0.156 reserved: ~14K estimated input tokens, 12K output ceiling) and support-check (~$0.219: ~38K,
  // 12K) reservations together ($0.375), and is released as protected budget (BudgetGuard.releaseHold).
  totalCalls: 12, totalSearches: 8, totalFetches: 1, totalUsd: 1.5,
  ledgerCalls: 3, ledgerUsd: 0.4,
  researchTargetMs: 80_000, researchHardMs: 105_000,
  persistMs: 10_000, requestCutoffMs: 175_000,
} as const;

/** End-to-end targets and the evidence-ledger stage's own limits (provisional; measured, not guarantees). */
export const STAGE_DEFAULTS: StageLimits = {
  usefulMs: 120_000,
  cutoffMs: 180_000,
  buildMaxCalls: 3,
  buildUsd: 0.4,
  normalizationTimeoutMs: 45_000,
  semanticTimeoutMs: 30_000,
  maxPromptTokens: 40_000,
  /** Output ceiling for normalization and the support check; reasoning tokens count against it. */
  maxTokens: 12_000,
};

/**
 * Limits for the ledger stage derived from what the research stage RECORDED: the shared deadline continues from the
 * elapsed time, calls are the smaller of the build limit and the remaining end-to-end allowance, and no tools exist.
 */
export function continuationLimits(base: RunLimits, recorded: { elapsedMs: number; claudeCalls: number }, stage: StageLimits = STAGE_DEFAULTS): RunLimits {
  const remainingCalls = Math.max(0, base.claude.maxCalls - recorded.claudeCalls);
  return {
    ...base,
    deadlineTargetMs: Math.max(0, stage.usefulMs - recorded.elapsedMs),
    deadlineHardMs: Math.max(1, stage.cutoffMs - recorded.elapsedMs),
    claude: { ...base.claude, maxCalls: Math.min(stage.buildMaxCalls, remainingCalls), maxSearches: 0, maxSearchesPerCall: 0, maxNativeFetches: 0, maxTokens: stage.maxTokens, maxPromptTokens: stage.maxPromptTokens, callTimeoutMs: stage.normalizationTimeoutMs },
    cost: { ...base.cost, perRunUsd: stage.buildUsd },
  };
}

export function defaultLimits(): RunLimits {
  return {
    deadlineTargetMs: 85_000,
    deadlineHardMs: 110_000,
    http: { maxRequests: 60, maxPerHost: 15, maxConcurrent: 4, docsTimeoutMs: 15_000, probeTimeoutMs: 10_000, docsMaxBytes: 2 * 1024 * 1024, probeMaxBytes: 1024 * 1024, maxRetries: 1 },
    // maxTokens: the assessment's output ceiling, reasoning included (6,000 asked + 4,000 reasoning allowance)
    claude: { model: MODEL, maxCalls: 12, maxSearches: 8, maxSearchesPerCall: 3, maxNativeFetches: 1, maxTokens: 10_000, maxPromptTokens: 60_000, callTimeoutMs: 60_000 },
    cost: { perRunUsd: 1.1, taskUsd: 2.5 },
    text: { maxCharsPerSource: 150_000, maxCharsTotal: 1_000_000 },
    rounds: { targeted: 1, gap: 2 },
    probes: { maxProbes: 12, maxPerHost: 2 },
    composio: { enabled: false, maxRequests: 8 },
  };
}
