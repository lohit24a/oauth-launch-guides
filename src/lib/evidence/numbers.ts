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
  // an ordinal day ("May 15th 2025", "1st May 2025") is still a date (Spotify quota page, 2026-12-08)
  take(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi"), (m) => `date:${m[3]}-${pad(MONTHS.indexOf(m[1]!.toLowerCase()) + 1)}-${pad(m[2]!)}`);
  take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE},?\\s+(\\d{4})\\b`, "gi"), (m) => `date:${m[3]}-${pad(MONTHS.indexOf(m[2]!.toLowerCase()) + 1)}-${pad(m[1]!)}`);
  take(new RegExp(`\\b${MONTH_RE}\\s+(\\d{4})\\b`, "gi"), (m) => `date:${m[2]}-${pad(MONTHS.indexOf(m[1]!.toLowerCase()) + 1)}`);
  take(/\$\s?(\d[\d,]*(?:\.\d+)?)/g, (m) => numKey(m[1]!));
  // thousands written with k ("250k MAUs") are numbers too, so an invented figure cannot pass unchecked
  take(/(?<![A-Za-z0-9_.\-§#])(\d+(?:\.\d+)?)\s?[kK](?![A-Za-z0-9_])/g, (m) => String(Math.round(Number(m[1]) * 1000)));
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

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, sixty: 60, ninety: 90 };
// a number word counts only as part of a stated duration ("up to six weeks", "two to three business days")
const WORD_DURATION_RE = new RegExp(`\\b(${Object.keys(NUMBER_WORDS).join("|")})\\b(?=(?:[\\s-]+[a-z]+){0,3}?[\\s-]+(?:minute|hour|day|week|month|year)s?\\b)`, "gi");

/** Keys a quote can support: its own keys, durations written in words, and the year and month implied by any full date. */
export function quoteKeySet(quote: string): Set<string> {
  const keys = extractMaterialNumbers(quote);
  const set = new Set(keys);
  for (const m of quote.normalize("NFKC").matchAll(WORD_DURATION_RE)) set.add(String(NUMBER_WORDS[m[1]!.toLowerCase()]));
  for (const k of keys) {
    if (!k.startsWith("date:")) continue;
    set.add(`year:${k.slice(5, 9)}`);
    if (k.length > 12) set.add(k.slice(0, 12)); // full date also supports "Month YYYY"
  }
  return set;
}
