// Deterministic decision engine (Part 2C): TypeScript only, no AI call, no numeric scores, no rules framework.
// It reads the validated ledger, the selected scenario and an explicit evaluation date, and computes per-route verdicts
// (the six categories of master document §4), two-stage timelines and managed suitability from the SAME claims.
import type { Claim, GateFact, GateKind, Ledger, Rejected, Route } from "../evidence/ledger.ts";
import { FIELD_SPECS, type FieldId } from "../research/types.ts";
import { capabilityOptions, matchWhen, type Scenario } from "./scenario.ts";
import { humanizeReason } from "./render.ts";
import { PROPERTY_NAMES, VERDICT_NAMES, type Managed, type RangeOut, type Ref, type RouteResult, type Timeline, type Verdict } from "./types.ts";

const BLOCKER_RANK: Partial<Record<GateKind, number>> = { route_unavailable: 5, restricted_access: 4, mandatory_approval: 3, security_assessment: 3, prerequisite: 2, paid_tier: 2 };
const VERDICT_RANK: Record<Verdict, number> = { not_supported: 5, restricted_access: 4, approval_required: 3, conditional: 2, self_service: 1, unknown: 0 };
const GOVERNING_FIELD: Record<Route, FieldId> = { own_test: "testing", own_production: "production", managed: "managed_oauth" };
const rank = (k: GateKind | undefined) => (k ? BLOCKER_RANK[k] ?? 0 : 0);

export interface Unresolved { reason: string; kind?: GateKind; rank: number; claimIds: string[] }
interface Blocker extends Ref { rank: number; route: Route }
export interface RouteEval { result: RouteResult; active: Claim[]; blockers: Blocker[]; unresolved: Unresolved[] }

const ref = (c: Claim): Ref => ({ text: c.text, claimIds: [c.id], ...(c.gate?.approver ? { approver: c.gate.approver } : {}), ...(c.gate?.trigger ? { trigger: c.gate.trigger } : {}) });
/** Gate kinds that state a requirement or restriction (as opposed to viability, timing, scope or managed facts). */
const REQUIREMENT_KINDS = new Set<GateKind>(["prerequisite", "paid_tier", "mandatory_approval", "security_assessment", "restricted_access", "route_unavailable"]);
const onRoute = (g: GateFact | undefined, route: Route) => !!g && (g.route === route || g.route === "any");

function registrationClaim(ledger: Ledger): Claim | undefined {
  return ledger.claims.find((c) => c.field === "registration" && c.component === "registration_path" && c.validation.outcome === "validated" && c.label !== "Unknown" && (c.componentStatus ?? "satisfied") === "satisfied");
}

/** The retrieved official page a person should open first: authorization docs, then developer docs, then the homepage. */
function bestOfficialPage(ledger: Ledger): string {
  const official = ledger.sourceRefs.filter((r) => r.class === "official" && r.url.startsWith("https://")).map((r) => r.url);
  return official.find((u) => /oauth|authori[sz]|authenticat/i.test(u)) ?? official.find((u) => /developer|\/docs|\/api(?:\/|$)/i.test(u)) ?? ledger.identity.homepageUrl ?? "see the identity section";
}

function nextActionFor(ledger: Ledger, verdict: Verdict, parts: { prereqs: Claim[]; approvals: Claim[]; restricted: Claim[]; unavailable: Claim[]; reasons: string[]; unresolved: Unresolved[] }): Ref {
  const reg = registrationClaim(ledger);
  switch (verdict) {
    case "self_service": return reg ? { text: `Follow the documented registration path: ${reg.text}`, claimIds: [reg.id] } : { text: `Open the provider's official developer documentation (${ledger.identity.homepageUrl ?? "see the identity section"}); no registration step was validated.`, claimIds: [] };
    case "conditional": return { text: `Satisfy the documented prerequisite first: ${parts.prereqs[0]!.text}`, claimIds: [parts.prereqs[0]!.id] };
    case "approval_required": return { text: `${parts.prereqs.length ? "Satisfy the documented prerequisites, then " : ""}prepare and submit the provider's required approval: ${parts.approvals[0]!.text}`, claimIds: [parts.approvals[0]!.id] };
    case "restricted_access": return { text: `Request the restricted or partner access this route requires: ${parts.restricted[0]!.text}`, claimIds: [parts.restricted[0]!.id] };
    case "not_supported": return { text: `This route is not supported (${parts.unavailable[0]?.text ?? "evidenced unavailability"}); use another route if one is established.`, claimIds: parts.unavailable[0] ? [parts.unavailable[0].id] : [] };
    default: {
      const first = parts.unresolved[0];
      return { text: `Check the provider's official documentation (${bestOfficialPage(ledger)}) before relying on this route: ${humanizeReason(parts.reasons[0] ?? "not_established", first?.kind)}.`, claimIds: first?.claimIds ?? [] };
    }
  }
}

