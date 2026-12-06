// The ten research fields, RE-DERIVED from validated claims (the Phase 2A status is only a hint). A component counts
// only when a VALIDATED claim covers it; unvalidated critical claims, rejected claims and Unknown claims never do.
import { FIELD_IDS, FIELD_SPECS, type ResearchPacket } from "../research/types.ts";
import type { Claim, LedgerField } from "./ledger.ts";

export function deriveFields(claims: Claim[], phase2a?: ResearchPacket["fields"]): LedgerField[] {
  return FIELD_IDS.map((field) => {
    const spec = FIELD_SPECS[field];
    const mine = claims.filter((c) => c.field === field);
    const covering = mine.filter((c) => c.validation.outcome === "validated" && c.label !== "Unknown");
    const components = spec.components.map((comp) => {
      const hit = covering.filter((c) => c.component === comp.id);
      const status: "satisfied" | "not_applicable" | "missing" = hit.some((c) => (c.componentStatus ?? "satisfied") === "satisfied") ? "satisfied" : hit.length ? "not_applicable" : "missing";
      return { id: comp.id, label: comp.label, status, claimIds: hit.map((c) => c.id) };
    });
    const done = components.filter((c) => c.status !== "missing").length;
    const status: LedgerField["status"] = done === components.length ? "supported" : done > 0 || covering.length > 0 ? "partial" : "unresolved";
    const prior = phase2a?.find((f) => f.field === field);
    return { field, title: spec.title, completionCondition: spec.condition, status, components, claimIds: mine.filter((c) => c.validation.outcome !== "rejected").map((c) => c.id), ...(prior ? { phase2aStatus: prior.status } : {}) };
  });
}
