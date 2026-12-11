// The frozen share snapshot. Guides for the default and every SUPPORTED option combination are computed once, here, and
// stored; opening a share link renders stored data only (no model call, no recomputation by newer engine code).
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { LedgerSchema, type Ledger } from "../evidence/ledger.ts";
import { buildGuide } from "../guide/build.ts";
import { ScenarioSchema, serializeScenario, type Scenario } from "../guide/scenario.ts";
import { GuideSchema, type Guide } from "../guide/types.ts";
import { DISCOVERY_RULES, validateUrl } from "../net/policy.ts";

export const MAX_VARIANTS = 64;
export const SNAPSHOT_MAX_BYTES = 900_000; // the database rejects 1 MB

const VariantSchema = GuideSchema.omit({ evidence: true });
export const SnapshotSchema = z.object({
  schemaVersion: z.literal(1),
  reviewStatus: z.enum(["ai_generated", "reviewed"]),
  curated: z.object({ slug: z.string(), version: z.number().int().positive() }).strict().optional(),
  review: z.object({ reviewer: z.string(), reviewedAt: z.string(), recheckAt: z.string() }).strict().optional(),
  createdAt: z.string(),
  evaluationDate: z.string(),
  identity: z.object({ canonicalName: z.string().min(1), provider: z.string().optional(), homepageUrl: z.string(), officialHosts: z.array(z.string()), entityKey: z.string() }).strict(),
  ledger: LedgerSchema,
  evidence: GuideSchema.shape.evidence,
  /** A variant is stored whole, or, when the snapshot would not fit, as positions into `pool` (read with `variantOf`). */
  variants: z.record(z.string(), z.union([VariantSchema, z.record(z.string(), z.number().int().nonnegative())])),
  pool: z.array(z.unknown()).optional(),
  pipeline: z.record(z.string(), z.union([z.number(), z.string()])),
}).strict();
export type Snapshot = z.infer<typeof SnapshotSchema>;
export type Variant = z.infer<typeof VariantSchema>;

export function variantOf(s: Snapshot, key: string): Variant | undefined {
  const v = s.variants[key];
  if (!v) return undefined;
  // a whole variant carries its ledger id as text; a packed one holds a position there
  if (!s.pool || typeof (v as { ledgerId?: unknown }).ledgerId !== "number") return v as Variant;
  return VariantSchema.parse(Object.fromEntries(Object.entries(v as Record<string, number>).map(([field, i]) => [field, s.pool![i]])));
}

/** Keep each distinct section once. The unanswered view stays whole. */
function pack(s: Snapshot): Snapshot {
  const pool: unknown[] = [];
  const seen = new Map<string, number>();
  const place = (value: unknown) => {
    const text = JSON.stringify(value);
    let i = seen.get(text);
    if (i === undefined) { i = pool.push(value) - 1; seen.set(text, i); }
    return i;
  };
  const variants = Object.fromEntries(Object.entries(s.variants).map(([key, v]) => [key, key === "" ? v : Object.fromEntries(Object.entries(v).map(([field, value]) => [field, place(value)]))]));
  return { ...s, variants, pool };
}

/** Persist only what the guide needs: rejected claim TEXT (unvalidated model prose) is dropped. */
export function sanitizeLedger(l: Ledger): Ledger {
  return { ...l, rejected: l.rejected.map((r) => ({ ...r, text: "" })) };
}

export interface SnapshotOptions {
  reviewStatus: "ai_generated" | "reviewed";
  evaluationDate: string;
  now: Date;
  pipeline: Record<string, number | string>;
  curated?: { slug: string; version: number };
  review?: { reviewer: string; reviewedAt: string; recheckAt: string };
  /** Largest stored size; above it the scenario variants are left out rather than failing the save. */
  maxBytes?: number;
  /** The scenario the person chose: its variant is always kept, whatever else has to be left out for size. */
  selected?: Scenario;
}

export type SnapshotResult = { kind: "snapshot"; snapshot: Snapshot } | { kind: "no_guide"; message: string };

const storedBytes = (s: unknown) => Buffer.byteLength(JSON.stringify(s));

