// Tolerant extraction of a JSON object from model text (fenced block, bare JSON, or first {...} span).
// The result is always treated as untrusted data and validated by a schema before use.

/** Complete top-level objects of a `"<key>":[ ... ]` array in a reply that was cut off. The cut-off item is dropped, never repaired. */
export function salvageObjects(text: string, key: string): unknown[] {
  const at = text.indexOf(`"${key}"`);
  const start = at < 0 ? -1 : text.indexOf("[", at);
  if (start < 0) return [];
  const out: unknown[] = [];
  let depth = 0, inStr = false, esc = false, from = -1;
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i]!;
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{") { if (depth === 0) from = i; depth++; }
    else if (ch === "}") { depth--; if (depth === 0 && from >= 0) { try { out.push(JSON.parse(text.slice(from, i + 1))); } catch { /* skip */ } from = -1; } if (depth < 0) break; }
    else if (ch === "]" && depth === 0) break;
  }
  return out;
}

/** Why a reply could not be used: cut off by the provider (with its reason), not JSON at all, or JSON of the wrong shape. */
export function unparseableReason(r: { text: string; status?: string; incompleteReason?: string }): string {
  if (r.status === "incomplete") return `unparseable_output:incomplete_${r.incompleteReason ?? "unknown"}`;
  return parseJsonReply(r.text) === null ? "unparseable_output:invalid_json" : "unparseable_output:schema_mismatch";
}

export function parseJsonReply(text: string): unknown | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1], text.trim(), (() => { const a = text.indexOf("{"); const b = text.lastIndexOf("}"); return a >= 0 && b > a ? text.slice(a, b + 1) : undefined; })()];
  for (const c of candidates) {
    if (!c) continue;
    try { return JSON.parse(c.trim()); } catch { /* try next */ }
  }
  return null;
}
