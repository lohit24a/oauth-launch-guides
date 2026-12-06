// E2-7 (cont.): retrieve the official URLs the ANSWER itself names (Claude returned no structured citations), then
// check which answer numbers/dates are supported by those retained pages, and which named URLs are retrievable.
import fs from "node:fs";
import path from "node:path";
import { SourceStore, classifyHost } from "../src/packet/source.ts";
import { extractMaterialNumbers } from "../src/packet/validate.ts";
import { EVIDENCE_DIR, emit, keep } from "./lib.ts";

const f = process.argv[2]!;
const file = path.join(EVIDENCE_DIR, "claude", f);
const run = JSON.parse(fs.readFileSync(file, "utf8")) as { answer: string };
const urls = [...new Set((run.answer.match(/https?:\/\/[^\s)\]>,;]+/g) ?? []).map((u) => u.replace(/[.]+$/, "")))].slice(0, 8);
const store = new SourceStore();
const rows: Array<{ url: string; official: boolean; ok: boolean; id?: string; status?: number | string; text?: string }> = [];
await Promise.all(urls.map(async (u) => {
  const official = classifyHost(new URL(u).hostname) === "official";
  try { const s = await store.fetch(u, { requestedBy: `E2-7-cited:${f}` }); keep(s); rows.push({ url: u, official, ok: s.httpStatus === 200, id: s.id, status: s.httpStatus, text: s.text }); }
  catch (e) { rows.push({ url: u, official, ok: false, status: `ERR:${(e as { reason?: string }).reason ?? (e as Error).message}` }); }
}));
const clean = run.answer.replace(/https?:\/\/\S+/g, " ").replace(/\(\s*\d+-\d+(?:\s*(?:,|to)\s*\d+-\d+)*\s*\)/g, " ").replace(/\b\d+-\d+\b/g, " ");
const allowed = new Set<string>();
for (const r of rows) if (r.ok && r.text) for (const k of extractMaterialNumbers(r.text)) allowed.add(k);
const nums = [...new Set(extractMaterialNumbers(clean))];
const unsupported = nums.filter((k) => !allowed.has(k));
for (const r of rows) console.log(`${r.ok ? "OK " : "BAD"} ${String(r.status).padEnd(8)} official=${r.official} ${r.url}`);
console.log(JSON.stringify({ file: f, urlsNamedInAnswer: urls.length, retrievedOk: rows.filter((r) => r.ok).length, answerNumbers: nums, unsupported }));
emit({ id: `E-2-7-cited-${f.replace(/\.json$/, "")}`, experiment: "claude-answer-cited-url-retrieval", provider: "anthropic+official-docs", target: `${urls.length} URLs named in answer`, method: "GET", sanitizedInput: { urls }, elapsedMs: 0, status: "batch", responseExcerpt: `retrievedOk=${rows.filter((r) => r.ok).length}/${urls.length}; unsupported=${JSON.stringify(unsupported)}`, outcome: "numbers/dates in the answer compared with retained text of the URLs the answer names", data: { rows: rows.map((r) => ({ url: r.url, official: r.official, ok: r.ok, status: r.status, id: r.id })), unsupported }, evidenceRefs: rows.map((r) => r.id).filter((x): x is string => !!x) });
