// Correction notices for known misleading historical shares (2026-12-08). Frozen snapshots are never rewritten and their
// content hashes never change: a notice is a separate, committed record (content/corrections/shares.json) that the share
// page shows beside the frozen guide. No database change; a malformed record fails loudly rather than hiding a notice.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { isShareId } from "./store.ts";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const CorrectionSchema = z.object({
  shareId: z.string().refine(isShareId, "not a share id"),
  recordedAt: Day,
  /** What is wrong, in plain words; never a new verdict. */
  notice: z.string().min(40).max(600),
  /** Where the full record lives (a sample-check file). */
  record: z.string().min(1).max(200),
}).strict();
const FileSchema = z.object({ schemaVersion: z.literal(1), shares: z.array(CorrectionSchema) }).strict();
export type Correction = z.infer<typeof CorrectionSchema>;

export function loadCorrections(file: string): Map<string, Correction> {
  const parsed = FileSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  const out = new Map<string, Correction>();
  for (const c of parsed.shares) {
    if (out.has(c.shareId)) throw new Error(`duplicate correction for ${c.shareId}`);
    out.set(c.shareId, c);
  }
  return out;
}

let shipped: Map<string, Correction> | null = null;
/** The recorded correction for a share, or null. */
export function correctionFor(shareId: string): Correction | null {
  if (!isShareId(shareId)) return null;
  shipped ??= loadCorrections(path.join(process.cwd(), "content", "corrections", "shares.json"));
  return shipped.get(shareId) ?? null;
}
