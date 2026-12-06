// E1-5: deterministic comparison of Composio's Gmail scope output vs Gmail Discovery JSON method scopes.
// The tool->API-method correspondence below is a HUMAN-AUTHORED mapping (hypothesis), recorded as such.
import fs from "node:fs";
import path from "node:path";
import { EVIDENCE_DIR, emit } from "./lib.ts";

const disc = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "gmail-discovery-methods.json"), "utf8")) as { source: string; methods: Record<string, { scopes: string[] }> };
const tools = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "composio", "E-1-3-gmail-tools.json"), "utf8")) as { response: { items: Array<{ slug: string; scopes?: string[]; scope_requirements?: unknown }> } };
const rec = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "composio", "scope-results.json"), "utf8")) as Record<string, any>;

const map: Record<string, string[]> = {
  GMAIL_SEND_EMAIL: ["gmail.users.messages.send"],
  GMAIL_FETCH_EMAILS: ["gmail.users.messages.list", "gmail.users.messages.get"],
  GMAIL_LIST_LABELS: ["gmail.users.labels.list"],
  GMAIL_ADD_LABEL_TO_EMAIL: ["gmail.users.messages.modify"],
  GMAIL_MOVE_TO_TRASH: ["gmail.users.messages.trash"],
};
const short = (s: string) => s.replace("https://www.googleapis.com/auth/", "").replace("https://mail.google.com/", "mail.google.com");
const rows: unknown[] = [];
for (const [slug, methods] of Object.entries(map)) {
  const t = tools.response.items.find((x) => x.slug === slug);
  const composioScopes = (t?.scopes ?? []).map(short);
  for (const m of methods) {
    const dm = (disc.methods[m]?.scopes ?? []).map(short);
    const overlap = composioScopes.filter((s) => dm.includes(s));
    rows.push({ tool: slug, method: m, composioToolScopes: composioScopes, discoveryAcceptedScopes: dm, overlap,
      verdict: composioScopes.length === 0 ? "composio_none" : overlap.length === composioScopes.length ? "agree" : overlap.length > 0 ? "partial_overlap" : "differ" });
  }
}
const bundles = ["send_only", "read_only", "read_modify"].map((b) => ({ bundle: b, least_privilege: (rec["gmail"][`rec_${b}`]?.least_privilege ?? []).map(short), fewest: (rec["gmail"][`rec_${b}`]?.fewest ?? []).map(short), conditionalCount: (rec["gmail"][`rec_${b}`]?.conditional ?? []).length }));
const sendCond = rec["gmail"]["rec_send_only"]?.conditional;
console.log(JSON.stringify({ rows, bundles, sendOnlyConditional: sendCond }, null, 1).slice(0, 6000));
const e = emit({
  id: "E-1-5", experiment: "composio-vs-gmail-discovery", provider: "composio+google", target: "local comparison", method: "LOCAL",
  sanitizedInput: { map }, elapsedMs: 0, status: "local", responseExcerpt: JSON.stringify(rows).slice(0, 480),
  outcome: "deterministic comparison of retained Composio responses against retained Gmail Discovery JSON", evidenceRefs: [disc.source, "E-1-3-gmail-tools", "E-1-4-gmail-rec-send_only"],
  data: { rows, bundles, sendOnlyConditional: sendCond }, notes: "tool-to-method correspondence is human-authored (hypothesis); Discovery lists ANY-ONE-OF accepted scopes per method",
});
console.log("wrote", e.id);
