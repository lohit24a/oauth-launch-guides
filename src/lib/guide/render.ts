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
const production = (label: string): Record<Verdict, string> => ({
  self_service: `The documented route is open for ${lower(label)}.`,
  conditional: `${label} is possible once the documented prerequisites are met.`,
  approval_required: `${label} requires approval.`,
  restricted_access: `${label} requires restricted or partner access.`,
  not_supported: `${label} with your own app is not supported.`,
  unknown: `What ${lower(label)} requires is not yet established.`,
});
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** What the second stage means for the people who will connect. */
export function launchLabel(audience?: string): string {
  return audience === "organization" ? "Launch to your organization" : audience === "developer" ? "Use by you and your testers" : "Public launch";
}

interface Fact { text: string; claimIds: string[] }
interface StageFacts { verdict: Verdict; approvals: unknown[]; credential?: Fact; exemptions?: Fact[]; noApprovalStated?: Fact; prerequisites?: unknown[]; conditional?: Array<Fact & { trigger?: string }>; blockers?: Fact[]; /** Live: validated statements that this stage is open. */ access?: Fact[]; /** Live: the requirement that could not be verified. */ openItem?: string }
/** Known facts are stated even when the rest of that stage is not established. */
const stageSentence = (templates: Record<Verdict, string>, f: StageFacts, subject: string, live = false) => {
  if (f.verdict === "conditional" && f.conditional?.length) {
    // the open condition leads: it is what decides whether anything more is needed
    const conditions = f.conditional.slice(0, 2).map((c) => `If ${c.trigger}: ${sentence(c.text)}`).join(" ");
    return `${subject} is possible${f.prerequisites?.length ? " once the documented prerequisites are met" : ""}. ${conditions}${live && f.conditional.length > 2 ? " Further conditions are listed below." : ""}`;
  }
  if (f.verdict !== "unknown") return templates[f.verdict];
  // live guides: a validated conditional requirement is established information even when the route's verdict is not (reviewed guides keep their approved sentences)
  const known = live ? (f.conditional ?? []).filter((c) => c.trigger).slice(0, 2).map((c) => ` If ${c.trigger}: ${sentence(c.text)}`).join("") : "";
  if (f.approvals.length) return `${subject} requires approval; its other requirements are not yet established.${known}`;
  // an established restriction or unavailability is stated even when something higher could not be verified
  const limit = (f.blockers ?? [])[0];
  if (limit) return `${subject} is limited: ${sentence(limit.text)} Its other requirements are not yet established.${known}`;
  // live guides: validated access is a fact the reader needs even when another requirement is still open
  if (live && f.access?.length) return `Documented: ${sentence(f.access[0]!.text)} ${f.openItem ? `Still open for ${lower(subject)}: ${sentence(f.openItem)}` : `Whether other requirements apply to ${lower(subject)} is not yet confirmed.`}${known}`;
  if (live && f.openItem) return `Still open for ${lower(subject)}: ${sentence(f.openItem)}${known}`;
  if (f.credential) return (subject === "Testing" ? "You can register an app, but test access is not yet confirmed." : `Whether review or other limits apply to ${lower(subject)} is not yet confirmed.`) + known;
  return templates.unknown + known;
};
const sentence = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

export function verdictSentence(app: string, test: StageFacts, prodIn: StageFacts, capability?: string, audience?: string, live = false): string {
  // a live condition already stated for an Unknown testing stage is not repeated for the launch
  const stated = new Set(live && test.verdict === "unknown" ? (test.conditional ?? []).slice(0, 2).map((c) => c.claimIds.join()) : []);
  let prod: StageFacts = stated.size ? { ...prodIn, conditional: (prodIn.conditional ?? []).filter((c) => !stated.has(c.claimIds.join())) } : prodIn;
  // live: when both stages are open, the same documented statement or open item is said once
  if (live && test.verdict === "unknown" && prod.verdict === "unknown") {
    const sameAccess = !!test.access?.[0] && prod.access?.[0]?.claimIds.join() === test.access[0].claimIds.join();
    const sameItem = !!prod.openItem && prod.openItem === test.openItem;
    prod = { ...prod, ...(sameAccess ? { access: [] } : {}), ...(sameItem ? { openItem: "the same requirement" } : {}) };
  }
  const lead = capability ? `${app} (${capability.replace(/_/g, " ")}): ` : `${app}: `;
  // exemptions are quoted as documented; "no approval needed" only when a source says so without limitation
  const facts = new Map([...(test.exemptions ?? []), ...(prod.exemptions ?? [])].map((e) => [e.claimIds.join(), e.text]));
  const general = prod.noApprovalStated ?? test.noApprovalStated;
  if (general) facts.set(general.claimIds.join(), general.text);
  const documented = [...facts.values()].slice(0, 2).map((t) => `Documented: ${sentence(t)}`).join(" ");
  const label = launchLabel(audience);
  const open = (f: StageFacts) => (f.verdict === "conditional" && f.conditional?.length ? f.conditional.map((c) => c.claimIds.join()).join("|") : null);
  // the same open condition on both stages is said once
  const both = open(test) !== null && open(test) === open(prod) && !test.prerequisites?.length === !prod.prerequisites?.length;
  // a condition already stated for testing is not repeated for the launch
  const said = new Set(open(test) !== null ? test.conditional!.map((c) => c.claimIds.join()) : []);
  const rest = prod.verdict === "conditional" ? (prod.conditional ?? []).filter((c) => !said.has(c.claimIds.join())) : [];
  const repeats = prod.verdict === "conditional" && rest.length < (prod.conditional?.length ?? 0);
  const launch = repeats
    ? `${label} is possible${prod.prerequisites?.length ? " once the documented prerequisites are met" : ""}; the condition above applies too.${rest.slice(0, 2).map((c) => ` If ${c.trigger}: ${sentence(c.text)}`).join("")}${live && rest.length > 2 ? " Further conditions are listed below." : ""}`
    : stageSentence(production(label), prod, label, live);
  const stages = both
    ? stageSentence(TEST, test, `Testing and ${lower(label)}`, live).replace(" is possible", " are possible")
    : `${stageSentence(TEST, test, "Testing", live)} ${launch}`;
  // a condition lying beside a Self-service route is stated once, after the verdicts
  const beside = new Map([test, prod].filter((f) => f.verdict === "self_service").flatMap((f) => f.conditional ?? []).map((c) => [c.claimIds.join(), ` If ${c.trigger}: ${sentence(c.text)}`]));
  const assumption = beside.size ? ` That assumes the following does not apply to your app.${[...beside.values()].join("")}` : "";
  return `${lead}${stages}${assumption}${documented ? ` ${documented}` : ""}`;
}

