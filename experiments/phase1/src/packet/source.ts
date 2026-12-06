// Source packet: stable source IDs, retained text, provenance, in-flight + completed dedup.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DISCOVERY_RULES, type LaneRules } from "../net/policy.ts";
import { defaultDeps, transportFetch, type TransportDeps } from "../net/transport.ts";
import { istTimestamp } from "../evidence/sanitize.ts";

export type SourceClass = "official" | "third-party" | "unknown";
export type SourceType = "html" | "json" | "markdown" | "text" | "other";

export interface SourceRecord {
  id: string;
  url: string;
  finalUrl: string;
  sourceClass: SourceClass;
  sourceType: SourceType;
  httpStatus: number;
  contentType: string;
  retrievedAt: string;
  retrievedAtIst: string;
  publishedAt?: string;
  text: string;
  textSha256: string;
  textBytes: number;
  bodyBytes: number;
  textToBodyRatio: number;
  truncated: boolean;
  provenance: { method: "direct-fetch"; requestedBy: string; elapsedMs: number; redirectChain: string[] };
}

export function normalizeUrl(u: string): string {
  const x = new URL(u);
  x.hash = "";
  return x.toString();
}
export function sourceIdFor(u: string): string {
  return "src_" + createHash("sha256").update(normalizeUrl(u)).digest("hex").slice(0, 12);
}

export function htmlToText(html: string): string {
  let t = html
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|br|ul|ol|table|pre)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  t = t
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#0*39;|&#x27;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)));
  return t.replace(/[ \t\f\v ]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const OFFICIAL_HOSTS = [
  "developers.google.com", "support.google.com", "accounts.google.com", "gmail.googleapis.com", "cloud.google.com",
  "www.googleapis.com", "docs.slack.dev", "api.slack.com", "slack.com", "docs.github.com", "github.blog", "github.com",
  "docs.composio.dev", "composio.dev", "backend.composio.dev", "platform.claude.com", "docs.anthropic.com", "claude.com",
  "vercel.com", "docs.joinmastodon.org", "joinmastodon.org", "atproto.com", "docs.bsky.app", "bsky.social",
  "lichess.org", "developer.atlassian.com", "developers.withings.com",
];
export function classifyHost(hostname: string): SourceClass {
  const h = hostname.toLowerCase();
  if (OFFICIAL_HOSTS.some((o) => h === o || h.endsWith("." + o))) return "official";
  if (["workos.com", "arxiv.org", "reddit.com", "stackoverflow.com", "medium.com", "dev.to"].some((o) => h === o || h.endsWith("." + o))) return "third-party";
  return "unknown";
}

function typeOf(contentType: string, url: string): SourceType {
  const ct = contentType.toLowerCase();
  if (ct.includes("json")) return "json";
  if (ct.includes("html")) return "html";
  if (ct.includes("markdown") || /\.md($|\?)/i.test(url)) return "markdown";
  if (ct.startsWith("text/")) return "text";
  return "other";
}

export interface StoreOptions {
  rules?: LaneRules;
  deps?: TransportDeps;
  classify?: (hostname: string) => SourceClass;
  maxTextBytes?: number;
}
export interface FetchOpts { requestedBy?: string; timeoutMs?: number; maxBytes?: number }

export class SourceStore {
  readonly stats = { networkCalls: 0, dedupHits: 0 };
  private readonly inflight = new Map<string, Promise<SourceRecord>>();
  private readonly rules: LaneRules;
  private readonly deps: TransportDeps;
  private readonly classify: (h: string) => SourceClass;
  private readonly maxText: number;

  constructor(o: StoreOptions = {}) {
    this.rules = o.rules ?? DISCOVERY_RULES;
    this.deps = o.deps ?? defaultDeps;
    this.classify = o.classify ?? classifyHost;
    this.maxText = o.maxTextBytes ?? 400_000;
  }

  fetch(url: string, opts: FetchOpts = {}): Promise<SourceRecord> {
    const key = normalizeUrl(url);
    const existing = this.inflight.get(key);
    if (existing) { this.stats.dedupHits++; return existing; }
    const p = this.doFetch(url, opts);
    this.inflight.set(key, p);
    return p;
  }

  private async doFetch(url: string, opts: FetchOpts): Promise<SourceRecord> {
    this.stats.networkCalls++;
    const res = await transportFetch(
      normalizeUrl(url),
      { timeoutMs: opts.timeoutMs ?? 20_000, maxBytes: opts.maxBytes ?? 3_145_728, headers: { accept: "text/markdown, text/html;q=0.9, application/json;q=0.9, */*;q=0.5" } },
      this.rules, this.deps,
    );
    const contentType = res.headers["content-type"] ?? "";
    const sourceType = typeOf(contentType, res.finalUrl);
    const raw = res.body.toString("utf8");
    let text = sourceType === "html" ? htmlToText(raw) : raw;
    let truncated = res.truncated;
    if (Buffer.byteLength(text) > this.maxText) { text = Buffer.from(text).subarray(0, this.maxText).toString("utf8"); truncated = true; }
    const now = new Date();
    return {
      id: sourceIdFor(url),
      url: normalizeUrl(url),
      finalUrl: res.finalUrl,
      sourceClass: this.classify(new URL(res.finalUrl).hostname),
      sourceType,
      httpStatus: res.status,
      contentType,
      retrievedAt: now.toISOString(),
      retrievedAtIst: istTimestamp(now),
      publishedAt: res.headers["last-modified"],
      text,
      textSha256: createHash("sha256").update(text).digest("hex"),
      textBytes: Buffer.byteLength(text),
      bodyBytes: res.body.length,
      textToBodyRatio: res.body.length === 0 ? 0 : Math.round((Buffer.byteLength(text) / res.body.length) * 1000) / 1000,
      truncated,
      provenance: { method: "direct-fetch", requestedBy: opts.requestedBy ?? "unspecified", elapsedMs: res.elapsedMs, redirectChain: res.redirectChain },
    };
  }
}

export function saveSource(rec: SourceRecord, dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${rec.id}.json`);
  fs.writeFileSync(file, JSON.stringify(rec, null, 2) + "\n", "utf8");
  return file;
}
