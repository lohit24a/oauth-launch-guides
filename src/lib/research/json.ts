// Tolerant extraction of a JSON object from model text (fenced block, bare JSON, or first {...} span).
// The result is always treated as untrusted data and validated by a schema before use.
export function parseJsonReply(text: string): unknown | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1], text.trim(), (() => { const a = text.indexOf("{"); const b = text.lastIndexOf("}"); return a >= 0 && b > a ? text.slice(a, b + 1) : undefined; })()];
  for (const c of candidates) {
    if (!c) continue;
    try { return JSON.parse(c.trim()); } catch { /* try next */ }
  }
  return null;
}