function applicable(claims: Claim[], route: Route, s: Scenario) {
  const active: Claim[] = [], uncertain: Claim[] = [], conflicted: Claim[] = [], optionalPath: Claim[] = [];
  const current = claims.filter((c) => c.validation.outcome === "validated" && onRoute(c.gate, route) && c.policy.status === "current");
  // requirement keys the evidence establishes as OPTIONAL on this route (e.g. an optional marketplace listing)
  const optionalKeys = new Set(current.filter((c) => c.gate!.optional && c.gate!.requirement && matchWhen(c.conditions?.when, s) === "match").map((c) => c.gate!.requirement!));
  for (const c of claims) {
    if (c.validation.outcome !== "validated" || !onRoute(c.gate, route)) continue;
    if (c.policy.status === "conflicted") { conflicted.push(c); continue; }
    if (c.policy.status !== "current") continue; // upcoming (heads-up only), legacy and superseded never drive today's verdict
    const g = c.gate!;
    const a = matchWhen(c.conditions?.when, s);
    if (a === "no_match") continue;
    // A documented trigger that no scenario answer can decide: it applies only on the optional path it belongs to, or it
    // is unresolved. A trigger expressed through `when` and matched by the selection is enforced like any requirement.
    if (g.trigger && !g.optional && !c.conditions?.when) {
      if (g.requirement && optionalKeys.has(g.requirement)) optionalPath.push(c); else uncertain.push(c);
    } else if (a === "match") active.push(c);
    else uncertain.push(c);
  }
  return { active, uncertain, conflicted, optionalPath };
}

function unresolvedFor(ledger: Ledger, claims: Claim[], rejected: Rejected[], route: Route, uncertain: Claim[], conflicted: Claim[]): Unresolved[] {
  const out: Unresolved[] = [];
  for (const c of claims) if (c.validation.outcome !== "validated" && onRoute(c.gate, route)) out.push({ reason: `unvalidated:${c.validation.reasons[0] ?? "layer5"}`, kind: c.gate!.kind, rank: rank(c.gate!.kind), claimIds: [c.id] });
  for (const r of rejected) if (r.critical && r.gate && (r.gate.route === route || r.gate.route === "any")) out.push({ reason: `rejected_layer_${r.layer}:${r.reasons[0] ?? "rejected"}`, kind: r.gate.kind, rank: rank(r.gate.kind), claimIds: [] });
  for (const c of conflicted) out.push({ reason: "conflicted", kind: c.gate!.kind, rank: Math.max(rank(c.gate!.kind), ...c.policy.conflictsWith?.map((id) => rank(claims.find((x) => x.id === id)?.gate?.kind)) ?? [0]), claimIds: [c.id] });
  for (const cf of ledger.conflicts) {
    if (cf.status !== "unresolved_applicability") continue;
    const cs = cf.claimIds.map((id) => claims.find((c) => c.id === id)).filter((c): c is Claim => !!c && onRoute(c.gate, route));
    if (cs.length) out.push({ reason: "unresolved_applicability", kind: cs[0]!.gate!.kind, rank: Math.max(...cs.map((c) => rank(c.gate!.kind))), claimIds: cs.map((c) => c.id) });
  }
  for (const c of uncertain) out.push({ reason: "applicability_unresolved", kind: c.gate!.kind, rank: rank(c.gate!.kind), claimIds: [c.id] });
  return out;
}

