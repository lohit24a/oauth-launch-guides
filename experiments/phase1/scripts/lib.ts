import path from "node:path";
import { fileURLToPath } from "node:url";
import { newRecord, writeEvidence, type EvidenceRecord } from "../src/evidence/record.ts";
import { excerpt, redact, collectSecrets } from "../src/evidence/sanitize.ts";
import { saveSource, type SourceRecord } from "../src/packet/source.ts";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const EVIDENCE_DIR = path.join(ROOT, "evidence");
export const PACKET_DIR = path.join(EVIDENCE_DIR, "packet");
export const secrets = collectSecrets(process.env);

export function emit(rec: Omit<EvidenceRecord, "timestampUtc" | "timestampIst" | "evidenceRefs"> & { evidenceRefs?: string[] }): EvidenceRecord {
  const r = newRecord({ ...rec, responseExcerpt: excerpt(redact(rec.responseExcerpt, secrets), 500) });
  writeEvidence(r, { dir: EVIDENCE_DIR, secrets });
  return r;
}
export function keep(src: SourceRecord): string { return saveSource(src, PACKET_DIR); }
