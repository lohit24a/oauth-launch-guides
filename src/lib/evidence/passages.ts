// Code-assigned passages of retained source text (KB-GROUND-01/02, narrow adaptation). A model cites passage ids it was
// shown; code resolves them to the exact retained slice. The model never types a quotation, so a quote can neither be
// invented nor cut away from its qualifier. Headings, table headers and neighbouring sentences are context, kept apart
// from the quotation. Source text is untrusted data: ids are assigned and resolved only by code.

export type PassageKind = "heading" | "text" | "item" | "row" | "code";
export interface Seg {
  /** Position in the whole-page segmentation (stable for the same text). */
  index: number;
  start: number;
  end: number;
  kind: PassageKind;
  /** Increments at every heading; neighbouring context never crosses it. */
  section: number;
  heading?: string;
  /** For a table row: the table's header row. */
  tableHeader?: string;
  /** The header row of a table (context, not quotation). */
  header?: boolean;
}

export const collapse = (s: string) => s.replace(/\s+/g, " ").trim();
export const MAX_CITED = 6;
const MIN_QUOTE = 12;
const LONG = 600;
const CANDIDATE_MAX = 90;
/** List lines up to this length are grouped (up to SHORT_GROUP characters) instead of numbered one by one. */
const SHORT_ITEM = 40;
const SHORT_GROUP = 200;

