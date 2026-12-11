// Scenario personalization: typed, serializable answers and a deterministic applicability match. No AI call, no rules
// engine, no dependency graph: a claim's optional `when` is matched dimension by dimension against the selected answers.
import { z } from "zod";
import { AUDIENCES, DATA_MODES, INTEGRATION_TYPES, type Ledger, type Claim, type When } from "../evidence/ledger.ts";

export const ScenarioSchema = z.object({
  capability: z.string().min(1).optional(),
  audience: z.enum(AUDIENCES).optional(),
  data: z.enum(DATA_MODES).optional(),
  integration: z.enum(INTEGRATION_TYPES).optional(),
}).strict();
export type Scenario = z.infer<typeof ScenarioSchema>;

export type Applicability = "match" | "no_match" | "unresolved";

/** The scenario dimensions, in the one order used for matching and share addresses. */
export const SCENARIO_KEYS = ["capability", "audience", "integration", "data"] as const;

/** match: every constrained dimension is answered and included; no_match: an answered dimension excludes it; else unresolved. */
export function matchWhen(when: When | undefined, s: Scenario): Applicability {
  if (!when) return "match";
  let unresolved = false;
  for (const k of SCENARIO_KEYS) {
    const allowed = when[k] as string[] | undefined;
    if (!allowed || allowed.length === 0) continue;
    const answer = s[k] as string | undefined;
    if (answer === undefined) unresolved = true;
    else if (!allowed.includes(answer)) return "no_match";
  }
  return unresolved ? "unresolved" : "match";
}

export interface CapabilityOption { id: string; scopes: string[]; claimIds: string[]; text: string; label: string }

/** The provider's own description of the scope where code read it, otherwise the capability id in words. */
function labelFor(id: string, scope: string, text: string): string {
  const prefix = `Scope ${scope}: `;
  const words = text.startsWith(prefix) ? text.slice(prefix.length).replace(/\.$/, "") : id.replace(/_/g, " ");
  return words.length > 80 ? `${words.slice(0, 77).replace(/\s+\S*$/, "")}…` : words;
}

/** Capability-to-scope mappings that survived validation and are currently effective. */
export function capabilityOptions(ledger: Ledger): CapabilityOption[] {
  const by = new Map<string, CapabilityOption>();
  for (const c of ledger.claims) {
    const g = c.gate;
    if (!g || g.kind !== "scope_mapping" || !g.capabilityId || !g.scopes?.length) continue;
    if (c.validation.outcome !== "validated" || c.policy.status !== "current") continue;
    const o = by.get(g.capabilityId) ?? { id: g.capabilityId, scopes: [], claimIds: [], text: c.text, label: labelFor(g.capabilityId, g.scopes[0]!, c.text) };
    o.scopes = [...new Set([...o.scopes, ...g.scopes])].sort();
    o.claimIds.push(c.id);
    by.set(g.capabilityId, o);
  }
  return [...by.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function parseScenario(raw: unknown): Scenario { return ScenarioSchema.parse(raw ?? {}); }

/** Stable, URL-safe serialization of the answers (for Phase 2D share links to consume; nothing is stored here). */
export function serializeScenario(s: Scenario): string {
  return SCENARIO_KEYS.filter((k) => s[k] !== undefined).map((k) => `${k}=${encodeURIComponent(String(s[k]))}`).join("&");
}

export type { Claim };
