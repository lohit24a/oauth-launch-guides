// Plain counts over a ledger for reports and the CLI: accepted, rejected-by-layer, unvalidated and Unknown claims.
import type { Ledger } from "./ledger.ts";

export function summarizeLedger(l: Ledger) {
  const byLabel: Record<string, number> = { Tested: 0, Sourced: 0, Reported: 0, Unknown: 0 };
  let validated = 0, unvalidated = 0;
  for (const c of l.claims) {
    if (c.label !== "Unknown" && c.validation.outcome === "validated") { validated++; byLabel[c.label] = (byLabel[c.label] ?? 0) + 1; }
    else if (c.validation.outcome === "unvalidated") unvalidated++;
    else if (c.label === "Unknown") byLabel["Unknown"] = (byLabel["Unknown"] ?? 0) + 1;
  }
  const rejectedByLayer: Record<number, number> = {};
  for (const r of l.rejected) rejectedByLayer[r.layer] = (rejectedByLayer[r.layer] ?? 0) + 1;
  const critical = l.claims.filter((c) => c.critical);
  return {
    claims: l.claims.length, validated, unvalidated, unknownClaims: byLabel["Unknown"] ?? 0, byLabel,
    rejected: l.rejected.length, rejectedByLayer,
    critical: { total: critical.length, validated: critical.filter((c) => c.validation.outcome === "validated").length, unvalidated: critical.filter((c) => c.validation.outcome === "unvalidated").length, rejected: l.rejected.filter((r) => r.critical).length },
    fields: Object.fromEntries(l.fields.map((f) => [f.field, f.status])),
  };
}
