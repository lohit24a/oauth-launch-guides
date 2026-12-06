// Deterministic validators for normalized claims. The model is never trusted for
// numbers, source existence, quote location or label eligibility.
import { z } from "zod";

export interface SourceInfo { id: string; text: string; sourceClass: "official" | "third-party" | "unknown" }
export interface ObservationInfo { id: string; numberKeys: string[] }
export interface Context { sources: Map<string, SourceInfo>; observations: Map<string, ObservationInfo> }

const SourceEvidence = z.object({ kind: z.literal("source"), sourceId: z.string().min(1), quote: z.string().min(1) }).strict();
const ObservationEvidence = z.object({ kind: z.literal("observation"), observationId: z.string().min(1) }).strict();
export const ClaimSchema = z.object({
  claimId: z.string().min(1),
  text: z.string().min(1),
  label: z.enum(["Tested", "Sourced", "Reported", "Unknown"]),
  evidence: z.array(z.discriminatedUnion("kind", [SourceEvidence, ObservationEvidence])),
  gap: z.string().optional(),
  publishedAt: z.string().optional(),
  effectiveAt: z.string().optional(),
  appliesTo: z.string().optional(),
  status: z.enum(["current", "upcoming", "superseded", "legacy"]),
}).strict();
export type Claim = z.infer<typeof ClaimSchema>;

export interface Rejection { claimId: string; layer: 1 | 2 | 3 | 4 | 5; code: string; detail: string }
export interface ValidationResult { accepted: Claim[]; rejections: Rejection[] }

const MIN_QUOTE_CHARS = 12;

export function normalizeQuoteText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"];
const MONTH_RE = "(January|February|March|April|May|June|July|August|September|October|November|December)";

function pad(n: string | number) { return String(n).padStart(2, "0"); }

