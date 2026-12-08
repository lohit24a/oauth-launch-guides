// Deterministic rendering: fixed templates over validated facts. No AI writing call and no independent narrative facts:
// every sentence is built from verdict categories and claim texts that already exist in the ledger.
import { VERDICT_NAMES, type Verdict } from "./types.ts";

const TEST: Record<Verdict, string> = {
  self_service: "You can start testing with your own app.",
  conditional: "You can test once the documented prerequisites are met.",
  approval_required: "Testing requires approval.",
  restricted_access: "Testing requires restricted or partner access.",
  not_supported: "Testing with your own app is not supported.",
  unknown: "Whether you can test without approval is not yet established.",
};
const PRODUCTION: Record<Verdict, string> = {
  self_service: "The documented route is open for public launch.",
  conditional: "Public launch is possible once the documented prerequisites are met.",
  approval_required: "Public launch requires approval.",
  restricted_access: "Public launch requires restricted or partner access.",
  not_supported: "Public launch with your own app is not supported.",
  unknown: "What public launch requires is not yet established.",
};

interface Fact { text: string; claimIds: string[] }
interface StageFacts { verdict: Verdict; approvals: unknown[]; credential?: Fact; exemptions?: Fact[]; noApprovalStated?: Fact }
/** Known facts are stated even when the rest of that stage is not established. */
const stageSentence = (templates: Record<Verdict, string>, f: StageFacts, subject: "Testing" | "Public launch") => {
  if (f.verdict !== "unknown") return templates[f.verdict];
  if (f.approvals.length) return `${subject} requires approval; its other requirements are not yet established.`;
  if (f.credential) return subject === "Testing" ? "You can register an app, but test access is not yet confirmed." : "Who may use your app publicly, and whether review applies, is not yet confirmed.";
  return templates.unknown;
};
const sentence = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

export function verdictSentence(app: string, test: StageFacts, prod: StageFacts, capability?: string): string {
  const lead = capability ? `${app} (${capability.replace(/_/g, " ")}): ` : `${app}: `;
  // exemptions are quoted as documented; "no approval needed" only when a source says so without limitation
  const facts = new Map([...(test.exemptions ?? []), ...(prod.exemptions ?? [])].map((e) => [e.claimIds.join(), e.text]));
  const general = prod.noApprovalStated ?? test.noApprovalStated;
  if (general) facts.set(general.claimIds.join(), general.text);
  const documented = [...facts.values()].slice(0, 2).map((t) => `Documented: ${sentence(t)}`).join(" ");
  return `${lead}${stageSentence(TEST, test, "Testing")} ${stageSentence(PRODUCTION, prod, "Public launch")}${documented ? ` ${documented}` : ""}`;
}

const REASON_TEXT: Record<string, string> = {
  no_route_viability_evidence: "no validated evidence that this route can be used",
  setup_requirements_not_assessed: "setup requirements were not assessed in this run, so one may be missing",
  no_testing_access_statement: "no official statement that testing is open to your app",
  no_public_use_statement: "no official statement about who may use your app publicly or whether review applies",
  prerequisite_without_viability_evidence: "a prerequisite is documented but the route's viability is not established",
  applicability_unresolved: "the answer depends on a scenario choice that has not been made",
};

const KIND_TEXT: Record<string, string> = {
  scope_mapping: "the permissions needed", mandatory_approval: "a required approval", security_assessment: "a security assessment",
  restricted_access: "restricted or partner access", route_unavailable: "whether the route exists", prerequisite: "a prerequisite", paid_tier: "a paid plan",
};
const about = (kind?: string) => (kind ? KIND_TEXT[kind] ?? kind.replace(/_/g, " ") : "a requirement");

export function humanizeReason(code: string, kind?: string): string {
  if (REASON_TEXT[code]) return REASON_TEXT[code]!;
  if (code.startsWith("coverage_missing:")) return `not yet established: ${code.slice("coverage_missing:".length).replace(".", " / ").replace(/_/g, " ")}`;
  if (code.startsWith("higher_severity_unresolved:")) return `a possible statement about ${about(code.slice("higher_severity_unresolved:".length))} could not be verified`;
  if (code.startsWith("unresolved_critical_candidate:")) return `a statement about ${about(code.slice("unresolved_critical_candidate:".length))} could not be verified`;
  if (code.startsWith("unresolved:rejected_layer_")) return `a statement about ${about(kind)} was found but did not pass the evidence checks`;
  if (code.startsWith("unresolved:unvalidated")) return `a statement about ${about(kind)} could not be verified`;
  if (code.startsWith("unresolved:conflicted")) return `official sources disagree about ${about(kind)}`;
  if (code.startsWith("unresolved:")) return `it is not clear whether a documented condition about ${about(kind)} applies to your case`;
  return code.replace(/[:_]/g, " ");
}

export const routeLabel = (r: string) => (r === "own_test" ? "own app for testing" : r === "own_production" ? "own app for production" : "managed OAuth");
export { VERDICT_NAMES };