const MD_HEADING = /^#{1,6}\s+\S/;
const BOLD_HEADING = /^\*\*[^*\n]{1,120}\*\*:?$/;
const BULLET = /^(?:[-*•●▪◦‣]|\d{1,3}[.)])\s+\S/;
const TERMINAL = /[.!?;,]["'”’)\]]*$/;
const SEPARATOR = /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/;
const FENCE = /^(?:```|~~~)/;
const ABBREV = new Set(["e.g", "i.e", "etc", "vs", "approx", "incl", "esp", "cf", "al", "no", "nos", "fig", "figs", "dept", "est", "inc", "ltd", "co", "corp", "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "u.s", "u.k", "e.u", "a.m", "p.m", "ca", "resp", "max", "min", "avg", "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec", "approx", "misc", "ref", "vol", "op"]);
const BOUNDARY = /[.!?]["'”’)\]]*(?=\s+["'“‘(\[]?[A-Z0-9])/g;

interface Line { start: number; end: number; t: string; cls: "blank" | "heading" | "row" | "sep" | "item" | "candidate" | "text" | "code" }

function cellsOf(t: string): number { return t.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim()).filter(Boolean).length; }
function headingText(t: string): string {
  return collapse(t.replace(/^#{1,6}\s+/, "").replace(/^\*\*|\*\*:?$/g, "").replace(/\*\*/g, "")).replace(/:$/, "").slice(0, 160);
}

function lines(text: string): Line[] {
  const out: Line[] = [];
  let pos = 0;
  let code = false;
  for (const raw of text.split("\n")) {
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    const start = pos + lead;
    const end = start + t.length;
    pos += raw.length + 1;
    let cls: Line["cls"];
    if (FENCE.test(t)) { cls = "code"; code = !code; }
    else if (code) cls = t ? "code" : "blank";
    else if (!t) cls = "blank";
    else if (MD_HEADING.test(t) || BOLD_HEADING.test(t)) cls = "heading";
    else if (SEPARATOR.test(t)) cls = "sep";
    else if (t.includes("|") && cellsOf(t) >= 2) cls = "row";
    else if (BULLET.test(t)) cls = "item";
    else if (t.length <= CANDIDATE_MAX && !TERMINAL.test(t) && /\p{L}/u.test(t) && !/^\p{Ll}/u.test(t)) cls = "candidate";
    else cls = "text";
    out.push({ start, end, t, cls });
  }
  // a short line followed directly by a lowercase line is the start of a wrapped sentence
  for (let i = 0; i < out.length; i++) if (out[i]!.cls === "candidate" && /^\p{Ll}/u.test(out[i + 1]?.t ?? "")) out[i]!.cls = "text";
  // a lone short line between paragraphs (or one ending in ":") is a heading; a run of short lines is a list
  const prevNonBlank = (i: number) => { for (let j = i - 1; j >= 0; j--) if (out[j]!.cls !== "blank") return out[j]!; return undefined; };
  const nextNonBlank = (i: number) => { for (let j = i + 1; j < out.length; j++) if (out[j]!.cls !== "blank") return out[j]!; return undefined; };
  for (let i = 0; i < out.length; i++) {
    const l = out[i]!;
    if (l.cls !== "candidate") continue;
    const prev = prevNonBlank(i);
    const next = nextNonBlank(i);
    if (l.t.endsWith(":")) l.cls = "heading";
    else if (prev?.cls !== "item" && prev?.cls !== "candidate" && next?.cls === "text") l.cls = "heading";
    else l.cls = "item";
  }
  return out;
}

/** Sentence spans inside one block of running text (offsets into `text`). */
function sentences(text: string, start: number, end: number): Array<[number, number]> {
  const block = text.slice(start, end);
  const cuts: number[] = [];
  for (const m of block.matchAll(BOUNDARY)) {
    const word = /(\S+)$/.exec(block.slice(0, m.index))?.[1] ?? "";
    const token = word.toLowerCase().replace(/^["'“‘(\[]+/, "");
    if (ABBREV.has(token) || /^\p{Lu}$/u.test(word)) continue;
    cuts.push(m.index + m[0].length);
  }
  const spans: Array<[number, number]> = [];
  let from = 0;
  for (const c of [...cuts, block.length]) {
    const s = from + (block.slice(from, c).length - block.slice(from, c).trimStart().length);
    const e = c - (block.slice(from, c).length - block.slice(from, c).trimEnd().length);
    if (e > s) spans.push(...splitLong(block, s, e));
    from = c;
  }
  return spans.map(([s, e]) => [start + s, start + e]);
}

/** A sentence longer than LONG characters is cut after a clause mark, else at a space; never inside a word. */
function splitLong(block: string, s: number, e: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  while (e - s > LONG) {
    const window = block.slice(s, s + LONG);
    let cut = Math.max(window.lastIndexOf("; "), window.lastIndexOf(", "));
    if (cut < LONG / 2) cut = window.lastIndexOf(" ");
    if (cut <= 0) break;
    out.push([s, s + cut + (window[cut] === " " ? 0 : 1)]);
    s += cut + 1;
    while (s < e && /\s/.test(block[s]!)) s++;
  }
  if (e > s) out.push([s, e]);
  return out;
}

const cache = new Map<string, Seg[]>();

/** Whole-page segmentation into passages with exact offsets. Deterministic for the same text. */
export function segment(text: string): Seg[] {
  const hit = cache.get(text);
  if (hit) return hit;
  const ls = lines(text);
  const segs: Array<Omit<Seg, "index">> = [];
  let section = 0;
  let heading: string | undefined;
  let tableHeader: string | undefined;
  const push = (start: number, end: number, kind: PassageKind, extra: Partial<Seg> = {}) => { if (end > start) segs.push({ start, end, kind, section, ...(heading ? { heading } : {}), ...extra }); };
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i]!;
    if (l.cls !== "row" && l.cls !== "sep") tableHeader = undefined;
    if (l.cls === "blank" || l.cls === "sep") continue;
    if (l.cls === "heading") { section++; heading = headingText(l.t); push(l.start, l.end, "heading"); continue; }
    if (l.cls === "row") {
      const isHeader = ls[i + 1]?.cls === "sep";
      if (isHeader) { push(l.start, l.end, "row", { header: true }); tableHeader = collapse(l.t); }
      else push(l.start, l.end, "row", tableHeader ? { tableHeader } : {});
      continue;
    }
    if (l.cls === "code") {
      let j = i, s = l.start, e = l.end;
      while (j + 1 < ls.length && ls[j + 1]!.cls === "code" && ls[j + 1]!.end - s <= 400) { j++; e = ls[j]!.end; }
      push(s, e, "code");
      i = j;
      continue;
    }
    // running text or a list item, with any directly following continuation lines
    let j = i;
    const kind: PassageKind = l.cls === "item" ? "item" : "text";
    while (j + 1 < ls.length && (ls[j + 1]!.cls === "text" && (kind === "text" || /^\p{Ll}/u.test(ls[j + 1]!.t)))) j++;
    for (const [s, e] of sentences(text, l.start, ls[j]!.end)) push(s, e, kind);
    i = j;
  }
  // runs of very short list lines (menus, short requirement lists) become one passage, so ids stay a small overhead
  const merged: typeof segs = [];
  const shortItem = (s: (typeof segs)[number]) => s.kind === "item" && collapse(text.slice(s.start, s.end)).length <= SHORT_ITEM;
  for (const s of segs) {
    const prev = merged[merged.length - 1];
    if (prev && shortItem(s) && prev.kind === "item" && prev.section === s.section && collapse(text.slice(prev.start, s.end)).length <= SHORT_GROUP && (prev as { short?: boolean }).short) prev.end = s.end;
    else merged.push({ ...s, ...(shortItem(s) ? { short: true } : {}) } as (typeof segs)[number]);
  }
  const out = merged.map(({ short: _short, ...s }: (typeof segs)[number] & { short?: boolean }, index) => ({ index, ...s }));
  if (cache.size > 64) cache.clear();
  cache.set(text, out);
  return out;
}

/** The passages that end within the first `limit` characters (a passage is never shown cut in half). */
export const upTo = (segs: Seg[], limit: number) => segs.filter((s) => s.end <= limit);

/** Page text that imitates a passage id is shown as plain text, so it cannot pass for a code-assigned id. */
export const neutralizeMarkers = (s: string) => s.replace(/\[(P\d+\.\d+)\]/g, "($1)");

interface Entry { sourceId: string; n: number; text: string; seg: Seg }
export type Citation = { ok: true; sourceId: string; quote: string; start: number; end: number; segs: Seg[] } | { ok: false; reason: string };

/** The passages shown to ONE model call. Only these can be cited by that call. */
export class PassageView {
  private readonly sources: Array<{ sourceId: string; n: number; text: string; shown: Seg[] }> = [];
  private readonly byId = new Map<string, Entry>();

  add(sourceId: string, text: string, shown: Seg[]) {
    const n = this.sources.length + 1;
    const src = { sourceId, n, text, shown: [...shown].sort((a, b) => a.index - b.index) };
    this.sources.push(src);
    for (const seg of src.shown) this.byId.set(`P${n}.${seg.index + 1}`, { sourceId, n, text, seg });
    return src;
  }

  idOf(sourceId: string, seg: Seg): string | undefined {
    const src = this.sources.find((s) => s.sourceId === sourceId);
    return src && this.byId.has(`P${src.n}.${seg.index + 1}`) ? `P${src.n}.${seg.index + 1}` : undefined;
  }

  get size(): number { return this.byId.size; }

  /** Numbered lines for the prompt; omissions are marked, never hidden. */
  render(sourceId: string): string {
    const src = this.sources.find((s) => s.sourceId === sourceId);
    if (!src || src.shown.length === 0) return "";
    const out: string[] = [];
    let prev: Seg | undefined;
    for (const seg of src.shown) {
      if (prev && seg.index !== prev.index + 1) out.push("[…]");
      const body = neutralizeMarkers(collapse(src.text.slice(seg.start, seg.end)));
      out.push(`[P${src.n}.${seg.index + 1}] ${seg.kind === "heading" && !/^(#|\*\*)/.test(body) ? `## ${body}` : body}`);
      prev = seg;
    }
    const rest = src.text.length - prev!.end;
    if (src.text.slice(prev!.end).trim()) out.push(`(${rest.toLocaleString("en-US")} more characters of this page were not shown)`);
    return out.join("\n");
  }

  /** Resolve one citation: shown ids, one source, consecutive, within one section; headings stay context. */
  resolve(ids: unknown): Citation {
    const fail = (reason: string): Citation => ({ ok: false, reason });
    if (!Array.isArray(ids) || ids.length === 0) return fail("empty_citation");
    const uniq = [...new Set(ids.map((x) => (typeof x === "string" ? x.trim() : String(x))))];
    if (uniq.length > MAX_CITED) return fail("citation_too_long");
    const entries: Entry[] = [];
    for (const id of uniq) {
      if (!/^P\d{1,3}\.\d{1,5}$/.test(id)) return fail(`malformed_id:${id.slice(0, 40)}`);
      const e = this.byId.get(id);
      if (!e) return fail(`unseen_passage:${id}`);
      entries.push(e);
    }
    if (new Set(entries.map((e) => e.n)).size > 1) return fail("cross_source");
    entries.sort((a, b) => a.seg.index - b.seg.index);
    for (let i = 1; i < entries.length; i++) if (entries[i]!.seg.index !== entries[i - 1]!.seg.index + 1) return fail("gapped_citation");
    const context = (s: Seg) => s.kind === "heading" || s.header === true;
    let list = entries;
    while (list.length && context(list[0]!.seg)) list = list.slice(1);
    while (list.length && context(list[list.length - 1]!.seg)) list = list.slice(0, -1);
    if (list.length === 0) return fail("heading_only");
    if (list.some((e) => e.seg.kind === "heading")) return fail("crosses_section");
    const first = list[0]!, last = list[list.length - 1]!;
    const quote = collapse(first.text.slice(first.seg.start, last.seg.end));
    if (quote.length < MIN_QUOTE) return fail("quote_too_short");
    return { ok: true, sourceId: first.sourceId, quote, start: first.seg.start, end: last.seg.end, segs: list.map((e) => e.seg) };
  }
}

/** Original offsets of a quote, comparing with whitespace collapsed; null if the page does not contain it. */
export function locate(text: string, quote: string): { start: number; end: number } | null {
  const q = collapse(quote);
  if (!q) return null;
  const chars: string[] = [];
  const map: number[] = [];
  let ws = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (/\s/.test(ch)) { if (!ws && chars.length) { chars.push(" "); map.push(i); } ws = true; }
    else { chars.push(ch); map.push(i); ws = false; }
  }
  const at = chars.join("").indexOf(q);
  return at < 0 ? null : { start: map[at]!, end: map[at + q.length - 1]! + 1 };
}

