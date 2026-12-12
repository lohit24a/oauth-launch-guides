// Per-run source store: stable source IDs, retained text, provenance, de-duplication (including redirect aliases
// and cached failures), identity-scoped classification, link extraction and retention metadata.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DISCOVERY_RULES, type LaneRules } from "../net/policy.ts";
import { defaultDeps, transportFetch, type TransportDeps, type TransportResult } from "../net/transport.ts";
import { LimitError } from "../net/governor.ts";
import { istTimestamp } from "../evidence/sanitize.ts";
import { classifySource, normalizeHost, type Classification, type IdentityScope } from "./classify.ts";
import { cutKeepingScheme } from "./specSections.ts";
import { extractPdfText, looksLikePdf, PDF_MAX_BYTES, type PdfOptions } from "./pdf.ts";

export type SourceType = "html" | "json" | "markdown" | "text" | "other";

export interface SourceRecord {
  id: string;
  url: string;
  finalUrl: string;
  /** Other normalized URLs that resolve to this same retained text (e.g. the redirect target). */
  aliases: string[];
  classification: Classification;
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
  links: string[];
  /** HTML link text by URL, used only to rank which links to follow. */
  anchors?: Record<string, string>;
  pageMeta: PageMeta;
  retention: { purpose: "verification"; republish: "review-required"; restricted: boolean };
  provenance: {
    method: "direct-fetch"; requestedBy: string; elapsedMs: number; redirectChain: string[];
    /** The page whose frame this one is: its text was read from this address, not from the outer page. */
    framedBy?: string;
    /** For a PDF: how much of it was read, or why it was not. */
    pdf?: { pagesRead?: number; totalPages?: number; failed?: string };
    /** Other requested addresses that redirected to this same readable page with identical text, each with its own hops. */
    redirectAliases?: Array<{ url: string; redirectChain: string[]; requestedBy: string }>;
    /** What happened to a page that arrived as an empty shell: recovered (how), failed (why) or skipped (why). */
    recovery?: SourceRecovery;
  };
}

export interface SourceRecovery {
  method?: "embedded_page_data" | "rendered_reader";
  /** The transport that produced the text (never the authority: the record keeps the official URL). */
  via?: string;
  shellBodyBytes?: number;
  shellTextBytes?: number;
  failed?: string;
  /** The status the direct request got, when a rendered copy replaced a refusal. */
  originalStatus?: number;
  skipped?: string;
}
/** What the store knows about a page when it asks whether the page can be recovered. */
export interface RecoverDraft { requested: string; finalUrl: string; requestedBy: string; classification: Classification; raw: string; text: string; bodyBytes: number; /** False for a page with some text of its own around a frame: only the frame is worth reading. */ shell: boolean; /** The server answered 403 without asking for credentials or for a pause. */ refused?: boolean }
export type RecoverResult =
  | { kind: "recovered"; text: string; method: NonNullable<SourceRecovery["method"]>; via: string; title?: string; links: string[] }
  | { kind: "failed"; method?: SourceRecovery["method"]; reason: string }
  | { kind: "skipped"; reason: string };

/** A page that arrived as an empty JavaScript shell: almost no text from a sizeable HTML body. */
export function isShell(r: Pick<SourceRecord, "sourceType" | "textBytes" | "bodyBytes" | "textToBodyRatio">): boolean {
  return r.sourceType === "html" && r.textBytes < 300 && (r.bodyBytes > 3000 || (r.bodyBytes > 400 && r.textToBodyRatio < 0.1));
}

export function normalizeUrl(u: string): string {
  const x = new URL(u);
  x.hash = "";
  return x.toString();
}
export function sourceIdFor(u: string): string {
  return "src_" + createHash("sha256").update(normalizeUrl(u)).digest("hex").slice(0, 12);
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", bull: "•", middot: "·",
  mdash: "—", ndash: "–", hellip: "…", times: "×", divide: "÷", plusmn: "±", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  laquo: "«", raquo: "»", larr: "←", rarr: "→", copy: "©", reg: "®", trade: "™", deg: "°", sect: "§", para: "¶",
  euro: "€", pound: "£", yen: "¥", cent: "¢", frac12: "½", check: "✓", shy: "", zwj: "", zwnj: "",
};
/** One pass, so "&amp;lt;" stays the text "&lt;". A number that is not a character, or an unknown name, is left as written. */
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,8});/gi, (whole, body: string) => {
    if (body[0] !== "#") return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
    const n = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : Number(body.slice(1));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : whole;
  });
}