export function evalOwnRoute(ledger: Ledger, claims: Claim[], rejected: Rejected[], route: "own_test" | "own_production", s: Scenario): RouteEval {
  const { active, uncertain, conflicted, optionalPath } = applicable(claims, route, s);
  const unresolved = unresolvedFor(ledger, claims, rejected, route, uncertain, conflicted);
  const required = active.filter((c) => !c.gate!.optional && c.gate!.approver !== "end_user"); // optional gates and user consent never block
  const of = (...kinds: GateKind[]) => required.filter((c) => kinds.includes(c.gate!.kind));
  const unavailable = of("route_unavailable"), restricted = of("restricted_access");
  const approvals = of("mandatory_approval", "security_assessment");
  const userConsent = active.filter((c) => c.gate!.approver === "end_user" && REQUIREMENT_KINDS.has(c.gate!.kind));
  const optionalGates = [...active.filter((c) => c.gate!.optional && REQUIREMENT_KINDS.has(c.gate!.kind)), ...optionalPath.filter((c) => REQUIREMENT_KINDS.has(c.gate!.kind))];
  const conditional = uncertain.filter((c) => c.gate!.trigger && REQUIREMENT_KINDS.has(c.gate!.kind));
  const prereqs = of("prerequisite", "paid_tier");
  const hasAvail = of("route_available").length > 0, hasNoApproval = of("no_approval_required").length > 0;
  const reasons: string[] = [];
  let verdict: Verdict = "unknown";
  if (unavailable.length) verdict = "not_supported";
  else if (restricted.length) verdict = "restricted_access";
  else if (approvals.length) verdict = "approval_required";
  else if (prereqs.length && !hasAvail) reasons.push("prerequisite_without_viability_evidence");
  else if (hasAvail && hasNoApproval) {
    // Self-service and Conditional differ only by documented prerequisites; BOTH are positive verdicts that assert no
    // approval gates the route, so both need the viability, no-approval evidence and critical-field coverage.
    const field = ledger.fields.find((f) => f.field === GOVERNING_FIELD[route])!;
    const missing = field.components.filter((c) => c.status === "missing").map((c) => `coverage_missing:${field.field}.${c.id}`);
    if (s.capability && !active.some((c) => c.gate!.kind === "scope_mapping" && c.gate!.capabilityId === s.capability)) missing.push(`coverage_missing:scope_classification.${s.capability}`);
    if (missing.length) reasons.push(...missing); else verdict = prereqs.length ? "conditional" : "self_service";
  } else {
    if (!hasAvail) reasons.push("no_route_viability_evidence");
    if (!hasNoApproval) reasons.push("no_evidence_that_no_approval_is_needed");
  }
  // uncertainty only where it could change the outcome; a positive verdict needs NO unresolved critical candidate
  if ((verdict === "self_service" || verdict === "conditional") && unresolved.length) { reasons.push(`unresolved_critical_candidate:${unresolved[0]!.kind ?? unresolved[0]!.reason}`); verdict = "unknown"; }
  else if (verdict !== "unknown" && verdict !== "self_service" && verdict !== "conditional") {
    const higher = unresolved.filter((u) => u.rank > VERDICT_RANK[verdict]);
    if (higher.length) { reasons.push(`higher_severity_unresolved:${higher[0]!.kind ?? higher[0]!.reason}`); verdict = "unknown"; }
  }
  if (verdict === "unknown") for (const u of unresolved) reasons.push(`unresolved:${u.reason}:${u.kind ?? "fact"}`);
  const blockers: Blocker[] = [...unavailable, ...restricted, ...approvals].map((c) => ({ ...ref(c), rank: rank(c.gate!.kind), route }));
  const result: RouteResult = {
    route, verdict, verdictName: VERDICT_NAMES[verdict], reasons,
    prerequisites: prereqs.map(ref), approvals: approvals.map(ref), optionalGates: optionalGates.map(ref), blockers: blockers.map(({ rank: _rank, route: _route, ...r }) => r),
    conditional: conditional.map(ref), userConsent: userConsent.map(ref),
    unresolved: unresolved.map((u) => ({ reason: u.reason, claimIds: u.claimIds })),
    nextAction: nextActionFor(ledger, verdict, { prereqs, approvals, restricted, unavailable, reasons, unresolved }),
    claimIds: [...new Set(active.map((c) => c.id))],
  };
  return { result, active, blockers, unresolved };
}