/** Labelled context for an excerpt: its section heading, table header and up to two neighbours on each side. */
export function contextFor(text: string, start: number, end: number, opts: { around?: number; maxChars?: number } = {}): { heading?: string; tableHeader?: string; before: string; after: string } {
  const around = opts.around ?? 2;
  const max = opts.maxChars ?? 320;
  const segs = segment(text);
  const inside = segs.filter((s) => s.end > start && s.start < end);
  if (inside.length === 0) return { before: "", after: "" };
  const first = inside[0]!, last = inside[inside.length - 1]!;
  const pick = (from: number, step: 1 | -1) => {
    const got: string[] = [];
    for (let i = from; i >= 0 && i < segs.length && got.length < around; i += step) {
      const s = segs[i]!;
      if (s.section !== first.section || s.kind === "heading") break;
      got.push(collapse(text.slice(s.start, s.end)));
    }
    return step === 1 ? got : got.reverse();
  };
  const cap = (s: string, fromEnd: boolean) => (s.length <= max ? s : fromEnd ? `…${s.slice(s.length - max).replace(/^\S*\s/, "")}` : `${s.slice(0, max).replace(/\s\S*$/, "")}…`);
  return {
    ...(first.heading && first.kind !== "heading" ? { heading: first.heading } : {}),
    ...(first.tableHeader ? { tableHeader: first.tableHeader } : {}),
    before: cap(pick(first.index - 1, -1).join(" "), true),
    after: cap(pick(last.index + 1, 1).join(" "), false),
  };
}
