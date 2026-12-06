// Diagnose why Claude's cited_text did not match our retained text: exact vs markup-insensitive vs prefix matching.
import fs from "node:fs";
import path from "node:path";
import { normalizeQuoteText } from "../src/packet/validate.ts";
import { EVIDENCE_DIR, PACKET_DIR } from "./lib.ts";

const f = process.argv[2]!;
const run = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "claude", f), "utf8")) as { citations: Array<{ url: string; cited_text?: string }>; retrieved: Array<{ url: string; ok: boolean; id?: string }> };
const stripMd = (s: string) => normalizeQuoteText(s).replace(/[*_`#>]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/^\s*-\s+/gm, "").replace(/\s+/g, " ").trim();
const rows: Array<Record<string, unknown>> = [];
for (const c of run.citations) {
  const r = run.retrieved.find((x) => x.url === c.url || x.url.replace(/\/$/, "") === c.url.replace(/\/$/, ""));
  if (!r?.ok || !r.id) { rows.push({ url: c.url, result: "page_not_retained" }); continue; }
  const text = (JSON.parse(fs.readFileSync(path.join(PACKET_DIR, `${r.id}.json`), "utf8")) as { text: string }).text;
  const rawQ = c.cited_text ?? "";
  const q = rawQ.replace(/(\.{3}|…)\s*$/, ""); // API truncates cited_text (~150 chars) and appends an ellipsis
  const exact = normalizeQuoteText(text).includes(normalizeQuoteText(q));
  const md = stripMd(text).includes(stripMd(q));
  const q40 = stripMd(q).slice(0, 40);
  const prefix = q40.length >= 20 && stripMd(text).includes(q40);
  rows.push({ url: c.url.slice(0, 90), exact, markupInsensitive: md, first40charsFound: prefix, citedLen: q.length });
}
console.log(JSON.stringify(rows, null, 0));
const n = rows.length;
console.log(`citations ${n}: exact ${rows.filter((r) => r["exact"]).length}, markup-insensitive ${rows.filter((r) => r["markupInsensitive"]).length}, prefix40 ${rows.filter((r) => r["first40charsFound"]).length}`);
