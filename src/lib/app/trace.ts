// Local diagnostic trace of one generation run: what was retrieved, what the model replied and the ledger built, so a
// lost fact can be traced to its stage. Off unless GENERATION_TRACE=true, never on Vercel, bounded, redacted, written
// only to a git-ignored folder, and never part of a result: a trace that cannot be written changes nothing.
import fs from "node:fs";
import path from "node:path";
import type { LlmPort } from "../claude/port.ts";
import { redact } from "../evidence/sanitize.ts";

export interface RunTrace {
  wrap(llm: LlmPort): LlmPort;
  save(name: "packet" | "ledger", value: unknown): void;
}
export type TraceFactory = (runId: string) => RunTrace;

const MAX_RUNS = 40;
const MAX_FILE_CHARS = 3_000_000;
const MAX_REPLY_CHARS = 60_000;

export function fileTrace(dir: string, secrets: readonly string[]): TraceFactory {
  // redaction runs on each text value, never on the serialized JSON, so it cannot break the file
  const json = (value: unknown) => JSON.stringify(value, (_k, v: unknown) => (typeof v === "string" ? redact(v, secrets) : v));
  return (runId) => {
    const own = path.join(dir, runId.replace(/[^A-Za-z0-9_-]/g, ""));
    const write = (file: string, text: string): void => {
      try {
        if (!fs.existsSync(own)) {
          if (fs.existsSync(dir) && fs.readdirSync(dir).length >= MAX_RUNS) return;
          fs.mkdirSync(own, { recursive: true });
        }
        fs.appendFileSync(path.join(own, file), text.slice(0, MAX_FILE_CHARS));
      } catch { /* diagnostics only */ }
    };
    return {
      wrap: (llm) => ({
        call: async (c) => {
          const r = await llm.call(c);
          write("replies.jsonl", `${json({ purpose: c.purpose, maxTokens: c.maxTokens, effort: c.effort, ok: r.ok, refused: r.refused, error: r.error, usage: r.usage, elapsedMs: r.elapsedMs, status: r.status, incompleteReason: r.incompleteReason, servedModel: r.servedModel, reasoningTokens: r.reasoningTokens, refusedByModel: r.refusedByModel, text: r.text.slice(0, MAX_REPLY_CHARS) })}\n`);
          return r;
        },
      }),
      save: (name, value) => write(`${name}.json`, json(value)),
    };
  };
}
