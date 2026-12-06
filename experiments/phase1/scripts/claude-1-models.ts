// E2-1: model availability and capability flags via the free Models API (no paid call).
import path from "node:path";
import { makeClient } from "../src/claude/client.ts";
import { EVIDENCE_DIR, emit } from "./lib.ts";
import fs from "node:fs";

const key = process.env["ANTHROPIC_API_KEY"];
if (!key) throw new Error("ANTHROPIC_API_KEY not set");
const client = makeClient(key);
const started = performance.now();
let list: Array<Record<string, any>> = [];
try {
  const page = (await (client as any).models.list({ limit: 100 })) as { data?: Array<Record<string, any>> };
  list = page.data ?? [];
} catch (e) {
  console.log("models.list error", (e as { status?: number }).status, String((e as Error).message).slice(0, 300));
}
console.log("models:", list.length, "elapsed", Math.round(performance.now() - started) + "ms");
const want = ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5", "claude-fable-5-2"];
const summary = list.map((m) => ({ id: m["id"], display: m["display_name"], caps: m["capabilities"] ? Object.keys(m["capabilities"]) : null }));
for (const w of want) {
  const m = list.find((x) => x["id"] === w);
  console.log(w, m ? "available" : "NOT in list", m ? JSON.stringify(m["capabilities"] ?? {}).slice(0, 600) : "");
}
console.log("all ids:", list.map((m) => m["id"]).join(", "));
fs.writeFileSync(path.join(EVIDENCE_DIR, "claude-models.json"), JSON.stringify(list.map((m) => ({ id: m["id"], display_name: m["display_name"], capabilities: m["capabilities"], max_input_tokens: m["max_input_tokens"], max_tokens: m["max_tokens"] })), null, 1));
emit({ id: "E-2-1-models", experiment: "claude-models-list", provider: "anthropic", target: "GET /v1/models", method: "GET", sanitizedInput: {}, elapsedMs: Math.round(performance.now() - started), status: list.length ? 200 : "error", responseExcerpt: summary.map((s) => s.id).join(",").slice(0, 480), outcome: `${list.length} models listed`, data: { requestedIds: want, availability: Object.fromEntries(want.map((w) => [w, list.some((x) => x["id"] === w)])) } });
