// Snapshot storage. The Supabase client uses the existing credentialed service lane (host + path allowlist, no
// redirects); the secret key is server-only and travels only in the `apikey` header. No update or delete exists.
import { SERVICE_RULES, type LaneRules, type ServiceRoute } from "../net/policy.ts";
import { transportFetch, type TransportDeps } from "../net/transport.ts";
import { SnapshotSchema, contentSha, type Snapshot } from "./snapshot.ts";

export interface SnapshotStore {
  readonly kind: "production" | "memory";
  /** Resolves with the share id only once the row is confirmed (existing id for identical curated content). */
  save(shareId: string, snapshot: Snapshot, sha: string): Promise<string>;
  get(shareId: string): Promise<Snapshot | null>;
}

export const isShareId = (s: string): boolean => /^[A-Za-z0-9_-]{22,64}$/.test(s);

export class MemoryStore implements SnapshotStore {
  readonly kind = "memory" as const;
  private readonly rows = new Map<string, { snapshot: Snapshot; sha: string }>();
  async save(shareId: string, snapshot: Snapshot, sha: string): Promise<string> {
    for (const [id, r] of this.rows) if (r.sha === sha) return id;
    if (this.rows.has(shareId)) throw new Error("persist_duplicate_id");
    this.rows.set(shareId, { snapshot: structuredClone(snapshot), sha });
    return shareId;
  }
  async get(shareId: string): Promise<Snapshot | null> { const r = this.rows.get(shareId); return r ? structuredClone(r.snapshot) : null; }
}

export function supabaseRoutes(host: string): ServiceRoute[] {
  return [
    { host, method: "POST", path: /^\/rest\/v1\/guide_snapshots$/ },
    { host, method: "GET", path: /^\/rest\/v1\/guide_snapshots$/ },
    { host, method: "POST", path: /^\/rest\/v1\/rpc\/(reserve_generation|finish_generation)$/ },
  ];
}

export interface SupabaseOptions { url: string; secretKey: string; rules?: LaneRules; routes?: readonly ServiceRoute[]; deps?: TransportDeps; timeoutMs?: number }

/** One allowlisted REST call. Error messages never include response bodies or key material. */
export async function supabaseCall(o: SupabaseOptions, method: "GET" | "POST", pathAndQuery: string, body?: unknown, extra: Record<string, string> = {}): Promise<{ status: number; json: unknown }> {
  const base = new URL(o.url);
  const routes = o.routes ?? supabaseRoutes(base.hostname);
  const res = await transportFetch(
    `${base.origin}${pathAndQuery}`,
    { method, headers: { apikey: o.secretKey, accept: "application/json", ...(body !== undefined ? { "content-type": "application/json" } : {}), ...extra }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), timeoutMs: o.timeoutMs ?? 10_000, maxBytes: 3 * 1024 * 1024 },
    o.rules ?? SERVICE_RULES, o.deps, routes,
  );
  let json: unknown = null;
  try { json = JSON.parse(res.body.toString("utf8")); } catch { json = null; }
  return { status: res.status, json };
}

export function supabaseFromEnv(env: Record<string, string | undefined>): SupabaseOptions | null {
  const url = env["SUPABASE_URL"], secretKey = env["SUPABASE_SECRET_KEY"];
  if (!url || !secretKey) return null;
  try { const u = new URL(url); if (u.protocol !== "https:" || !/^[a-z0-9]+\.supabase\.co$/.test(u.hostname)) return null; } catch { return null; }
  return { url, secretKey };
}

export class SupabaseStore implements SnapshotStore {
  readonly kind = "production" as const;
  private readonly o: SupabaseOptions;
  constructor(o: SupabaseOptions) { this.o = o; }

  async save(shareId: string, s: Snapshot, sha: string): Promise<string> {
    const row = {
      share_id: shareId, schema_version: s.schemaVersion, evaluation_date: s.evaluationDate, review_status: s.reviewStatus,
      curated_slug: s.curated?.slug ?? null, curated_version: s.curated?.version ?? null,
      app_name: s.identity.canonicalName, app_provider: s.identity.provider ?? null, homepage_url: s.identity.homepageUrl, entity_key: s.identity.entityKey,
      scenario: {}, snapshot: s, content_sha256: sha,
    };
    const r = await supabaseCall(this.o, "POST", "/rest/v1/guide_snapshots?select=share_id", row, { prefer: "return=representation" });
    if (r.status === 409 && s.reviewStatus === "reviewed") {
      const existing = await supabaseCall(this.o, "GET", `/rest/v1/guide_snapshots?content_sha256=eq.${sha}&select=share_id&limit=1`);
      const id = Array.isArray(existing.json) ? (existing.json[0] as { share_id?: string } | undefined)?.share_id : undefined;
      if (existing.status === 200 && id) return id;
    }
    if (r.status !== 201) throw new Error(`persist_http_${r.status}`);
    const confirmed = Array.isArray(r.json) ? (r.json[0] as { share_id?: string } | undefined)?.share_id : undefined;
    if (confirmed !== shareId) throw new Error("persist_not_confirmed");
    return shareId;
  }

  async get(shareId: string): Promise<Snapshot | null> {
    if (!isShareId(shareId)) return null;
    const r = await supabaseCall(this.o, "GET", `/rest/v1/guide_snapshots?share_id=eq.${shareId}&select=snapshot,content_sha256&limit=1`);
    if (r.status !== 200 || !Array.isArray(r.json)) throw new Error(`persist_http_${r.status}`);
    const row = r.json[0] as { snapshot?: unknown; content_sha256?: string } | undefined;
    if (!row) return null;
    const parsed = SnapshotSchema.safeParse(row.snapshot);
    if (!parsed.success || contentSha(parsed.data) !== row.content_sha256) throw new Error("persist_integrity_check_failed");
    return parsed.data;
  }
}
