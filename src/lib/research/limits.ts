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
