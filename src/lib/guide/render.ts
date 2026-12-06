// Deterministic rendering: fixed templates over validated facts. No AI writing call and no independent narrative facts:
// every sentence is built from verdict categories and claim texts that already exist in the ledger.
import { VERDICT_NAMES, type Verdict } from "./types.ts";

const PHRASE: Record<Verdict, string> = {
  self_service: "can be set up without provider approval",
  conditional: "is possible once the documented prerequisites are met",
  approval_required: "requires provider approval",
  restricted_access: "requires restricted or partner access",
  not_supported: "is not supported",
  unknown: "cannot be confirmed from validated evidence",
};

export function verdictSentence(app: string, test: Verdict, prod: Verdict, managed: Verdict, managedNotChecked: boolean, capability?: string): string {
  const managedPhrase = managedNotChecked ? "was not checked" : managed === "not_supported" ? "is not available for this application" : managed === "unknown" ? "could not be confirmed" : PHRASE[managed];
  const lead = capability ? `${app} (${capability}): ` : `${app}: `;
  return `${lead}your own app for testing ${PHRASE[test]}. Going to production ${PHRASE[prod]}. Managed OAuth ${managedPhrase}.`;
}

const REASON_TEXT: Record<string, string> = {
  no_route_viability_evidence: "no validated evidence that this route can be used",
  no_evidence_that_no_approval_is_needed: "no validated statement that no approval is needed (silence is not evidence)",
  prerequisite_without_viability_evidence: "a prerequisite is documented but the route's viability is not established",
  applicability_unresolved: "the answer depends on a scenario choice that has not been made",
};

export function humanizeReason(code: string): string {
  if (REASON_TEXT[code]) return REASON_TEXT[code]!;
  if (code.startsWith("coverage_missing:")) return `not yet established: ${code.slice("coverage_missing:".length).replace(".", " / ").replace(/_/g, " ")}`;
  if (code.startsWith("higher_severity_unresolved:")) return `a possible ${code.slice("higher_severity_unresolved:".length).replace(/_/g, " ")} could not be validated`;
  if (code.startsWith("unresolved_critical_candidate:")) return `a critical fact (${code.slice("unresolved_critical_candidate:".length).replace(/_/g, " ")}) could not be validated`;
  if (code.startsWith("unresolved:")) return `an unresolved critical fact (${code.slice("unresolved:".length).replace(/[:_]/g, " ")})`;
  return code.replace(/[:_]/g, " ");
}

export const routeLabel = (r: string) => (r === "own_test" ? "own app for testing" : r === "own_production" ? "own app for production" : "managed OAuth");
export { VERDICT_NAMES };
