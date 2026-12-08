// Builds ledger claims directly (already shaped like validated output) for the policy, semantic and decision tests.
import type { Claim, GateFact } from "../../src/lib/evidence/ledger.ts";
import { SRC, T } from "./packet.ts";

let counter = 0;
export function resetClaimIds() { counter = 0; }

export function mkClaim(over: Partial<Omit<Claim, "gate" | "policy">> & { gate?: GateFact; policy?: Partial<Claim["policy"]> } = {}): Claim {
  counter++;
  const hex = counter.toString(16).padStart(8, "0");
  const { gate, policy, ...rest } = over;
  const claim: Claim = {
    id: `C-${hex}`, key: `k${counter}`, field: "production", topic: "gate", text: "A mandatory review precedes launch.", label: "Sourced",
    evidence: [{ kind: "source", sourceId: SRC.official, quote: T.review, retrievedAt: "2026-12-06T10:00:00.000Z" }],
    policy: { status: "current", ...policy }, critical: true,
    provenance: { origin: "normalization" },
    validation: { layers: { schema: "pass", source: "pass", quote_numeric: "pass", observation: "n/a", semantic: "pass" }, outcome: "validated", reasons: [] },
    ...rest,
  };
  if (gate) claim.gate = gate;
  return claim;
}

/** A validated gate claim for a route. */
export function gateClaim(kind: GateFact["kind"], route: GateFact["route"], extra: Partial<GateFact> = {}, over: Parameters<typeof mkClaim>[0] = {}): Claim {
  const topic = kind === "wait_time" || kind === "effort_time" ? "timeline" : kind === "cost" || kind === "paid_tier" ? "cost" : kind === "scope_mapping" ? "scope_mapping" : kind.startsWith("managed_") ? "managed_property" : "gate";
  // a registration statement is a different passage from a statement about access or approval
  const registration = kind === "route_available" ? { evidence: [{ kind: "source" as const, sourceId: SRC.official, quote: T.register, retrievedAt: "2026-12-06T10:00:00.000Z" }] } : {};
  return mkClaim({ topic, text: `${kind} for ${route}`, gate: { kind, route, ...extra }, ...registration, ...over });
}
