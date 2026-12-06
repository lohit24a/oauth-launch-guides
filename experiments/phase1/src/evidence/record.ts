import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectSecrets, excerpt, istTimestamp, redact } from "./sanitize.ts";

export interface EvidenceRecord {
  id: string; // E-<part>-<n>
  experiment: string;
  provider: string;
  target: string;
  method: string;
  sanitizedInput: unknown;
  timestampUtc: string;
  timestampIst: string;
  elapsedMs: number;
  status: number | string;
  responseExcerpt: string;
  outcome: string;
  stoppingPoint?: string;
  nextHumanAction?: string;
  evidenceRefs: string[];
  notes?: string;
  data?: unknown; // small sanitized structured observations (counts, shapes, names)
}

export const DEFAULT_EVIDENCE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "evidence");

function deepRedact(v: unknown, secrets: readonly string[]): unknown {
  if (typeof v === "string") return redact(v, secrets);
  if (Array.isArray(v)) return v.map((x) => deepRedact(x, secrets));
  if (v && typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) o[k] = deepRedact(x, secrets);
    return o;
  }
  return v;
}

export function writeEvidence(rec: EvidenceRecord, opts: { dir?: string; secrets?: readonly string[] } = {}): string {
  const dir = opts.dir ?? DEFAULT_EVIDENCE_DIR;
  const secrets = opts.secrets ?? collectSecrets(process.env);
  fs.mkdirSync(dir, { recursive: true });
  const clean = deepRedact({ ...rec, responseExcerpt: excerpt(rec.responseExcerpt, 500) }, secrets);
  const file = path.join(dir, `${rec.id}.json`);
  fs.writeFileSync(file, JSON.stringify(clean, null, 2) + "\n", "utf8");
  return file;
}

export function newRecord(
  base: Omit<EvidenceRecord, "timestampUtc" | "timestampIst" | "evidenceRefs"> & { evidenceRefs?: string[] },
  at: Date = new Date(),
): EvidenceRecord {
  return { ...base, evidenceRefs: base.evidenceRefs ?? [], timestampUtc: at.toISOString(), timestampIst: istTimestamp(at) };
}