// ---- managed OAuth suitability (six internal properties verbatim; three customer checks) ----
export function evalManaged(ledger: Ledger, claims: Claim[], s: Scenario): { managed: Managed; notChecked: boolean } {
  const lookup = ledger.lookups.composio;
  const checkedLookup = lookup.status === "ok";
  const unchecked = lookup.status === "disabled" || lookup.status === "skipped";
  const mp = (n: number) => claims.filter((c) => c.validation.outcome === "validated" && c.policy.status === "current" && c.gate?.kind === "managed_property" && c.gate.property === n && c.gate.value && matchWhen(c.conditions?.when, s) === "match");
  const absent = (): { state: "unknown" | "not_checked"; reason: string } => unchecked ? { state: "not_checked", reason: `composio_${lookup.status}:${lookup.reason}` } : { state: "unknown", reason: lookup.status === "failed" ? `composio_lookup_failed:${lookup.reason}` : "no validated evidence for this property" };
  const fromClaim = (n: number): { state: "yes" | "no"; claimIds: string[] } | null => { const m = mp(n); const yes = m.filter((c) => c.gate!.value === "yes"), no = m.filter((c) => c.gate!.value === "no"); if (yes.length && no.length) return null; return m.length ? { state: yes.length ? "yes" : "no", claimIds: m.map((c) => c.id) } : null; };
  const scopeMapped = !!s.capability && claims.some((c) => c.validation.outcome === "validated" && c.policy.status === "current" && c.gate?.kind === "scope_mapping" && c.gate.capabilityId === s.capability);
  const props = PROPERTY_NAMES.map((name, i) => {
    const n = i + 1;
    let state: "yes" | "no" | "unknown" | "not_checked" = absent().state, reason = absent().reason, claimIds: string[] = [];
    const cl = fromClaim(n);
    if (n === 1 && checkedLookup && lookup.found !== undefined) { state = lookup.found ? "yes" : "no"; reason = lookup.found ? "composio_catalog_lookup_found" : "composio_catalog_lookup_not_found (not evidence that OAuth is unsupported)"; }
    else if (n === 4 && checkedLookup && lookup.found === true && (lookup.authSchemes?.length ?? 0) > 0) { state = "yes"; reason = "composio_lists_a_managed_auth_scheme"; }
    else if (cl) { state = cl.state; reason = "validated_claim"; claimIds = cl.claimIds; }
    else if (n === 3 && scopeMapped) { state = "yes"; reason = "validated_scope_mapping_for_the_selected_capability"; }
    return { n, name, state, reason, claimIds };
  });
  const st = (n: number) => props[n - 1]!.state;
  const core = [1, 2, 3, 4, 5].map(st);
  const verdict: Verdict = core.some((x, i) => x === "no" && [0, 1, 3, 4].includes(i)) ? "not_supported" : "unknown";
  const none = unchecked || (core.every((x) => x === "not_checked"));
  const limits = claims.filter((c) => c.validation.outcome === "validated" && c.policy.status === "current" && c.gate?.kind === "managed_limits");
  const custody = claims.filter((c) => c.validation.outcome === "validated" && c.policy.status === "current" && c.gate?.kind === "managed_custody");
  const coverageState: Managed["checks"][number]["state"] = core.every((x) => x === "yes") ? "supported" : core.some((x, i) => x === "no" && [0, 1, 3, 4].includes(i)) ? "not_available" : none ? "not_checked" : "unknown";
  const coverageReason = coverageState === "supported" ? "all of properties 1-5 are established" : coverageState === "not_available" ? `property ${core.findIndex((x, i) => x === "no" && [0, 1, 3, 4].includes(i)) + 1} is established as no` : coverageState === "not_checked" ? absent().reason : "authentication or listing alone is not coverage; properties 1-5 are not all established";
  const detail = (cs: Claim[]): Managed["checks"][number] => ({ id: "limits", question: "", state: cs.length ? "supported" : unchecked ? "not_checked" : "unknown", reason: cs.length ? "validated_claim" : unchecked ? absent().reason : "no validated evidence", claimIds: cs.map((c) => c.id) });
  const managed: Managed = {
    verdict, properties: props,
    checks: [
      { id: "coverage", question: "Are the actions and triggers covered through the relevant managed variant?", state: coverageState, reason: coverageReason, claimIds: props.flatMap((p) => p.claimIds) },
      { ...detail(limits), id: "limits", question: "What are the operational limits (rate limits, polling, quotas, account restrictions)?" },
      { ...detail(custody), id: "custody", question: "Who stores and refreshes the tokens (credential custody)?" },
    ],
  };
  return { managed, notChecked: unchecked };
}

