// Documented scope definitions, read by code from two generic formats in OFFICIAL sources: the security scheme of a
// published API description, and a Markdown table under a scope or permission heading. The quote is the exact line that
// defines the scope. These are candidates like any other: they pass layers 1-4 and still need the support check.
import type { ResearchPacket } from "../research/types.ts";
import { specSecurityBlock } from "../sources/specSections.ts";
import type { Candidate } from "./ledger.ts";

export const MAX_SCOPES = 24;
const NAME = /^[A-Za-z][A-Za-z0-9_.:\/-]{1,80}$/;
const MAX_QUOTE = 240;

interface Row { name: string; description: string; quote: string }

function fromYaml(block: string): Row[] {
  const out: Row[] = [];
  let indent = -1;
  for (const line of block.split("\n")) {
    const content = line.trim();
    const depth = line.length - line.trimStart().length;
    if (/^scopes:\s*$/.test(content)) { indent = depth; continue; }
    if (indent < 0 || !content) continue;
    if (depth <= indent) { indent = -1; continue; }
    const m = content.match(/^(["']?)(.+?)\1:[ \t]+(["']?)(.+?)\3$/);
    if (m) out.push({ name: m[2]!, description: m[4]!, quote: content });
  }
  return out;
}

function fromJson(block: string): Row[] {
  const out: Row[] = [];
  for (const group of block.matchAll(/"scopes"\s*:\s*\{([^{}]*)\}/g)) {
    for (const m of group[1]!.matchAll(/"((?:[^"\\]|\\.)+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) out.push({ name: m[1]!, description: m[2]!, quote: m[0] });
  }
  return out;
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

/** A short title-like line (no closing punctuation): in text converted from HTML, the heading a table sits under. */
const TITLE_LINE = /^[^|#].{0,78}[^.:;,!?|]$/;

function fromMarkdown(text: string, fromHtml = false): Row[] {
  const out: Row[] = [];
  const lines = text.split("\n");
  let heading = "";
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i]!.match(/^#{1,6}\s+(.*)/);
    if (h) { heading = h[1]!; continue; }
    if (!lines[i]!.trim().startsWith("|") || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) continue;
    const header = cells(lines[i]!)[0] ?? "";
    // text converted from an HTML page has no '#' headings: the title line right above the table stands in
    const above = (lines[i - 1] ?? "").trim();
    const context = heading || (fromHtml && TITLE_LINE.test(above) ? above : "");
    const isScopeTable = /^(?:scopes?|permissions?)(?: name)?$/i.test(header) || (/^name$/i.test(header) && /scope|permission/i.test(context));
    let j = i + 2;
    for (; j < lines.length && lines[j]!.trim().startsWith("|"); j++) {
      if (!isScopeTable || /deprecat|legacy/i.test(context)) continue;
      const row = cells(lines[j]!);
      const name = (row[0] ?? "").replace(/`/g, "").trim();
      const description = (row[1] ?? "").replace(/`/g, "").trim();
      if (description) out.push({ name, description, quote: lines[j]!.trim() });
    }
    i = j - 1;
  }
  return out;
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

export function scopeCandidates(packet: ResearchPacket, max = MAX_SCOPES): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const s of packet.sources) {
    if (s.classification.class !== "official" || s.httpStatus !== 200) continue;
    const block = specSecurityBlock(s.text);
    const rows = block ? (block.startsWith('"') ? fromJson(block) : fromYaml(block)) : fromMarkdown(s.text, s.sourceType === "html");
    for (const r of rows) {
      if (out.length >= max) return out;
      const id = slug(r.name);
      if (!NAME.test(r.name) || !id || seen.has(id)) continue;
      const quote = r.quote.slice(0, MAX_QUOTE).trim();
      if (!quote.includes(r.name) || quote.length < 12) continue;
      seen.add(id);
      // the description is cut with the quote, so the claim never says more than its evidence
      const shown = quote.includes(r.description) ? r.description : r.description.slice(0, 120);
      out.push({
        key: `scope:${id}`, field: "capabilities", topic: "scope_mapping", text: `Scope ${r.name}: ${shown}`.slice(0, 300),
        evidence: [{ kind: "source", sourceId: s.id, quote }], gate: { kind: "scope_mapping", route: "any", capabilityId: id, scopes: [r.name] },
        component: "scope_mappings", componentStatus: "satisfied", origin: "code_rendered",
      });
    }
  }
  return out;
}