export function buildSnapshot(ledgerIn: Ledger, o: SnapshotOptions): SnapshotResult {
  const ledger = sanitizeLedger(ledgerIn);
  const mode = o.reviewStatus === "reviewed" ? "curated" : "live";
  const build = (s: Scenario) => buildGuide(ledger, s, o.evaluationDate, { mode, reviewed: o.reviewStatus === "reviewed" });
  const base = build({});
  if (base.kind !== "guide") return { kind: "no_guide", message: base.noGuide.message };
  const id = ledger.identity;
  if (!id.homepageUrl || !id.entityKey || !id.canonicalName) return { kind: "no_guide", message: "No guide was saved: the application identity is incomplete." };
  const chosen = o.selected && serializeScenario(o.selected) !== "" ? o.selected : undefined;
  // every combination of the offered options, plus "unanswered" per question (each also beside the chosen scenario)
  // the chosen scenario comes first, so its combinations are the last to be cut when there are too many
  let combos: Scenario[] = chosen ? [chosen, {}] : [{}];
  for (const q of base.guide.questions) {
    const next: Scenario[] = [];
    for (const c of combos) { next.push(c); for (const opt of q.options) next.push({ ...c, [q.id]: opt.id } as Scenario); }
    combos = next.slice(0, MAX_VARIANTS);
  }
  const variants: Snapshot["variants"] = {};
  for (const s of chosen ? [chosen, ...combos] : combos) {
    const g = serializeScenario(s) === "" ? base : build(s);
    if (g.kind !== "guide") continue;
    const { evidence: _evidence, ...rest } = g.guide;
    variants[serializeScenario(s)] = rest;
  }
  let snapshot: Snapshot = {
    schemaVersion: 1, reviewStatus: o.reviewStatus, ...(o.curated ? { curated: o.curated } : {}), ...(o.review ? { review: o.review } : {}),
    createdAt: o.now.toISOString(), evaluationDate: o.evaluationDate,
    identity: { canonicalName: id.canonicalName, ...(id.provider ? { provider: id.provider } : {}), homepageUrl: id.homepageUrl, officialHosts: id.officialHosts, entityKey: id.entityKey },
    ledger, evidence: base.guide.evidence, variants, pipeline: o.pipeline,
  };
  const limit = o.maxBytes ?? SNAPSHOT_MAX_BYTES;
  if (storedBytes(snapshot) > limit) {
    const packed = pack(snapshot);
    if (storedBytes(packed) <= limit) snapshot = packed;
    else {
      const key = chosen ? serializeScenario(chosen) : "";
      const own = key ? (snapshot.variants[key] as Variant | undefined) : undefined;
      snapshot.variants = { "": { ...(snapshot.variants[""] as Variant), questions: [] }, ...(own ? { [key]: { ...own, questions: [] } } : {}) };
    }
  }
  return { kind: "snapshot", snapshot: SnapshotSchema.parse(snapshot) };
}

export type GuideView = { kind: "ok"; guide: Guide; scenarioKey: string } | { kind: "unsupported"; requested: string; supported: string[] };

/** Scenario parameters are validated against what the snapshot holds; an unsupported value is never silently replaced. */
export function guideFromSnapshot(s: Snapshot, params: Record<string, string | undefined>): GuideView {
  const given = Object.fromEntries((["capability", "audience", "integration", "data"] as const).flatMap((k) => (params[k] !== undefined && params[k] !== "" ? [[k, params[k]]] : [])));
  const parsed = ScenarioSchema.safeParse(given);
  const key = parsed.success ? serializeScenario(parsed.data) : "";
  const variant = parsed.success ? variantOf(s, key) : undefined;
  if (!variant) return { kind: "unsupported", requested: Object.entries(given).map(([k, v]) => `${k}=${v}`).join("&").slice(0, 200), supported: Object.keys(s.variants) };
  return { kind: "ok", guide: { ...variant, evidence: s.evidence }, scenarioKey: key };
}

/** Canonical JSON (sorted keys), so the hash survives the database reordering object keys. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

export const hashOf = (v: unknown) => createHash("sha256").update(canonical(v)).digest("hex");

/** Curated snapshots are identified by content (creation time excluded), so sharing the same result twice reuses one row. */
export function contentSha(s: Snapshot): string {
  const subject = s.reviewStatus === "reviewed" ? { ...s, createdAt: "", pipeline: {}, ledger: { ...s.ledger, builtAt: "", builtAtIst: "" } } : s;
  return hashOf(subject);
}

export function newShareId(): string { return randomBytes(16).toString("base64url"); }

const publicHost = (host: string) => validateUrl(`https://${host}/`, DISCOVERY_RULES).ok && !/\.(test|example|invalid|localhost)$/i.test(host) && !/^[\d.]+$|:/.test(host);

/** Identity and provenance check before persistence. Test or fixture runs can only reach an in-memory store. */
export function assertPublishable(s: Snapshot, provenance: "production" | "test", store: "production" | "memory"): void {
  if (provenance !== "production" && store === "production") throw new Error("test_data_cannot_be_published");
  const fail = (why: string): never => { throw new Error(`unpublishable:${why}`); };
  if (s.ledger.identity.status !== "resolved") fail("identity_not_resolved");
  if (store === "memory") return; // an in-process test store publishes nothing
  let home: URL;
  try { home = new URL(s.identity.homepageUrl); } catch { return fail("homepage_url"); }
  if (home.protocol !== "https:" || !publicHost(home.hostname)) fail("homepage_not_public_https");
  if (s.identity.officialHosts.length === 0 || !s.identity.officialHosts.every(publicHost)) fail("official_hosts");
  if (Buffer.byteLength(JSON.stringify(s)) > SNAPSHOT_MAX_BYTES) fail("too_large");
}