const HIDDEN_EMAIL = /<(a|span)\b[^<>]*\bdata-cfemail\s*=\s*["']([0-9a-f]{4,512})["'][^<>]*>[\s\S]{0,200}?<\/\1>/gi;
/** Cloudflare's e-mail hiding (first byte is the key). Only a result that is a plain address replaces the placeholder. */
function revealEmails(html: string): string {
  return html.replace(HIDDEN_EMAIL, (whole, _tag: string, hex: string) => {
    const bytes = Buffer.from(hex, "hex");
    const address = Buffer.from(bytes.subarray(1).map((b) => b ^ bytes[0]!)).toString("utf8");
    return /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/.test(address) ? address : whole;
  });
}

const UNSAFE = /<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi;
const COMMENT = /<!--[\s\S]*?-->/g;
const ENCODED_PIPE = /&(?:#0*124|#x0*7c|vert|verbar);/i;

/**
 * Simple HTML tables become Markdown pipe rows with a separator, so a permission or limit table keeps its columns: the
 * passage segmenter reads each row with its header and the scope reader finds the scopes. Only a table whose first row is
 * all <th> cells, with at least two columns, every row as wide, no merged cells, no nested table and no "|" in a cell; any
 * other table is returned untouched for the existing extraction. Cell text keeps only its words (inner tags become
 * spaces); entities are left as they are, for the caller to decode as before. Callers run it on markup whose unsafe
 * content (scripts, styles, templates, comments) was already removed.
 */
export function htmlTablesToPipes(html: string): string {
  return html.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (table) => {
    if (/\b(?:rowspan|colspan)\s*=/i.test(table) || (table.match(/<table\b/gi) ?? []).length !== 1) return table;
    const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => {
      const cells = [...m[1]!.matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)];
      return { header: cells.length > 0 && cells.every((c) => c[1]!.toLowerCase() === "th"), values: cells.map((c) => c[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()) };
    });
    if (!rows.length || !rows[0]!.header) return table;
    const width = rows[0]!.values.length;
    if (width < 2 || rows.some((r) => r.values.length !== width || r.values.some((v) => v.includes("|") || ENCODED_PIPE.test(v)))) return table;
    const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
    return ["", line(rows[0]!.values), line(Array<string>(width).fill("---")), ...rows.slice(1).map((r) => line(r.values)), ""].join("\n");
  });
}

/**
 * An HTML table embedded in Markdown (outside code fences) gets the same treatment, after the same unsafe-content removal
 * inside that table; a table that cannot be converted is left exactly as it was. Nothing else in the Markdown changes.
 */
export function markdownHtmlTables(md: string): string {
  if (!/<table\b/i.test(md)) return md;
  return md.split(/(^(?:```|~~~)[^\n]*\n[\s\S]*?^(?:```|~~~)[^\n]*$)/m).map((part, i) => (i % 2 === 1 ? part : part.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (table) => {
    const clean = table.replace(UNSAFE, " ").replace(COMMENT, " ");
    const out = htmlTablesToPipes(clean);
    return out === clean ? table : out;
  }))).join("");
}

