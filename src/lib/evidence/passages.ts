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

/**
 * Exactly what a call is shown for source number `n`: numbered passages in page order, omissions marked, never hidden.
 * A heading is context: it is shown without an id, so a call cannot cite a heading as if it stated something.
 */
export function renderPassages(n: number, text: string, shown: readonly Seg[]): string {
  if (shown.length === 0) return "";
  const out: string[] = [];
  let prev: Seg | undefined;
  for (const seg of shown) {
    if (prev && seg.index !== prev.index + 1) out.push("[…]");
    const body = neutralizeMarkers(collapse(text.slice(seg.start, seg.end)));
    out.push(seg.kind === "heading" ? (/^(#|\*\*)/.test(body) ? body : `## ${body}`) : `[P${n}.${seg.index + 1}] ${body}`);
    prev = seg;
  }
  const rest = text.length - prev!.end;
  if (text.slice(prev!.end).trim()) out.push(`(${rest.toLocaleString("en-US")} more characters of this page were not shown)`);
  return out.join("\n");
}

// Words that state rules: obligations, approvals, distribution, administrators, limits, scopes and fees (counted, capped).
const RULE_TERMS = /\b(?:approv\w*|review\w*|verif\w*|certif\w*|submi\w*|eligib\w*|admin\w*|install\w*|distribut\w*|publish\w*|marketplace|listing|quotas?|rate limits?|scopes?|permissions?|credentials?|partners?|must|required?|unless|except|only|optional|fees?|paid|restrict\w*|sandbox\w*|grants?|endpoints?|tokens?|redirect\w*|refresh\w*|expir\w*|retry|throttl\w*)\b/gi;
const DURATION = /\b\d+(?:\s*(?:-|–|to)\s*\d+)?\s+(?:business\s+|working\s+)?(?:minutes?|hours?|days?|weeks?|months?)\b/i;
/** The opening of a long page (title, overview) is always shown, up to this many characters. */
const HEAD = 2000;

/**
 * The passages one call shows of one page, within `limit` characters of the ACTUAL serialized text (ids, heading
 * markup, `[…]` separators and the closing note, as renderPassages writes them for source number `n`). The whole page is
 * shown only when that fits. Otherwise: the opening, then the passages that state rules anywhere on the page (best first),
 * each with its neighbours in the same section, its section heading and, for a table row, the table's header row, so a
 * "must" keeps its subject and qualifier. Offsets stay exact; a citation can never span an omission (PassageView.resolve).
 * Ideas from meet987654/OAuth-Runway lib/agent/discover.ts (rule lines with a neighbour each side, from the whole page) and
 * Dev-31/permission-slip lib/trim.js (paragraph scoring with a duration bonus), reimplemented; the effect of a head-only
 * cut was measured by swethankreddy/greenlight-oauth-guides' long-page evaluation.
 */
export function selectPassages(segs: Seg[], text: string, limit: number, n = 1): Seg[] {
  const keep = new Set<number>();
  const size = () => renderPassages(n, text, segs.filter((s) => keep.has(s.index))).length;
  for (const s of segs) keep.add(s.index);
  if (segs.length === 0 || size() <= limit) return segs;
  keep.clear();
  const tryAdd = (group: Seg[]): boolean => {
    const add = group.filter((s) => !keep.has(s.index));
    if (!add.length) return true;
    for (const s of add) keep.add(s.index);
    if (size() <= limit) return true;
    for (const s of add) keep.delete(s.index);
    return false;
  };
  const head = Math.min(HEAD, Math.floor(limit / 4));
  for (const s of segs) if (s.end > head || !tryAdd([s])) break;
  const headingOf = (s: Seg) => { for (let i = s.index - 1; i >= 0 && segs[i]!.section === s.section; i--) if (segs[i]!.kind === "heading") return segs[i]; return undefined; };
  const headerRowOf = (s: Seg) => { for (let i = s.index - 1; i >= 0 && segs[i]!.kind === "row"; i--) if (segs[i]!.header) return segs[i]; return undefined; };
  const ranked = segs.filter((s) => !keep.has(s.index) && s.kind !== "heading" && !s.header).flatMap((s) => {
    const t = text.slice(s.start, s.end);
    const words = (t.match(RULE_TERMS) ?? []).length;
    return words ? [{ s, score: Math.min(words, 6) + (DURATION.test(t) ? 3 : 0) }] : [];
  }).sort((a, b) => b.score - a.score || a.s.index - b.s.index);
  for (const { s } of ranked) {
    if (keep.has(s.index)) continue;
    const group = [s];
    for (const nb of [segs[s.index - 1], segs[s.index + 1]]) if (nb && nb.section === s.section && nb.kind !== "heading") group.push(nb);
    const heading = headingOf(s);
    if (heading) group.push(heading);
    const header = s.kind === "row" ? headerRowOf(s) : undefined;
    if (header) group.push(header);
    tryAdd(group);
  }
  return segs.filter((s) => keep.has(s.index));
}

interface Entry { sourceId: string; n: number; text: string; seg: Seg }
/** A failed citation names its reason and, once its ids are known to come from one source, that source (diagnostics only). */
export type Citation = { ok: true; sourceId: string; quote: string; start: number; end: number; segs: Seg[]; crossSection?: true } | { ok: false; reason: string; sourceId?: string };

/** Words that make a statement conditional: a cited passage holding one is never left out of a recovered quote. */
const CONDITION_WORDS = /\b(?:if|unless|only|when|except|provided)\b/i;
const contentWords = (t: string) => new Set(t.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);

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
    return src ? renderPassages(src.n, src.text, src.shown) : "";
  }

  /**
   * Resolve one citation: shown ids, one source, consecutive (headings between them do not break a run, since they have
   * no id to list). A run that crosses a heading is kept as ONE exact slice, heading included, and marked: such a quote
   * only supports a claim that passes the support check (validate.ts).
   */
  resolve(ids: unknown): Citation {
    const fail = (reason: string, sourceId?: string): Citation => ({ ok: false, reason, ...(sourceId ? { sourceId } : {}) });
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
    const src = entries[0]!.sourceId;
    entries.sort((a, b) => a.seg.index - b.seg.index);
    const all = segment(entries[0]!.text);
    for (let i = 1; i < entries.length; i++) {
      for (let j = entries[i - 1]!.seg.index + 1; j < entries[i]!.seg.index; j++) if (all[j]?.kind !== "heading") return fail("gapped_citation", src);
    }
    const context = (s: Seg) => s.kind === "heading" || s.header === true;
    let list = entries;
    while (list.length && context(list[0]!.seg)) list = list.slice(1);
    while (list.length && context(list[list.length - 1]!.seg)) list = list.slice(0, -1);
    if (list.length === 0) return fail("heading_only", src);
    const first = list[0]!, last = list[list.length - 1]!;
    const quote = collapse(first.text.slice(first.seg.start, last.seg.end));
    if (quote.length < MIN_QUOTE) return fail("quote_too_short", src);
    const crossSection = all.slice(first.seg.index + 1, last.seg.index).some((s) => s.kind === "heading");
    return { ok: true, sourceId: first.sourceId, quote, start: first.seg.start, end: last.seg.end, segs: list.filter((e) => e.seg.kind !== "heading").map((e) => e.seg), ...(crossSection ? { crossSection: true as const } : {}) };
  }

  /**
   * For a citation that cannot be accepted as given: of the cited passages this call showed, the one consecutive run
   * (resolved by the same rules) that shares most words with the statement, at least two. Runs are never joined. Nothing
   * is returned when a cited passage left outside the run states a condition, because the run alone would then claim
   * more than what was cited. What is returned is only a candidate: it still needs every later check.
   */
  bestRun(ids: unknown, statement: string): Extract<Citation, { ok: true }> | null {
    if (!Array.isArray(ids)) return null;
    const cited = [...new Set(ids.map((x) => (typeof x === "string" ? x.trim() : "")))].flatMap((id) => { const e = this.byId.get(id); return e ? [{ id, e }] : []; });
    cited.sort((a, b) => a.e.n - b.e.n || a.e.seg.index - b.e.seg.index);
    const consecutive = (pair: string[]) => { const c = this.resolve(pair); return c.ok || c.reason === "quote_too_short" || c.reason === "heading_only"; };
    const runs: Array<typeof cited> = [];
    for (const x of cited) {
      const run = runs[runs.length - 1];
      if (run && run.length < MAX_CITED && run[0]!.e.n === x.e.n && consecutive([run[run.length - 1]!.id, x.id])) run.push(x);
      else runs.push([x]);
    }
    const wanted = contentWords(statement);
    const matching = runs.flatMap((run) => {
      const c = this.resolve(run.map((r) => r.id));
      if (!c.ok) return [];
      const have = contentWords(c.quote);
      const score = [...wanted].filter((w) => have.has(w)).length;
      return score >= 2 ? [{ run, c, score }] : [];
    }).sort((a, b) => b.score - a.score || a.c.quote.length - b.c.quote.length);
    const best = matching[0];
    if (!best) return null;
    const kept = new Set(best.run.map((r) => r.id));
    return cited.some((x) => !kept.has(x.id) && CONDITION_WORDS.test(x.e.text.slice(x.e.seg.start, x.e.seg.end))) ? null : best.c;
  }
}

/** Whether this quote of the page runs across a heading (such evidence needs the support check before it counts). */
export function quoteCrossesHeading(text: string, quote: string): boolean {
  const at = locate(text, quote);
  if (!at) return false;
  return segment(text).some((s) => s.kind === "heading" && s.start > at.start && s.end < at.end);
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
