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

/**
 * Reads a reader reply ("Title:", "URL Source:", optional "Warning:", then "Markdown Content:"). Accepted only when
 * the source URL is exactly the URL that was sent, no warning is present, and the content reads as a document.
 * Markdown link and image syntax is reduced to its text, so quotes from the page still match.
 */
export function parseRendered(body: string, sentUrl: string): ParsedRender {
  const marker = body.indexOf("Markdown Content:");
  if (marker < 0) return { ok: false, reason: "no_content_marker" };
  const head = body.slice(0, marker);
  const content = body.slice(marker + "Markdown Content:".length);
  if (/^Warning:/m.test(head)) return { ok: false, reason: "reader_warning" };
  const source = head.match(/^URL Source:\s*(\S+)\s*$/m)?.[1];
  let same = false;
  try { same = !!source && normalizeUrl(source) === normalizeUrl(sentUrl); } catch { same = false; }
  if (!same) return { ok: false, reason: source ? "unexpected_source_url" : "no_source_url" };
  const title = head.match(/^Title:\s*(.+?)\s*$/m)?.[1];
  const links: string[] = [];
  let linkChars = 0;
  const text = content
    .replace(/!\[[^\]]*\]\([^)]*\)/g, (m) => { linkChars += m.length; return ""; })
    .replace(/\[([^\]]*)\]\(([^)\s]*)(?:\s+"[^"]*")?\)/g, (m, t: string, u: string) => { linkChars += m.length - t.length; if (/^https?:\/\//i.test(u)) links.push(u); return t; })
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (Buffer.byteLength(text) < MIN_TEXT_BYTES) return { ok: false, reason: "too_little_text" };
  if (linkChars / Math.max(1, content.length) > MAX_LINK_SHARE) return { ok: false, reason: "navigation_only" };
  if (NOT_A_DOCUMENT.test(text.slice(0, 1500))) return { ok: false, reason: "not_a_document" };
  return { ok: true, text, ...(title ? { title: title.slice(0, 200) } : {}), links: [...new Set(links)].slice(0, 400) };
}

/** One rendered read of an already-verified official URL, through the governor on the service lane. Never throws. */
export async function renderedRead(url: string, gov: RunGovernor, o: ReaderOptions): Promise<ParsedRender> {
  const base = (o.baseUrl ?? READER_BASE).replace(/\/$/, "");
  // only an https official page is ever sent; tests inject a loopback reader whose pages are http
  if (!o.baseUrl && !/^https:\/\//i.test(url)) return { ok: false, reason: "not_https" };
  try {
    const res = await gov.fetch(`${base}/${url}`, {
      kind: "service", rules: o.rules ?? SERVICE_RULES, routes: o.routes ?? SERVICE_ROUTES,
      // a fresh render, never a cached copy: the stored text must be what the page says at our retrieval time
      headers: { accept: "text/plain", "x-no-cache": "true", ...(o.apiKey ? { authorization: `Bearer ${o.apiKey}` } : {}) },
      timeoutMs: o.timeoutMs ?? 15_000, maxBytes: 2 * 1024 * 1024,
    });
    if (res.status !== 200) return { ok: false, reason: `reader_http_${res.status}` };
    if (res.truncated) return { ok: false, reason: "reader_truncated" };
    return parseRendered(res.body.toString("utf8"), url);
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