/** Material-number keys extracted from free text by code: money, percentages, counts, dates. */
export function extractMaterialNumbers(textIn: string): string[] {
  let text = textIn.normalize("NFKC");
  const keys: string[] = [];
  const take = (re: RegExp, f: (m: RegExpMatchArray) => string) => {
    text = text.replace(re, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpMatchArray;
      keys.push(f(m));
      return " ";
    });
  };
  text = text.replace(/\b(?:step|phase|section|part|item|figure|chapter|rfc)\s+\d+\b/gi, " "); // ordinal/reference noise
  take(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => `date:${m[1]}-${m[2]}-${m[3]}`);
  take(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, "gi"), (m) => `date:${m[3]}-${pad(MONTHS.indexOf(m[1]!.toLowerCase()) + 1)}-${pad(m[2]!)}`);
  take(new RegExp(`\\b(\\d{1,2})\\s+${MONTH_RE}\\s+(\\d{4})\\b`, "gi"), (m) => `date:${m[3]}-${pad(MONTHS.indexOf(m[2]!.toLowerCase()) + 1)}-${pad(m[1]!)}`);
  take(new RegExp(`\\b${MONTH_RE}\\s+(\\d{4})\\b`, "gi"), (m) => `date:${m[2]}-${pad(MONTHS.indexOf(m[1]!.toLowerCase()) + 1)}`);
  take(/\$\s?(\d[\d,]*(?:\.\d+)?)/g, (m) => numKey(m[1]!));
  const bare = /(?<![A-Za-z0-9_.\-§#])(\d[\d,]*(?:\.\d+)?)(?![A-Za-z0-9_])/g;
  for (const m of text.matchAll(bare)) {
    const k = numKey(m[1]!);
    keys.push(/^(19|20)\d{2}$/.test(k) ? `year:${k}` : k); // bare years are matched against any date/year in the quote
  }
  return keys.filter((k) => k !== "");
}

function numKey(raw: string): string {
  return raw.replace(/,+$/g, "").replace(/,/g, "");
}

function quoteKeySet(quote: string): Set<string> {
  const keys = extractMaterialNumbers(quote);
  const set = new Set(keys);
  for (const k of keys) {
    if (!k.startsWith("date:")) continue;
    set.add(`year:${k.slice(5, 9)}`);
    if (k.length > 12) set.add(k.slice(0, 12)); // full date also supports "Month YYYY"
  }
  return set;
}

export function validateClaims(raw: unknown, ctx: Context): ValidationResult {
  const rejections: Rejection[] = [];
  const accepted: Claim[] = [];
  const envelope = z.object({ claims: z.array(z.unknown()) }).safeParse(raw);
  if (!envelope.success) {
    return { accepted, rejections: [{ claimId: "(envelope)", layer: 1, code: "schema", detail: envelope.error.issues[0]?.message ?? "invalid envelope" }] };
  }
  for (const item of envelope.data.claims) {
    const idGuess = typeof (item as { claimId?: unknown })?.claimId === "string" ? (item as { claimId: string }).claimId : "(unknown)";
    const reject = (layer: Rejection["layer"], code: string, detail: string) => { rejections.push({ claimId: idGuess, layer, code, detail }); };

    // Layer 1: typed schema (strict; model-supplied numbers[] is not part of the schema)
    const parsed = ClaimSchema.safeParse(item);
    if (!parsed.success) { reject(1, "schema", parsed.error.issues.map((i) => `${i.path.join(".")}:${i.message}`).join("; ")); continue; }
    const c = parsed.data;
    const srcEv = c.evidence.filter((e): e is Extract<typeof e, { kind: "source" }> => e.kind === "source");
    const obsEv = c.evidence.filter((e): e is Extract<typeof e, { kind: "observation" }> => e.kind === "observation");
    const known = srcEv.map((e) => ctx.sources.get(e.sourceId)).filter((s): s is SourceInfo => s !== undefined);

    // Layer 2: label eligibility
    let l2: string | null = null;
    if (c.label === "Tested" && obsEv.length === 0) l2 = "tested_requires_observation";
    else if (c.label === "Sourced") {
      if (srcEv.length === 0) l2 = "sourced_requires_source";
      else if (known.length > 0 && !known.some((s) => s.sourceClass === "official")) l2 = "sourced_requires_official_source";
    } else if (c.label === "Reported") {
      if (srcEv.length === 0) l2 = "reported_requires_source";
      else if (known.length > 0 && !known.some((s) => s.sourceClass === "third-party")) l2 = "reported_requires_third_party_source";
    } else if (c.label === "Unknown" && (c.gap ?? "").trim() === "") l2 = "unknown_requires_gap";
    if (l2) { reject(2, l2, `label ${c.label}`); continue; }

    // Layer 3: every referenced ID exists
    const missingSrc = srcEv.find((e) => !ctx.sources.has(e.sourceId));
    if (missingSrc) { reject(3, "unknown_source_id", missingSrc.sourceId); continue; }
    const missingObs = obsEv.find((e) => !ctx.observations.has(e.observationId));
    if (missingObs) { reject(3, "unknown_observation_id", missingObs.observationId); continue; }

    // Layer 4: each quote occurs in the retained text of ITS OWN source
    let l4: Rejection | null = null;
    for (const e of srcEv) {
      const q = normalizeQuoteText(e.quote);
      if (q.length < MIN_QUOTE_CHARS) { l4 = { claimId: idGuess, layer: 4, code: "quote_too_short", detail: e.sourceId }; break; }
      const text = normalizeQuoteText(ctx.sources.get(e.sourceId)!.text);
      if (!text.includes(q)) { l4 = { claimId: idGuess, layer: 4, code: "quote_not_in_source", detail: e.sourceId }; break; }
    }
    if (l4) { rejections.push(l4); continue; }

    // Layer 5: material numbers extracted from the claim text by code must be supported
    const allowed = new Set<string>();
    for (const e of srcEv) for (const k of quoteKeySet(e.quote)) allowed.add(k);
    for (const e of obsEv) for (const k of ctx.observations.get(e.observationId)!.numberKeys) allowed.add(k);
    const unsupported = extractMaterialNumbers(c.text).filter((k) => !allowed.has(k));
    if (unsupported.length > 0) { reject(5, "number_not_supported", unsupported.join(",")); continue; }

    accepted.push(c);
  }
  return { accepted, rejections };
}
