// Reviewed curated guides are repository files: content/curated/<slug>/v<N>.json. A person reviews and commits them
// (reviewer, review date, recheck date). The library ships empty; nothing synthetic or unfinished may load.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { LedgerSchema } from "../evidence/ledger.ts";
import { ledgerSha } from "./approval.ts";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const CuratedFileSchema = z.object({
  schemaVersion: z.literal(1),
  slug: z.string().regex(/^[a-z0-9-]{2,60}$/),
  version: z.number().int().positive(),
  fixture: z.boolean().optional(),
  review: z.object({ reviewer: z.string().min(2), reviewedAt: Day, recheckAt: Day }).strict(),
  evaluationDate: Day,
  ledger: LedgerSchema,
  /** Hashes of what the reviewer approved. Required for every guide that is not a test fixture. */
  approval: z.object({ ledgerSha: z.string().length(64), contentSha: z.string().length(64) }).strict().optional(),
}).strict();
export type CuratedGuide = z.infer<typeof CuratedFileSchema>;

export interface CuratedRegistry { latest(slug: string): CuratedGuide | null; get(slug: string, version: number): CuratedGuide | null; list(): CuratedGuide[] }

export function loadCurated(dir: string, opts: { allowFixtures?: boolean } = {}): CuratedRegistry {
  const all = new Map<string, Map<number, CuratedGuide>>();
  let slugs: string[] = [];
  try { slugs = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch { slugs = []; }
  for (const slug of slugs) {
    for (const file of fs.readdirSync(path.join(dir, slug)).filter((f) => /^v\d+\.json$/.test(f))) {
      let g: CuratedGuide;
      try {
        g = CuratedFileSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, slug, file), "utf8")));
        if (g.slug !== slug || `v${g.version}.json` !== file || g.ledger.identity.status !== "resolved") throw new Error("slug, version or identity mismatch");
        if (!g.fixture && g.approval?.ledgerSha !== ledgerSha(g)) throw new Error("content changed since approval (or no approval recorded)");
      } catch (e) { throw new Error(`invalid curated guide ${slug}/${file}: ${(e as Error).message.slice(0, 200)}`); }
      if (g.fixture && !opts.allowFixtures) throw new Error(`curated guide ${slug}/${file} is a fixture and cannot be published`);
      if (!all.has(slug)) all.set(slug, new Map());
      all.get(slug)!.set(g.version, g);
    }
  }
  const latest = (slug: string) => { const v = all.get(slug); return v ? v.get(Math.max(...v.keys())) ?? null : null; };
  return { latest, get: (slug, version) => all.get(slug)?.get(version) ?? null, list: () => [...all.keys()].map((s) => latest(s)!).filter(Boolean) };
}

export function productionCurated(): CuratedRegistry { return loadCurated(path.join(process.cwd(), "content", "curated")); }

export function reviewDue(g: CuratedGuide, today: string): boolean { return today > g.review.recheckAt; }
