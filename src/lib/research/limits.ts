// Per-run resource limits (conservative defaults). Targets are provisional and measured, not guarantees.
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
  text: { maxCharsPerSource: number; maxCharsTotal: number; maxSources: number; maxLinksPerRound: number };
  rounds: { targeted: number; gap: number };
  probes: { maxProbes: number; maxPerHost: number };
  composio: { enabled: boolean; maxRequests: number };
}

/** End-to-end targets and the evidence-ledger stage's own limits (provisional; measured, not guarantees). */
export const STAGE_DEFAULTS = {
  usefulMs: 120_000,
  cutoffMs: 180_000,
  buildMaxCalls: 3,
  buildUsd: 0.1,
  normalizationTimeoutMs: 35_000,
  semanticTimeoutMs: 25_000,
  maxPromptTokens: 40_000,
  maxTokens: 6_000,
} as const;

/**
 * Limits for the ledger stage derived from what the research stage RECORDED: the shared deadline continues from the
 * elapsed time, calls are the smaller of the build limit and the remaining end-to-end allowance, and no tools exist.
 */
export function continuationLimits(base: RunLimits, recorded: { elapsedMs: number; claudeCalls: number }, stage = STAGE_DEFAULTS): RunLimits {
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
    claude: { model: "claude-haiku-5-5", maxCalls: 12, maxSearches: 8, maxSearchesPerCall: 3, maxNativeFetches: 1, maxTokens: 5_000, maxPromptTokens: 60_000, callTimeoutMs: 60_000 },
    cost: { perRunUsd: 0.5, taskUsd: 2.5 },
    text: { maxCharsPerSource: 150_000, maxCharsTotal: 1_000_000, maxSources: 40, maxLinksPerRound: 6 },
    rounds: { targeted: 1, gap: 2 },
    probes: { maxProbes: 12, maxPerHost: 2 },
    composio: { enabled: false, maxRequests: 8 },
  };
}
