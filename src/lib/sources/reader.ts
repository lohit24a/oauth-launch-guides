// Recovery of official documentation pages that arrive as empty JavaScript shells (owner decisions 2026-12-10).
// Two ways, tried in order by the run's recovery step (research/discovery.ts makeRecovery):
//   1. the page's own embedded page data (Next.js __NEXT_DATA__ documentation strings): no request at all;
//   2. one rendered read of the SAME verified official URL through a rendering reader (Jina Reader, r.jina.ai),
//      on the credentialed service lane: HTTPS, one allowlisted route, no redirects, counted by the run governor.
// The reader is a transport, never the authority: its text is accepted only when it says it rendered exactly the URL
// that was sent, carries no warning, and reads as a document (not an error, a challenge, a sign-in wall or bare
// navigation). Accepted text keeps the official page's identity and is labelled as a rendered copy; quotes, numbers
// and the support check then run on it unchanged. Ideas from yashgori20/oauth-readiness src/lib/web.ts (reader
// fallback for thin pages, link syntax stripped so quotes match) and Deepak1465/oauth-readiness (thin-page detection),
// reimplemented: no code copied.
import { LimitError, type RunGovernor } from "../net/governor.ts";
import { SERVICE_ROUTES, SERVICE_RULES, type LaneRules, type ServiceRoute } from "../net/policy.ts";
import { NetworkPolicyError } from "../net/transport.ts";
import { htmlToText, normalizeUrl } from "./store.ts";

export interface ReaderOptions {
  /** Off unless composed (production turns it on; tests inject a loopback reader). */
  enabled: boolean;
  baseUrl?: string;
  /** Optional key: raises the reader's rate limit. Never logged (redacted with the other secrets). */
  apiKey?: string;
  rules?: LaneRules;
  routes?: readonly ServiceRoute[];
  /** Rendered reads per run (default 4) and at once (default 2). Both are inside the run's HTTP allowance. */
  maxReads?: number;
  maxConcurrent?: number;
  timeoutMs?: number;
}

export const READER_BASE = "https://r.jina.ai";
const MIN_TEXT_BYTES = 300;
const MAX_LINK_SHARE = 0.5;
/** Pages that are not the document: anti-bot challenges, sign-in walls, script-required notices, access errors. */
const NOT_A_DOCUMENT = /\bjust a moment\b|\bverify (?:that )?you are (?:a )?human\b|\bcaptcha\b|\baccess denied\b|\battention required\b|\benable javascript\b|\b(?:sign|log) ?in to (?:continue|view)\b/i;

export type ParsedRender = { ok: true; text: string; title?: string; links: string[] } | { ok: false; reason: string };

