// Permitted-metadata Composio lookup. DISABLED BY DEFAULT: Composio's terms restrict derivative use and data
// gathering, and no permission to reuse its metadata has been obtained. When enabled it makes ONE read-only GET and returns only a few
// derived facts; raw responses are never returned, stored or republished. Never fatal; absence is not evidence.
import { SERVICE_ROUTES, SERVICE_RULES, type LaneRules, type ServiceRoute } from "../net/policy.ts";
import type { RunGovernor } from "../net/governor.ts";
import { NetworkPolicyError } from "../net/transport.ts";
import { LimitError } from "../net/governor.ts";
import type { z } from "zod";
import type { ComposioStatusSchema } from "../research/types.ts";

export type ComposioLookup = z.infer<typeof ComposioStatusSchema>;
export interface ComposioOptions { enabled: boolean; apiKey?: string; baseUrl?: string; rules?: LaneRules; routes?: readonly ServiceRoute[] }

const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

export async function lookupComposio(identity: { canonicalName?: string }, gov: RunGovernor, o: ComposioOptions): Promise<ComposioLookup> {
  if (!o.enabled) return { status: "disabled", reason: "disabled_by_default_reuse_rights_unresolved" };
  if (!o.apiKey) return { status: "skipped", reason: "no_api_key_configured" };
  const slug = slugify(identity.canonicalName ?? "");
  if (!slug) return { status: "skipped", reason: "no_canonical_name" };
  const base = (o.baseUrl ?? "https://backend.composio.dev").replace(/\/$/, "");
  try {
    const res = await gov.fetch(`${base}/api/v3.1/toolkits/${slug}`, { kind: "service", rules: o.rules ?? SERVICE_RULES, routes: o.routes ?? SERVICE_ROUTES, headers: { "x-api-key": o.apiKey, accept: "application/json" }, timeoutMs: 10_000 });
    if (res.status === 404) return { status: "ok", found: false, reason: "not_in_catalog_is_not_evidence_of_no_oauth" };
    if (res.status !== 200) return { status: "failed", reason: `http_${res.status}` };
    let j: any;
    try { j = JSON.parse(res.body.toString("utf8")); } catch { return { status: "failed", reason: "malformed_response" }; }
    const schemes = Array.isArray(j?.composio_managed_auth_schemes) ? j.composio_managed_auth_schemes.filter((s: unknown): s is string => typeof s === "string") : [];
    return { status: "ok", found: true, reason: "metadata_read_not_stored", toolsCount: Number(j?.meta?.tools_count ?? 0), triggersCount: Number(j?.meta?.triggers_count ?? 0), authSchemes: schemes };
  } catch (e) {
    const code = e instanceof NetworkPolicyError ? e.reason : e instanceof LimitError ? `limit_${e.code}` : "error";
    return { status: "failed", reason: code };
  }
}