export const SHORT: Record<Verdict, string> = { self_service: "no approval identified", conditional: "possible with conditions", approval_required: "approval required", restricted_access: "restricted access", not_supported: "not supported", unknown: "not established" };

/** The headline when the answers still decide the outcome: what differs, never an assumed answer. */
export function dependsSentence(app: string, stages: Array<{ label: string; verdicts: Verdict[] }>): string {
  const parts = stages.map((s) => {
    const distinct = [...new Set(s.verdicts)];
    return distinct.length === 1 ? `${s.label}: ${SHORT[distinct[0]!]}.` : `${s.label}: depends on your answers (${distinct.map((v) => SHORT[v]).join(", or ")}).`;
  });
  return `${app}: ${parts.join(" ")}`;
}

const REASON_TEXT: Record<string, string> = {
  no_route_viability_evidence: "no validated evidence that this route can be used",
  setup_requirements_not_assessed: "setup requirements were not assessed in this run, so one may be missing",
  no_testing_access_statement: "no official statement that testing is open to your app",
  no_public_use_statement: "no official statement about who may use your app publicly or whether review applies",
  prerequisite_without_viability_evidence: "a prerequisite is documented but the route's viability is not established",
  applicability_unresolved: "the answer depends on a scenario choice that has not been made",
  open_requirement: "a stated requirement could not be verified",
};

/** Live guides: an item the checks rejected keeps blocking, but is never named by the kind it claimed (that was not established). */
export const UNCONFIRMED_ACTION = "An applicable requirement could not be confirmed from the available evidence.";
export const UNCONFIRMED_GAP = "an applicable requirement could not be established";
const MISSING_EVIDENCE = new Set(["no_route_viability_evidence", "setup_requirements_not_assessed", "no_testing_access_statement", "no_public_use_statement", "prerequisite_without_viability_evidence"]);
/** A route reason that names evidence nobody found (a question someone can answer), not an unverified statement. */
export const isMissingEvidence = (reason: string) => MISSING_EVIDENCE.has(reason) || reason.startsWith("coverage_missing:");

const KIND_TEXT: Record<string, string> = {
  scope_mapping: "the permissions needed", mandatory_approval: "a required approval", security_assessment: "a security assessment",
  restricted_access: "restricted or partner access", route_unavailable: "whether the route exists", prerequisite: "a prerequisite", paid_tier: "a paid plan",
};
/** Plain words for the kinds a live guide would otherwise print as internal names (reviewed wording is approved as is). */
const LIVE_KIND_TEXT: Record<string, string> = { route_available: "how to get app credentials", no_approval_required: "whether approval is needed", wait_time: "how long approval takes", effort_time: "how long setup takes", managed_property: "the managed integration" };
const about = (kind: string | undefined, live: boolean) => (kind ? (live ? LIVE_KIND_TEXT[kind] : undefined) ?? KIND_TEXT[kind] ?? kind.replace(/_/g, " ") : "a requirement");

export function humanizeReason(code: string, kind?: string, live = false): string {
  if (REASON_TEXT[code]) return REASON_TEXT[code]!;
  if (code.startsWith("coverage_missing:")) return `not yet established: ${code.slice("coverage_missing:".length).replace(".", " / ").replace(/_/g, " ")}`;
  if (code.startsWith("higher_severity_unresolved:")) return `a possible statement about ${about(code.slice("higher_severity_unresolved:".length), live)} could not be verified`;
  if (code.startsWith("unresolved_critical_candidate:")) return `a statement about ${about(code.slice("unresolved_critical_candidate:".length), live)} could not be verified`;
  if (live && (code.startsWith("unresolved:rejected_access_layer_") || code.startsWith("unresolved:unvalidated_access"))) return "a statement about who may use your app was found but could not be verified";
  if (code.startsWith("unresolved:rejected_layer_")) return `a statement about ${about(kind, live)} was found but did not pass the evidence checks`;
  if (code.startsWith("unresolved:unvalidated")) return `a statement about ${about(kind, live)} could not be verified`;
  if (code.startsWith("unresolved:conflicted")) return `official sources disagree about ${about(kind, live)}`;
  if (code.startsWith("unresolved:")) return `it is not clear whether a documented condition about ${about(kind, live)} applies to your case`;
  return code.replace(/[:_]/g, " ");
}

export const routeLabel = (r: string) => (r === "own_test" ? "own app for testing" : r === "own_production" ? "own app for production" : "managed OAuth");
export { VERDICT_NAMES };
