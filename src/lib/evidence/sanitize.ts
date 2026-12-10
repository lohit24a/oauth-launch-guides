// Sanitization helpers for evidence records and logs. Nothing here prints values.

export const SECRET_ENV_NAMES = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "JINA_API_KEY",
  "COMPOSIO_API_KEY",
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "VISITOR_HASH_SECRET",
] as const;

/** Collect configured secret-ish values from an env object (values only, min length 8). */
export function collectSecrets(env: Record<string, string | undefined>): string[] {
  const out: string[] = [];
  for (const name of SECRET_ENV_NAMES) {
    const v = env[name];
    if (typeof v === "string" && v.length >= 8) out.push(v);
  }
  return out;
}

const PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._~+\/=-]{8,}/g, "Bearer [REDACTED]"],
  [/sk-ant-[A-Za-z0-9_-]{10,}/g, "[REDACTED]"],
  [/(x-api-key|x-user-api-key|authorization|api[_-]?key)(["']?\s*[:=]\s*["']?)([^\s"',}]{6,})/gi, "$1$2[REDACTED]"],
];

export function redact(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const s of [...secrets].filter((x) => x.length >= 8).sort((a, b) => b.length - a.length)) {
    out = out.split(s).join("[REDACTED]");
  }
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  return out;
}

export function excerpt(text: string, max = 500): string {
  return text.length <= max ? text : `${text.slice(0, max)}…[truncated]`;
}

const HEADER_ALLOW = new Set([
  "content-type", "content-length", "content-encoding", "date", "last-modified", "etag", "location",
  "retry-after", "cache-control", "www-authenticate", "server", "request-id", "x-request-id",
]);

export function safeHeaders(h: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) {
    const lk = k.toLowerCase();
    if (HEADER_ALLOW.has(lk) || lk.startsWith("x-ratelimit") || lk.startsWith("ratelimit")) out[lk] = v;
  }
  return out;
}

export function istTimestamp(d: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${g("year")}-${g("month")}-${g("day")} ${g("hour")}:${g("minute")}:${g("second")} IST`;
}
