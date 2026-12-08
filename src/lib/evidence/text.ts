// Text normalization shared by quote checks (evidence/validators) so there is exactly one definition.
export function normalizeQuoteText(s: string): string {
  return s
    .normalize("NFKC")
    // a Markdown link reads as its text (applied to source and quote alike)
    .replace(/\[([^\[\]]*)\]\((?:[^()\s]|\([^()\s]*\))*\)/g, "$1")
    .replace(/[\[\]]/g, "") // a quote may keep a link's brackets without its address
    .replace(/`/g, "") // Markdown code marks are not words (applied to source and quote alike)
    .replace(/\*\*/g, "") // nor are bold marks
    .replace(/\\([>#.()_-])/g, "$1") // or the backslash Markdown puts before punctuation
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}