// ---- two-stage timelines ----
const STAGE: Record<"test_ready" | "production_ready", "own_test" | "own_production"> = { test_ready: "own_test", production_ready: "own_production" };

function rangeFor(kind: "wait_time" | "effort_time", stage: "test_ready" | "production_ready", ev: RouteEval, noGate: boolean, verdict: Verdict): RangeOut {
  const label = kind === "wait_time" ? "provider waiting time" : "hands-on effort";
  if (verdict === "not_supported") return { status: "not_applicable", reason: "route_not_supported" };
  // an Unknown verdict never hides an independently supported, applicable effort or waiting range
  const facts = ev.active.filter((c) => c.gate!.kind === kind && c.gate!.stage === stage && c.gate!.total && c.gate!.range && !c.gate!.optional);
  if (facts.length === 0) return kind === "wait_time" && noGate ? { status: "not_applicable", reason: "no_approval_gate_established_for_this_route" } : { status: "unknown", reason: `no_supported_${label.replace(/ /g, "_")}_range` };
  const first = facts[0]!.gate!.range!;
  if (facts.some((c) => { const r = c.gate!.range!; return r.min !== first.min || r.max !== first.max || r.unit !== first.unit; })) return { status: "unknown", reason: "multiple_differing_total_ranges" };
  return { status: "range", min: first.min, max: first.max, unit: first.unit, claimIds: facts.map((c) => c.id) };
}

export function timelineFor(ledger: Ledger, stage: "test_ready" | "production_ready", ev: RouteEval): Timeline {
  const v = ev.result.verdict;
  const noGate = v === "self_service";
  const humanMinutes = ledger.observationRefs.filter((o) => o.recordedBy === "human").map((o) => o.activeMinutes);
  const waitMinutes = ledger.observationRefs.filter((o) => o.recordedBy === "human").map((o) => o.providerWaitMinutes);
  const sum = (xs: Array<number | "unknown" | undefined>) => { const n = xs.filter((x): x is number => typeof x === "number"); return n.length ? n.reduce((a, b) => a + b, 0) : null; };
  return {
    stage, route: STAGE[stage], verdict: v,
    handsOn: rangeFor("effort_time", stage, ev, noGate, v), providerWait: rangeFor("wait_time", stage, ev, noGate, v),
    prerequisites: ev.result.prerequisites, approvals: ev.result.approvals, blockers: ev.result.blockers, nextAction: ev.result.nextAction,
    claimIds: ev.result.claimIds,
    measured: { humanActiveMinutes: sum(humanMinutes), humanProviderWaitMinutes: sum(waitMinutes), probeElapsedMs: ledger.observationRefs.filter((o) => o.recordedBy === "code" && o.elapsedMs !== undefined).map((o) => o.elapsedMs!) },
  };
}

export function managedRouteResult(ledger: Ledger, m: { managed: Managed; notChecked: boolean }): RouteResult {
  const v = m.managed.verdict;
  const reasons = v === "not_supported" ? [`managed_property_${m.managed.properties.findIndex((p, i) => p.state === "no" && [0, 1, 3, 4].includes(i)) + 1}_no`] : [m.notChecked ? "not_checked:composio_disabled_or_skipped" : "managed_properties_not_all_established"];
  const claimIds = m.managed.properties.flatMap((p) => p.claimIds);
  return {
    route: "managed", verdict: v, verdictName: VERDICT_NAMES[v], reasons, prerequisites: [], approvals: [], optionalGates: [], blockers: [], conditional: [], userConsent: [], unresolved: [],
    nextAction: { text: v === "not_supported" ? "Use your own OAuth app; the managed route is not available for this application." : "Managed OAuth was not established; use the own-app routes unless managed coverage is checked.", claimIds },
    claimIds,
  };
}

export function unresolvedGaps(ledger: Ledger): Array<{ field: string; component: string; reason: string; claimIds: string[] }> {
  const out: Array<{ field: string; component: string; reason: string; claimIds: string[] }> = [];
  for (const f of ledger.fields) for (const c of f.components) {
    if (c.status !== "missing") continue;
    const unk = ledger.claims.find((x) => x.field === f.field && x.component === c.id && x.label === "Unknown");
    out.push({ field: f.field, component: c.id, reason: unk?.gap ?? "not_established_by_validated_evidence", claimIds: unk ? [unk.id] : [] });
  }
  return out;
}

export { FIELD_SPECS, capabilityOptions };
