// E1-8: pull candidate verbatim passages about metadata reuse, limits, managed apps and stability from RETAINED Composio sources.
import fs from "node:fs";
import path from "node:path";
import { PACKET_DIR, emit } from "./lib.ts";
import { sourceIdFor } from "../src/packet/source.ts";

const srcs: Record<string, string> = {
  terms: "https://composio.dev/terms",
  pricing: "https://composio.dev/pricing/platform",
  rateLimits: "https://docs.composio.dev/reference/rate-limits",
  managed: "https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app",
  recommendRef: "https://docs.composio.dev/reference/api-reference/toolkits/recommendToolkitScopes",
};
const patterns: Record<string, RegExp[]> = {
  terms: [/scrap|crawl|reverse engineer|data mining|competing|derivative|reproduc|API Documentation|Documentation|content of|intellectual property|license/i],
  pricing: [/Is the Hobby plan really free\?[\s\S]{0,400}/i],
  rateLimits: [/Rate limits by plan[\s\S]{0,260}/i],
  managed: [/Choosing your own OAuth app changes[^.]*\./i, /so you may run into shared provider rate limits[^.]*\./i, /Some toolkits have no managed app at all\./i],
  recommendRef: [/Experimental: this endpoint is in beta[^.]*\./i],
};
const out: Array<{ doc: string; sourceId: string; hits: string[] }> = [];
for (const [k, url] of Object.entries(srcs)) {
  const id = sourceIdFor(url);
  const text = (JSON.parse(fs.readFileSync(path.join(PACKET_DIR, `${id}.json`), "utf8")) as { text: string }).text;
  const hits: string[] = [];
  for (const re of patterns[k]!) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    let m: RegExpExecArray | null; let n = 0;
    while ((m = g.exec(text)) && n < 6) { const s = Math.max(0, m.index - 80); hits.push(text.slice(s, m.index + m[0].length + 160).replace(/\s+/g, " ").trim()); n++; }
  }
  out.push({ doc: k, sourceId: id, hits });
  console.log(`== ${k} (${id}) hits=${hits.length}`);
  for (const h of hits.slice(0, 5)) console.log("  - " + h.slice(0, 330));
}
emit({ id: "E-1-8-composio-docs-passages", experiment: "composio-pricing-terms-stability-passages", provider: "composio", target: "retained Composio docs", method: "LOCAL", sanitizedInput: {}, elapsedMs: 0, status: "local", responseExcerpt: out.map((o) => `${o.doc}:${o.hits.length}`).join(" "), outcome: "candidate passages extracted from retained sources; legal reuse conclusion remains Unknown", data: out, evidenceRefs: out.map((o) => o.sourceId) });
