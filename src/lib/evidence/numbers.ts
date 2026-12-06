// Deterministic material-number extraction (fees, durations, thresholds, dates). Shared by the Phase 1 claim
// validators and the evidence-ledger layer 3. The model is never trusted for numbers.

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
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

export function numKey(raw: string): string {
  return raw.replace(/,+$/g, "").replace(/,/g, "");
}

/** Keys a quote can support: its own keys plus the year and month implied by any full date it contains. */
export function quoteKeySet(quote: string): Set<string> {
  const keys = extractMaterialNumbers(quote);
  const set = new Set(keys);
  for (const k of keys) {
    if (!k.startsWith("date:")) continue;
    set.add(`year:${k.slice(5, 9)}`);
    if (k.length > 12) set.add(k.slice(0, 12)); // full date also supports "Month YYYY"
  }
  return set;
}
