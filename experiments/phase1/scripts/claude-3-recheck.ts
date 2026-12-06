// Recompute number support for a saved native-search answer (no paid call): strip URLs and result-index refs first.
import fs from "node:fs";
import path from "node:path";
import { extractMaterialNumbers } from "../src/packet/validate.ts";
import { EVIDENCE_DIR, PACKET_DIR } from "./lib.ts";

const f = process.argv[2]!;
const run = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "claude", f), "utf8")) as { answer: string; retrieved: Array<{ url: string; ok: boolean; id?: string }> };
const clean = run.answer.replace(/https?:\/\/\S+/g, " ").replace(/\(\s*\d+-\d+(?:\s*(?:,|to)\s*\d+-\d+)*\s*\)/g, " ").replace(/\b\d+-\d+\b/g, " ");
const allowed = new Set<string>();
let retrieved = 0;
for (const r of run.retrieved) if (r.ok && r.id) { retrieved++; const s = JSON.parse(fs.readFileSync(path.join(PACKET_DIR, `${r.id}.json`), "utf8")) as { text: string }; for (const k of extractMaterialNumbers(s.text)) allowed.add(k); }
const nums = [...new Set(extractMaterialNumbers(clean))];
const unsupported = nums.filter((k) => !allowed.has(k));
console.log(JSON.stringify({ file: f, answerNumbers: nums, unsupported, retrievedPages: retrieved, totalPages: run.retrieved.length }));