export function htmlToText(html: string): string {
  // unsafe content goes first; simple tables then become pipe rows before cell boundaries are flattened
  let t = htmlTablesToPipes(revealEmails(html.replace(UNSAFE, " ").replace(COMMENT, " ")))
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|br|ul|ol|table|pre)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  t = decodeEntities(t);
  return t.replace(/[ \t\f\v ]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export interface PageMeta { title?: string; siteName?: string; h1?: string; canonical?: string }

/** Brand-identifying metadata from raw HTML (used by identity verification). */
export function extractPageMeta(raw: string, type: SourceType): PageMeta {
  if (type !== "html") return {};
  const clean = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  const meta: PageMeta = {};
  const title = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (title) meta.title = clean(title[1]!);
  for (const tag of raw.match(/<meta\b[^>]*>/gi) ?? []) {
    if (/property\s*=\s*["']og:site_name["']/i.test(tag)) { const c = tag.match(/content\s*=\s*["']([^"']*)["']/i); if (c) meta.siteName = clean(c[1]!); }
  }
  for (const tag of raw.match(/<link\b[^>]*>/gi) ?? []) {
    if (/rel\s*=\s*["']canonical["']/i.test(tag)) { const h = tag.match(/href\s*=\s*["']([^"']*)["']/i); if (h) meta.canonical = h[1]!; }
  }
  const h1 = raw.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1) meta.h1 = clean(h1[1]!);
  return meta;
}

/** Absolute http(s) links, fragment-free, de-duplicated, capped. */
/** The text of each HTML link, by absolute URL (first text wins, trimmed). Used only to rank which links to follow. */
export function anchorTexts(raw: string, base: URL): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of raw.matchAll(/<a\b[^<>]*?href\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')[^<>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    let u: URL;
    try { u = new URL((m[1] ?? m[2] ?? "").trim(), base); } catch { continue; }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue;
    u.hash = "";
    const text = m[3]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    if (text) out[u.toString()] ??= text;
  }
  return out;
}

export function extractLinks(raw: string, base: URL, type: SourceType, cap = Number.POSITIVE_INFINITY): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (candidate: string) => {
    if (out.length >= cap) return;
    let u: URL;
    try { u = new URL(candidate.trim(), base); } catch { return; }
    if (u.protocol !== "http:" && u.protocol !== "https:") return;
    u.hash = "";
    const s = u.toString();
    if (!seen.has(s)) { seen.add(s); out.push(s); }
  };
  if (type === "html") {
    for (const m of raw.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) { const h = m[1] ?? m[2] ?? ""; if (h && !h.startsWith("#")) push(h); }
  } else {
    for (const m of raw.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)) push(m[1]!);
    for (const m of raw.matchAll(/https?:\/\/[^\s<>"'`()\]]+/g)) push(m[0].replace(/[.,;:!?*]+$/, ""));
  }
  return out;
}

/**
 * The visible frame of the same site that holds a page's documentation, if it has one. Hidden and zero-size frames,
 * other origins and the page itself never qualify.
 */
export function contentFrame(raw: string, base: URL): string | null {
  for (const m of raw.replace(UNSAFE, " ").replace(COMMENT, " ").matchAll(/<iframe\b([^<>]*)>/gi)) {
    const attrs = m[1]!;
    if (/(?:^|\s)hidden(?=\s|=|\/|$)|display\s*:\s*none|visibility\s*:\s*hidden|\s(?:width|height)\s*=\s*["']?[01](?:px)?["'\s/]/i.test(`${attrs} `)) continue;
    const src = attrs.match(/(?:^|\s)src\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (!src) continue;
    let u: URL;
    try { u = new URL(decodeEntities((src[1] ?? src[2] ?? "").trim()), base); } catch { continue; }
    u.hash = "";
    const self = new URL(base);
    self.hash = "";
    if (u.origin !== self.origin || (u.protocol !== "https:" && u.protocol !== "http:") || u.toString() === self.toString()) continue;
    return u.toString();
  }
  return null;
}
/** A refusal that asks for credentials or a pause is a real restriction, never read another way. */
const ASKS_TO_SIGN_IN_OR_WAIT = /\b(?:too many requests|rate limit(?:ed| exceeded)|(?:sign|log) ?in to (?:continue|view|access)|please (?:sign|log) ?in|authentication (?:is )?required)\b/i;
function restricted(headers: Record<string, unknown>, text: string): boolean {
  return !!headers["www-authenticate"] || !!headers["retry-after"] || headers["x-ratelimit-remaining"] === "0" || headers["ratelimit-remaining"] === "0" || ASKS_TO_SIGN_IN_OR_WAIT.test(text);
}

/** A page with this little text of its own and a content frame is a wrapper around that frame. */
const FRAME_WRAPPER_TEXT_BYTES = 2048;

function typeOf(contentType: string, url: string): SourceType {
  const ct = contentType.toLowerCase();
  if (ct.includes("json")) return "json";
  if (ct.includes("html")) return "html";
  if (ct.includes("markdown") || /\.md($|\?)/i.test(url)) return "markdown";
  if (ct.startsWith("text/")) return "text";
  return "other";
}

export interface FetcherOpts { timeoutMs?: number; maxBytes?: number; headers?: Record<string, string> }
export type Fetcher = (url: string, opts: FetcherOpts) => Promise<TransportResult>;

export interface StoreOptions {
  /** Transport for stand-alone use (Phase 1 style). Ignored when `fetcher` is given. */
  rules?: LaneRules;
  deps?: TransportDeps;
  /** Governed network path for research runs (RunGovernor.fetch). */
  fetcher?: Fetcher;
  scope?: IdentityScope | null;
  classify?: (finalUrl: URL, requestedUrl: URL) => Classification;
  restrictedHosts?: string[];
  maxTextBytes?: number;
  maxSources?: number;
  maxTotalChars?: number;
  /** Asked once for a page that arrived as an empty HTML shell (never for a recovery's own request). */
  recover?: (d: RecoverDraft) => Promise<RecoverResult>;
  /** The run's cancellation and time left, for reading PDFs. */
  pdf?: PdfOptions;
}
/** `recover: false` marks a request made BY a recovery: it is never itself recovered (no recursion). */
export interface FetchOpts { requestedBy?: string; timeoutMs?: number; maxBytes?: number; recover?: boolean; framedBy?: string }

const PAGE_MAX_BYTES = 2 * 1024 * 1024;
const ACCEPT = "text/markdown, text/html;q=0.9, application/json;q=0.9, */*;q=0.5";

export class SourceStore {
  readonly stats = { networkCalls: 0, dedupHits: 0 };
  private readonly byUrl = new Map<string, Promise<SourceRecord>>();
  private readonly records = new Map<string, SourceRecord>();
  private readonly fetcher: Fetcher;
  private scope: IdentityScope | null;
  private readonly classifyFn?: (finalUrl: URL, requestedUrl: URL) => Classification;
  private readonly restricted: string[];
  private readonly maxText: number;
  private readonly maxSources: number;
  private readonly maxTotalChars: number;
  private readonly recover?: StoreOptions["recover"];
  private readonly pdfOptions: PdfOptions;
  /** One recovery per final page address, finished or still running: other addresses of that page share it. */
  private readonly recoveries = new Map<string, Promise<RecoverResult>>();
  private totalChars = 0;

  constructor(o: StoreOptions = {}) {
    const rules = o.rules ?? DISCOVERY_RULES;
    const deps = o.deps ?? defaultDeps;
    this.fetcher = o.fetcher ?? ((url, f) => transportFetch(url, { timeoutMs: f.timeoutMs ?? 20_000, maxBytes: f.maxBytes ?? 3_145_728, headers: f.headers }, rules, deps));
    this.scope = o.scope ?? null;
    this.classifyFn = o.classify;
    this.restricted = (o.restrictedHosts ?? []).map(normalizeHost);
    this.maxText = o.maxTextBytes ?? 400_000;
    this.maxSources = o.maxSources ?? Number.POSITIVE_INFINITY;
    this.maxTotalChars = o.maxTotalChars ?? Number.POSITIVE_INFINITY;
    this.recover = o.recover;
    this.pdfOptions = o.pdf ?? {};
  }

  /** Set the verified identity scope and re-classify everything retained so far (e.g. the homepage fetched before verification). */
  setScope(scope: IdentityScope | null) {
    this.scope = scope;
    for (const r of this.records.values()) r.classification = this.classifyFn ? this.classifyFn(new URL(r.finalUrl), new URL(r.url)) : classifySource(new URL(r.finalUrl), scope);
  }
  get(id: string): SourceRecord | undefined { return this.records.get(id); }
  /** True when this URL (or a redirect alias of it) was already requested in this run. */
  has(url: string): boolean { try { return this.byUrl.has(normalizeUrl(url)); } catch { return false; } }
  all(): SourceRecord[] { return [...this.records.values()]; }

  fetch(url: string, opts: FetchOpts = {}): Promise<SourceRecord> {
    const key = normalizeUrl(url);
    const existing = this.byUrl.get(key);
    if (existing) { this.stats.dedupHits++; return existing; }
    const p = this.doFetch(url, opts);
    this.byUrl.set(key, p);
    p.then((rec) => { const fk = normalizeUrl(rec.finalUrl); if (!this.byUrl.has(fk)) this.byUrl.set(fk, p); }, () => { /* failure stays cached under its own key */ });
    return p;
  }

  /** Fetch a page again, once, when what can be done with it has changed (its host became official after it arrived). */
  refetch(url: string, opts: FetchOpts = {}): Promise<SourceRecord> {
    this.byUrl.delete(normalizeUrl(url));
    return this.fetch(url, opts);
  }

  private async doFetch(url: string, opts: FetchOpts): Promise<SourceRecord> {
    if (this.stats.networkCalls >= this.maxSources) throw new LimitError("sources", `${this.maxSources}`);
    this.stats.networkCalls++;
    const requested = normalizeUrl(url);
    // English documentation when the site offers a choice; a page without it still arrives in its own language
    const maxBytes = opts.maxBytes ?? (/\.pdf$/i.test(new URL(requested).pathname) ? PDF_MAX_BYTES : undefined);
    const res = await this.fetcher(requested, { timeoutMs: opts.timeoutMs, maxBytes, headers: { accept: ACCEPT, "accept-language": "en" } });
    const finalUrl = new URL(res.finalUrl);
    const contentType = res.headers["content-type"] ?? "";
    let sourceType = typeOf(contentType, res.finalUrl);
    const isPdf = res.status === 200 && looksLikePdf(contentType, res.body);
    // an address ending .pdf is allowed more bytes; anything else it returns is cut to the ordinary page size
    const oversize = !isPdf && res.body.length > PAGE_MAX_BYTES;
    const raw = isPdf ? "" : (oversize ? res.body.subarray(0, PAGE_MAX_BYTES) : res.body).toString("utf8");
    let text = sourceType === "html" ? htmlToText(raw) : sourceType === "markdown" ? markdownHtmlTables(raw) : raw;
    let truncated = res.truncated || oversize;
    // a PDF is opened only from an official address and only whole; otherwise it has no text and supports nothing
    let pdf: SourceRecord["provenance"]["pdf"];
    if (isPdf) {
      const cls = this.classifyFn ? this.classifyFn(finalUrl, new URL(requested)) : classifySource(finalUrl, this.scope);
      const r = cls.class !== "official" ? { ok: false as const, reason: "not_official" } : res.truncated ? { ok: false as const, reason: "too_large" } : await extractPdfText(res.body, this.pdfOptions);
      sourceType = r.ok ? "text" : "other";
      text = r.ok ? r.text : "";
      pdf = r.ok ? { pagesRead: r.pagesRead, totalPages: r.totalPages } : { failed: r.reason };
      if (r.ok) truncated = r.pagesRead < r.totalPages;
    }
    // an empty JavaScript shell: the run may recover the official page's text (its own embedded data, or one rendered
    // read of this exact URL). A failure never fails the fetch: the shell record stays as before, with the reason.
    let recovery: SourceRecovery | undefined;
    let extraLinks: string[] = [];
    let renderedTitle: string | undefined;
    let status = res.status;
    const textBytes0 = Buffer.byteLength(text);
    const shell = res.status === 200 && sourceType === "html" && (isShell({ sourceType, textBytes: textBytes0, bodyBytes: res.body.length, textToBodyRatio: res.body.length ? textBytes0 / res.body.length : 0 }) || text.trim() === "");
    const wrapper = !shell && res.status === 200 && sourceType === "html" && textBytes0 < FRAME_WRAPPER_TEXT_BYTES && contentFrame(raw, finalUrl) !== null;
    const refused = res.status === 403 && sourceType === "html" && !restricted(res.headers, text);
    /** A rendered copy of a refused page: nothing of the refusal page is kept. */
    let replaced = false;
    // a refusal that asks for credentials or a pause is recorded, so nothing asks for that page again
    if (res.status === 403 && sourceType === "html" && !refused) recovery = { skipped: "access_restricted" };
    if ((shell || wrapper || refused) && this.recover && opts.recover !== false) {
      const draft: RecoverDraft = { requested, finalUrl: normalizeUrl(res.finalUrl), requestedBy: opts.requestedBy ?? "unspecified", classification: this.classifyFn ? this.classifyFn(new URL(res.finalUrl), new URL(requested)) : classifySource(new URL(res.finalUrl), this.scope), raw, text, bodyBytes: res.body.length, shell, ...(refused ? { refused } : {}) };
      // another address of the same page (a redirect) shares that page's recovery, even while it is still running,
      // so one document is never rendered twice; it then becomes an alias of the recovered record below
      const pageKey = normalizeUrl(res.finalUrl);
      const recover = this.recover;
      const attempt = () => (async (): Promise<RecoverResult> => { try { return await recover(draft); } catch { return { kind: "failed", reason: "recovery_error" }; } })();
      let r: RecoverResult;
      for (;;) {
        const prior = this.recoveries.get(pageKey);
        // nothing tried this page yet, or the latest try was skipped for its requester's reason and no other address
        // has retried since: this address tries once. Otherwise it shares the latest try (done or still running).
        if (prior) {
          const pr = await prior;
          if (pr.kind !== "skipped") { r = pr; break; }
          if (this.recoveries.get(pageKey) !== prior) continue;
        }
        const own = attempt();
        this.recoveries.set(pageKey, own);
        r = await own;
        break;
      }
      const base = { shellBodyBytes: res.body.length, shellTextBytes: textBytes0 };
      if (r.kind === "recovered") {
        text = r.text; sourceType = "markdown"; extraLinks = r.links; renderedTitle = r.title;
        if (r.method === "rendered_reader") truncated = false; // the reader returned the whole page (a cut reply fails)
        replaced = refused;
        if (replaced) status = 200; // the rendered copy passed its checks
        recovery = { method: r.method, via: r.via, ...base, ...(replaced ? { originalStatus: res.status } : {}) };
      } else recovery = r.kind === "failed" ? { ...(r.method ? { method: r.method } : {}), failed: r.reason, ...base } : { skipped: r.reason, ...base };
    }
    // Another address that redirected to a page already retained, readable and byte-for-byte identical, with the same
    // classification: recorded as an alias of that record (its own redirect hops kept) instead of a second copy. The
    // request itself was needed to learn the redirect, so it stays counted. Anything else is retained as before.
    const finalKey = normalizeUrl(res.finalUrl);
    if (finalKey !== requested && status === 200 && !truncated) {
      const sha = createHash("sha256").update(text).digest("hex");
      const cls = this.classifyFn ? this.classifyFn(finalUrl, new URL(requested)) : classifySource(finalUrl, this.scope);
      const same = [...this.records.values()].find((e) => normalizeUrl(e.finalUrl) === finalKey && e.httpStatus === 200 && !e.truncated && !isShell(e)
        && e.textSha256 === sha && e.sourceType === sourceType && e.classification.class === cls.class && e.classification.basis === cls.basis && e.provenance.method === "direct-fetch");
      if (same) {
        if (!same.aliases.includes(requested)) same.aliases.push(requested);
        (same.provenance.redirectAliases ??= []).push({ url: requested, redirectChain: res.redirectChain, requestedBy: opts.requestedBy ?? "unspecified" });
        return same;
      }
    }
    const remaining = this.maxTotalChars - this.totalChars;
    if (remaining < 1000) throw new LimitError("retained_chars", `${this.maxTotalChars}`);
    // one cut to whichever cap is tighter (characters never exceed bytes), keeping an API description's security scheme
    const cap = Math.min(this.maxText, remaining);
    if (Buffer.byteLength(text) > cap) { text = cutKeepingScheme(text, cap); truncated = true; }
    this.totalChars += text.length;
    const now = new Date();
    const host = normalizeHost(finalUrl.hostname);
    const final = normalizeUrl(res.finalUrl);
    const rec: SourceRecord = {
      id: sourceIdFor(requested),
      url: requested,
      finalUrl: res.finalUrl,
      aliases: final !== requested ? [final] : [],
      classification: this.classifyFn ? this.classifyFn(finalUrl, new URL(requested)) : classifySource(finalUrl, this.scope),
      sourceType,
      httpStatus: status,
      contentType,
      retrievedAt: now.toISOString(),
      retrievedAtIst: istTimestamp(now),
      publishedAt: replaced ? undefined : res.headers["last-modified"],
      text,
      textSha256: createHash("sha256").update(text).digest("hex"),
      textBytes: Buffer.byteLength(text),
      bodyBytes: res.body.length,
      textToBodyRatio: res.body.length === 0 ? 0 : Math.round((Buffer.byteLength(text) / res.body.length) * 1000) / 1000,
      truncated,
      links: replaced ? [...new Set(extraLinks)] : recovery?.method && !recovery.failed ? [...new Set([...extractLinks(raw, finalUrl, "html"), ...extraLinks])] : extractLinks(isPdf ? text : raw, finalUrl, sourceType),
      pageMeta: replaced ? (renderedTitle ? { title: renderedTitle } : {}) : recovery?.method && !recovery.failed ? { ...extractPageMeta(raw, "html"), ...(renderedTitle ? { title: renderedTitle } : {}) } : extractPageMeta(raw, sourceType),
      ...(sourceType === "html" ? { anchors: anchorTexts(raw, finalUrl) } : {}),
      retention: { purpose: "verification", republish: "review-required", restricted: this.restricted.some((r) => host === r || host.endsWith("." + r)) },
      provenance: { method: "direct-fetch", requestedBy: opts.requestedBy ?? "unspecified", elapsedMs: res.elapsedMs, redirectChain: res.redirectChain, ...(recovery ? { recovery } : {}), ...(opts.framedBy ? { framedBy: opts.framedBy } : {}), ...(pdf ? { pdf } : {}) },
    };
    this.records.set(rec.id, rec);
    return rec;
  }
}

export function saveSource(rec: SourceRecord, dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${rec.id}.json`);
  fs.writeFileSync(file, JSON.stringify(rec, null, 2) + "\n", "utf8");
  return file;
}