// An actual error page, access wall or challenge, as opposed to a document that discusses one: said by the title or
// first heading, or by a page too short to be more than the wall itself.
const GATE_ERROR = /^\s*(?:(?:error\s*)?(?:40[134]|5\d\d)\b|access denied\b|forbidden\b|not found\b|page not found\b|just a moment\b|attention required\b|verify (?:that )?you(?:'re| are) (?:a )?human\b|are you a robot\b|security check\b|captcha\b|pardon our interruption\b)|\bpage not found\b/i;
/** "Sign in" as the whole of a title part or heading, not the start of a subject such as "Sign in with Apple". */
const SIGN_IN = String.raw`(?:please )?(?:sign|log) ?in(?: required| to \w[\w ]*)?\s*(?:$|[|\u2013\u2014:]|\s-\s)`;
const SIGN_IN_FIRST = new RegExp(`^\\s*${SIGN_IN}`, "i");
const SIGN_IN_PART = new RegExp(`(?:^|[|\\u2013\\u2014:]|\\s-\\s)\\s*${SIGN_IN}`, "i");
const GATE_WORDS = /\bjust a moment\b|\bverify (?:that )?you are (?:a )?human\b|\bare you a robot\b|\bcomplete the (?:captcha|security check)\b|\bpardon our interruption\b|\baccess denied\b|\byou do(?: not|n't) have permission to access\b|\bpage (?:you (?:are|were) looking for )?(?:was |could )?not (?:be )?found\b|\benable javascript and cookies to continue\b|\b(?:sign|log) ?in to (?:continue|view|access)\b|\bplease (?:sign|log) ?in\b|\btoo many requests\b|\brate limit exceeded\b/i;
const GATE_PAGE_CHARS = 2000;
export function looksGated(title: string, text: string): boolean {
  const first = text.split("\n").find((l) => l.trim()) ?? "";
  const heading = first.replace(/^[#\s]+/, "").slice(0, 120);
  const short = text.length < GATE_PAGE_CHARS;
  if (GATE_ERROR.test(title) || GATE_ERROR.test(heading) || SIGN_IN_FIRST.test(title)) return true;
  // a long page may carry a "Sign in" header link or title part; on a short one it is the wall
  if (SIGN_IN_FIRST.test(heading) && (short || /^\s*#/.test(first))) return true;
  return short && (SIGN_IN_PART.test(title) || GATE_WORDS.test(text));
}

export interface ParseOptions {
  /**
   * The page refused a direct request (or identity is reading it): the render is judged as an actual document or an
   * actual wall, not by words it merely mentions.
   */
  refused?: boolean;
  /** A page read only to name its provider may be mostly navigation, as a marketing homepage is. */
  navigationAllowed?: boolean;
  /** Which final addresses are accepted for the address sent; by default only that address itself. */
  accept?: (final: URL) => boolean;
}

/**
 * Reads a reader reply ("Title:", "URL Source:", optional "Warning:", then "Markdown Content:"). Accepted only when
 * the source URL is exactly the URL that was sent, no warning is present, and the content reads as a document.
 * Markdown link and image syntax is reduced to its text, so quotes from the page still match.
 */
export function parseRendered(body: string, sentUrl: string, o: ParseOptions = {}): ParsedRender {
  const marker = body.indexOf("Markdown Content:");
  if (marker < 0) return { ok: false, reason: "no_content_marker" };
  const head = body.slice(0, marker);
  const content = body.slice(marker + "Markdown Content:".length);
  if (/^Warning:/m.test(head)) return { ok: false, reason: "reader_warning" };
  const source = head.match(/^URL Source:\s*(\S+)\s*$/m)?.[1];
  let same = false;
  try { same = !!source && (o.accept ? o.accept(new URL(source)) : normalizeUrl(source) === normalizeUrl(sentUrl)); } catch { same = false; }
  if (!same) return { ok: false, reason: source ? "unexpected_source_url" : "no_source_url" };
  const title = head.match(/^Title:\s*(.+?)\s*$/m)?.[1];
  const links: string[] = [];
  let linkChars = 0;
  const text = content
    .replace(/!\[[^\]]*\]\([^)]*\)/g, (m) => { linkChars += m.length; return ""; })
    .replace(/\[([^\]]*)\]\(([^)\s]*)(?:\s+"[^"]*")?\)/g, (m, t: string, u: string) => { linkChars += m.length - t.length; if (/^https?:\/\//i.test(u)) links.push(u); return t; })
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (Buffer.byteLength(text) < MIN_TEXT_BYTES) return { ok: false, reason: "too_little_text" };
  if (!o.navigationAllowed && linkChars / Math.max(1, content.length) > MAX_LINK_SHARE) return { ok: false, reason: "navigation_only" };
  if (o.refused ? looksGated(title ?? "", text) : NOT_A_DOCUMENT.test(text.slice(0, 1500))) return { ok: false, reason: "not_a_document" };
  return { ok: true, text, ...(title ? { title: title.slice(0, 200) } : {}), links: [...new Set(links)].slice(0, 400) };
}

/** One rendered read of an already-verified official URL, through the governor on the service lane. Never throws. */
export async function renderedRead(url: string, gov: RunGovernor, o: ReaderOptions, parse: ParseOptions = {}): Promise<ParsedRender> {
  const base = (o.baseUrl ?? READER_BASE).replace(/\/$/, "");
  // only an https official page is ever sent; tests inject a loopback reader whose pages are http
  if (!o.baseUrl && !/^https:\/\//i.test(url)) return { ok: false, reason: "not_https" };
  try {
    const res = await gov.fetch(`${base}/${url}`, {
      kind: "service", rules: o.rules ?? SERVICE_RULES, routes: o.routes ?? SERVICE_ROUTES,
      // a fresh render, never a cached copy: the stored text must be what the page says at our retrieval time
      // x-base: final makes "URL Source" the address the page ended at (not the one sent), so a redirect is visible
      headers: { accept: "text/plain", "x-no-cache": "true", ...(parse.refused ? { "x-base": "final" } : {}), ...(o.apiKey ? { authorization: `Bearer ${o.apiKey}` } : {}) },
      timeoutMs: o.timeoutMs ?? 15_000, maxBytes: 2 * 1024 * 1024,
    });
    if (res.status !== 200) return { ok: false, reason: `reader_http_${res.status}` };
    if (res.truncated) return { ok: false, reason: "reader_truncated" };
    return parseRendered(res.body.toString("utf8"), url, parse);
  } catch (e) {
    return { ok: false, reason: e instanceof LimitError ? `limit_${e.code}` : e instanceof NetworkPolicyError ? `policy_${e.reason}` : "reader_error" };
  }
}

const DOC_KEYS = /^(?:content|body|markdown|mdx|html|source|text)$/i;
/**
 * Documentation text a Next.js page already embeds in its own response (__NEXT_DATA__ page props): only string values
 * under documentation-like keys and long enough to be prose. Arbitrary JSON and configuration are never used.
 */
export function embeddedPageText(raw: string): string | null {
  const m = raw.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  let data: unknown;
  try { data = JSON.parse(m[1]!); } catch { return null; }
  const props = (data as { props?: { pageProps?: unknown } })?.props?.pageProps;
  const parts: string[] = [];
  const walk = (v: unknown, key: string, depth: number) => {
    if (depth > 6 || parts.length > 50) return;
    if (typeof v === "string") { if (DOC_KEYS.test(key) && v.length > 200) parts.push(/<\/?[a-z][^>]*>/i.test(v) ? htmlToText(v) : v); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, key, depth + 1); return; }
    if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
  };
  walk(props, "", 0);
  const text = parts.join("\n\n").trim();
  return Buffer.byteLength(text) >= MIN_TEXT_BYTES ? text : null;
}

/** At most `max` tasks at once (rendered reads share the governor's 4 connections with everything else). */
export class Limiter {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  private readonly max: number;
  constructor(max: number) { this.max = max; }
  async run<T>(task: () => Promise<T>): Promise<T> {
    // a finishing task hands its slot straight to the next waiter, so no caller arriving in between can take it
    if (this.active >= this.max) await new Promise<void>((r) => this.queue.push(r));
    else this.active++;
    try { return await task(); } finally { const next = this.queue.shift(); if (next) next(); else this.active--; }
  }
}

/** The run's one rendered-read allowance, shared by identity and research. */
export interface ReaderRun {
  gov: RunGovernor; reader?: ReaderOptions; readerReads?: number; readerLimiter?: Limiter;
  /** Run-clock time after which reading must not continue (kept for the evidence stage). */
  protectEndMs?: number;
}
const MIN_RENDER_TIME_MS = 20_000;
/** Identity's own request to read a page it has already judged (the homepage, or a developer page on its domain). */
export const IDENTITY_RECOVERY = "identity_recovery";
/** Reasons for which no request was made. */
export const NOT_READ = new Set(["reader_off", "too_little_time", "reader_cap"]);

/** One rendered read inside the run's cap, concurrency and time. Never throws. */
export async function claimedRender(s: ReaderRun, url: string, parse: ParseOptions = {}): Promise<ParsedRender> {
  const reader = s.reader;
  if (!reader?.enabled) return { ok: false, reason: "reader_off" };
  // a rendered read must fit before the hard limit AND before the time reserved for the evidence stage
  const timeLeft = () => Math.min(s.gov.remainingToHardMs(), (s.protectEndMs ?? Number.POSITIVE_INFINITY) - s.gov.elapsedMs());
  if (timeLeft() < MIN_RENDER_TIME_MS) return { ok: false, reason: "too_little_time" };
  // the per-run cap is claimed before any await, so concurrent pages cannot overshoot it
  s.readerReads = s.readerReads ?? 0;
  if (s.readerReads >= (reader.maxReads ?? 4)) return { ok: false, reason: "reader_cap" };
  s.readerReads++;
  s.readerLimiter ??= new Limiter(reader.maxConcurrent ?? 2);
  return s.readerLimiter.run(async () => (timeLeft() < MIN_RENDER_TIME_MS ? { ok: false as const, reason: "too_little_time" } : renderedRead(url, s.gov, reader, parse)));
}
