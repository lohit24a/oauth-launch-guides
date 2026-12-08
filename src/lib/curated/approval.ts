// Binds a person's approval to the exact content they saw, using the snapshot content hash. Publication writes a new
// version file only when the candidate still hashes to the approved value; the loader refuses later edits.
import fs from "node:fs";
import path from "node:path";
import { buildSnapshot, contentSha, hashOf, sanitizeLedger } from "../persist/snapshot.ts";
import type { Ledger } from "../evidence/ledger.ts";

export interface Candidate { slug: string; version: number; evaluationDate: string; ledger: Ledger }
export interface Review { reviewer: string; reviewedAt: string; recheckAt: string }

/** The stored content: every claim, source, observation and lookup (not the build timestamps). */
export function ledgerSha(c: Candidate): string {
  return hashOf({ slug: c.slug, version: c.version, evaluationDate: c.evaluationDate, ledger: { ...sanitizeLedger(c.ledger), builtAt: "", builtAtIst: "" } });
}

/** What the reviewer approves: the content AND every scenario outcome computed from it. */
export function approvalHash(c: Candidate): string {
  const built = buildSnapshot(c.ledger, { reviewStatus: "reviewed", evaluationDate: c.evaluationDate, now: new Date(0), pipeline: {}, curated: { slug: c.slug, version: c.version } });
  if (built.kind !== "snapshot") throw new Error(`no guide can be built: ${built.message}`);
  return contentSha(built.snapshot);
}

/** Critical claims the support check never judged (batch limit, refused or cut-off call). Rejected ones were judged. */
export function uncheckedCritical(ledger: Ledger): string[] {
  return ledger.claims.filter((c) => c.critical && c.validation.layers.semantic === "not_run").map((c) => c.key);
}

export function nextVersion(dir: string, slug: string): number {
  let files: string[] = [];
  try { files = fs.readdirSync(path.join(dir, slug)); } catch { files = []; }
  return 1 + Math.max(0, ...files.flatMap((f) => { const m = /^v(\d+)\.json$/.exec(f); return m ? [Number(m[1])] : []; }));
}

export function publishCurated(dir: string, input: { slug: string; evaluationDate: string; ledger: Ledger; approved: string; review: Review }): string {
  const c: Candidate = { slug: input.slug, version: nextVersion(dir, input.slug), evaluationDate: input.evaluationDate, ledger: sanitizeLedger(input.ledger) };
  const unchecked = uncheckedCritical(input.ledger);
  if (unchecked.length) throw new Error(`critical claims were not checked: ${unchecked.join(", ")}`);
  const hash = approvalHash(c);
  if (hash !== input.approved) throw new Error("the candidate changed since approval; review it again");
  const file = path.join(dir, c.slug, `v${c.version}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ schemaVersion: 1, slug: c.slug, version: c.version, review: input.review, evaluationDate: c.evaluationDate, approval: { ledgerSha: ledgerSha(c), contentSha: hash }, ledger: c.ledger }, null, 1)}\n`, { flag: "wx" });
  return file;
}
