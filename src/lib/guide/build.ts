// buildGuide(ledger, scenario, evaluationDate): the verdict-first guide, computed in code from the validated ledger.
// Pure and deterministic: identical ledger, scenario and evaluation date give identical output. No AI call.
import { classifyPolicy } from "../evidence/policy.ts";
import type { Claim, Ledger, Rejected } from "../evidence/ledger.ts";
import { AUDIENCES, DATA_MODES } from "../evidence/ledger.ts";
import { capabilityOptions, matchWhen, parseScenario, type Scenario } from "./scenario.ts";
import { evalManaged, evalOwnRoute, managedRouteResult, timelineFor, unresolvedGaps, type RouteEval } from "./decide.ts";
import { humanizeReason, routeLabel, verdictSentence } from "./render.ts";
import { VERDICT_NAMES, type Guide, type GuideResult, type Ref, type Verdict } from "./types.ts";

export interface GuideOptions { mode?: "live" | "curated"; reviewed?: boolean }

interface Core { test: RouteEval; prod: RouteEval; managedRes: ReturnType<typeof managedRouteResult>; managed: ReturnType<typeof evalManaged>; timelines: Guide["timelines"]; steps: Guide["steps"] }

function buildSteps(ledger: Ledger, claims: Claim[], test: RouteEval, prod: RouteEval): Guide["steps"] {
  const steps: Guide["steps"] = [];
  const add = (text: string, owner: "agent" | "human", stage: "test_ready" | "production_ready" | "any", claimIds: string[]) => { if (claimIds.length) steps.push({ order: steps.length + 1, text, owner, stage, claimIds }); };
  for (const c of claims) if (c.label === "Tested" && c.topic === "probe_result" && c.validation.outcome === "validated" && c.evidence.some((e) => e.kind === "observation" && e.relation === "response")) add(`Checked by the agent: ${c.text}`, "agent", "any", [c.id]);
  const reg = claims.find((c) => c.field === "registration" && c.component === "registration_path" && c.validation.outcome === "validated" && c.label !== "Unknown");
  if (reg) add(`Register the application: ${reg.text}`, "human", "test_ready", [reg.id]);
  for (const p of test.result.prerequisites) add(`Complete before testing: ${p.text}`, "human", "test_ready", p.claimIds);
  for (const p of prod.result.prerequisites) add(`Complete before production: ${p.text}`, "human", "production_ready", p.claimIds);
  for (const a of prod.result.approvals) add(`Submit for the provider's approval: ${a.text}`, "human", "production_ready", a.claimIds);
  for (const c of test.result.conditional) add(`Applies only if ${c.trigger}: ${c.text}`, "human", "test_ready", c.claimIds);
  for (const c of prod.result.conditional) if (!test.result.conditional.some((t) => t.claimIds[0] === c.claimIds[0])) add(`Applies only if ${c.trigger}: ${c.text}`, "human", "production_ready", c.claimIds);
  for (const o of prod.result.optionalGates) add(`Optional path, not required for launch${o.trigger ? ` (applies if ${o.trigger})` : ""}: ${o.text}`, "human", "production_ready", o.claimIds);
  void ledger;
  return steps;
}

function evaluate(ledger: Ledger, claims: Claim[], rejected: Rejected[], s: Scenario): Core {
  const test = evalOwnRoute(ledger, claims, rejected, "own_test", s);
  const prod = evalOwnRoute(ledger, claims, rejected, "own_production", s);
  const managed = evalManaged(ledger, claims, s);
  return { test, prod, managed, managedRes: managedRouteResult(ledger, managed), timelines: { test_ready: timelineFor(ledger, "test_ready", test), production_ready: timelineFor(ledger, "production_ready", prod) }, steps: buildSteps(ledger, claims, test, prod) };
}

function fingerprint(core: Core, scopes: string[]): string {
  const ids = (r: Ref[]) => r.flatMap((x) => x.claimIds).sort();
  return JSON.stringify({
    scopes,
    routes: [core.test, core.prod].map((e) => [e.result.verdict, ids(e.result.prerequisites), ids(e.result.approvals), ids(e.result.optionalGates), ids(e.result.blockers), ids(e.result.conditional)]),
    managed: core.managedRes.verdict,
    timelines: [core.timelines.test_ready, core.timelines.production_ready].map((t) => [t.handsOn, t.providerWait]),
    steps: core.steps.map((x) => [x.text, x.owner, x.stage]),
  });
}

const AUDIENCE_LABEL: Record<string, string> = { developer: "Just me and my testers", organization: "My organization", public: "The public" };
const DATA_LABEL: Record<string, string> = { server: "Yes, it passes through my servers", client_only: "No, it stays on the user's side" };

function questionsFor(ledger: Ledger, claims: Claim[], rejected: Rejected[], s: Scenario, mode: "live" | "curated"): Guide["questions"] {
  const out: Guide["questions"] = [];
  const caps = capabilityOptions(ledger);
  const material = (variants: Scenario[]): boolean => {
    const prints = new Set(variants.map((v) => { const c = evaluate(ledger, claims, rejected, v); return fingerprint(c, v.capability ? caps.find((o) => o.id === v.capability)?.scopes ?? [] : []); }));
    return prints.size >= 2;
  };
  if (caps.length >= 2 && material(caps.map((o) => ({ ...s, capability: o.id })))) {
    out.push({ id: "capability", prompt: "What does your agent need to do?", reason: "Different capabilities map to different scopes, prerequisites, approvals, steps or timelines in the validated evidence.", options: caps.map((o) => ({ id: o.id, label: o.id.replace(/_/g, " "), claimIds: o.claimIds })) });
  }
  if (mode === "curated") {
    const used = <K extends "audience" | "data">(k: K, all: readonly string[]) => all.filter((v) => claims.some((c) => (c.conditions?.when?.[k] as string[] | undefined)?.includes(v)));
    const aud = used("audience", AUDIENCES);
    if (aud.length >= 2 && material(aud.map((a) => ({ ...s, audience: a as Scenario["audience"] })))) out.push({ id: "audience", prompt: "Who will connect?", reason: "Requirements differ by audience in the validated evidence.", options: aud.map((a) => ({ id: a, label: AUDIENCE_LABEL[a] ?? a, claimIds: claims.filter((c) => (c.conditions?.when?.audience as string[] | undefined)?.includes(a)).map((c) => c.id) })) });
    const dat = used("data", DATA_MODES);
    if (dat.length >= 2 && material(dat.map((d) => ({ ...s, data: d as Scenario["data"] })))) out.push({ id: "data", prompt: "Does data pass through your servers?", reason: "Requirements differ by data handling in the validated evidence.", options: dat.map((d) => ({ id: d, label: DATA_LABEL[d] ?? d, claimIds: claims.filter((c) => (c.conditions?.when?.data as string[] | undefined)?.includes(d)).map((c) => c.id) })) });
  }
  return out.slice(0, mode === "live" ? 1 : 3);
}

export function buildGuide(ledger: Ledger, scenarioIn: unknown, evaluationDate: string, opts: GuideOptions = {}): GuideResult {
  const s = parseScenario(scenarioIn);
  const id = ledger.identity;
  if (id.status !== "resolved" || !id.canonicalName) {
    return { kind: "no_guide", noGuide: { reason: `identity_${id.status}`, identityStatus: id.status, candidates: id.candidates, message: `No guide was generated: the application identity was not established (${id.status}).${id.candidates.length ? ` Possible matches: ${id.candidates.join(", ")}.` : ""} Nothing was fabricated.` } };
  }
  const pol = classifyPolicy(ledger.claims, evaluationDate);
  const claims = pol.claims;
  const rejected = [...ledger.rejected, ...pol.rejected.filter((r) => !ledger.rejected.some((x) => x.key === r.key))];
  const core = evaluate(ledger, claims, rejected, s);
  const routes = [core.test.result, core.prod.result, core.managedRes];

  const blockers = [...core.test.blockers, ...core.prod.blockers].sort((a, b) => b.rank - a.rank || (a.route === "own_production" ? -1 : 1));
  let biggest: Ref | null = blockers[0] ? { text: `${routeLabel(blockers[0].route)}: ${blockers[0].text}`, claimIds: blockers[0].claimIds } : null;
  if (!biggest) {
    const gaps = [core.test, core.prod].flatMap((e) => e.unresolved.map((u) => ({ route: e.result.route, u }))).sort((a, b) => b.u.rank - a.u.rank);
    const firstUnknown = [core.prod, core.test].find((e) => e.result.verdict === "unknown");
    if (gaps[0]) biggest = { text: `Not established (${routeLabel(gaps[0].route)}): ${humanizeReason(`unresolved:${gaps[0].u.reason}`, gaps[0].u.kind)}`, claimIds: gaps[0].u.claimIds };
    else if (firstUnknown) biggest = { text: `Not established (${routeLabel(firstUnknown.result.route)}): ${humanizeReason(firstUnknown.result.reasons[0] ?? "not_established")}`, claimIds: [] };
  }
  const launchable = new Set<Verdict>(["self_service", "conditional", "approval_required", "restricted_access"]);
  const lead = [core.test, core.prod].find((e) => launchable.has(e.result.verdict)) ?? core.prod;
  const caps = capabilityOptions(ledger);
  const assumptions = [{ id: "new_app", text: "Applies to a newly registered application (default)." }];
  for (const k of ["capability", "audience", "data"] as const) {
    const dependent = claims.some((c) => (c.conditions?.when?.[k]?.length ?? 0) > 0) || (k === "capability" && caps.length > 0);
    if (s[k] === undefined && dependent) assumptions.push({ id: `${k}_unanswered`, text: `${k === "capability" ? "Capability" : k === "audience" ? "Audience" : "Data handling"} not selected: facts that depend on it stay uncertain and results show a supported range rather than an assumed answer.` });
  }
  const upcoming = claims.filter((c) => c.validation.outcome === "validated" && c.policy.status === "upcoming" && c.policy.effectiveAt && c.label === "Sourced" && matchWhen(c.conditions?.when, s) !== "no_match")
    .map((c) => ({ claimId: c.id, text: c.text, effectiveAt: c.policy.effectiveAt!, ...(c.conditions?.appliesTo ? { appliesTo: c.conditions.appliesTo } : {}), nextAction: `Review this announced change before ${c.policy.effectiveAt} and plan for it; it does not apply to today's verdict.` }))
    .sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt) || a.claimId.localeCompare(b.claimId));

  const byObs = (oid: string, relationPrefix?: string) => claims.filter((c) => c.evidence.some((e) => e.kind === "observation" && e.observationId === oid && (!relationPrefix || e.relation === relationPrefix))).map((c) => c.id);
  const guide: Guide = {
    schemaVersion: 1, ledgerId: ledger.ledgerId, evaluationDate,
    identity: { canonicalName: id.canonicalName, ...(id.provider ? { provider: id.provider } : {}), ...(id.homepageUrl ? { homepageUrl: id.homepageUrl } : {}), officialHosts: id.officialHosts },
    reviewStatus: opts.reviewed ? "reviewed" : "ai_generated",
    scenario: s, assumptions,
    verdict: { sentence: verdictSentence(id.canonicalName, core.test.result, core.prod.result, s.capability), biggestBlocker: biggest, nextAction: lead.result.nextAction },
    routes, timelines: core.timelines, managed: core.managed.managed,
    capabilities: { ...(s.capability ? { selected: s.capability } : {}), options: caps.map((o) => ({ id: o.id, scopes: o.scopes, claimIds: o.claimIds })) },
    ...(upcoming.length ? { upcomingPolicy: upcoming } : {}),
    observations: {
      code: ledger.observationRefs.filter((o) => o.recordedBy === "code").map((o) => ({ id: o.id, kind: o.kind, ...(o.target ? { target: o.target } : {}), ...(o.status !== undefined ? { status: o.status } : {}), atIst: o.atIst, ...(o.elapsedMs !== undefined ? { elapsedMs: o.elapsedMs } : {}), ...(o.stoppingPoint ? { stoppingPoint: o.stoppingPoint } : {}), ...(o.nextHumanAction ? { nextHumanAction: o.nextHumanAction } : {}), claimIds: byObs(o.id) })),
      human: ledger.observationRefs.filter((o) => o.recordedBy === "human").map((o) => ({ id: o.id, atIst: o.atIst, measuredActiveMinutes: typeof o.activeMinutes === "number" ? o.activeMinutes : null, statements: (o.statements ?? []).map((st) => ({ id: st.id, text: st.text, support: st.support, claimIds: byObs(o.id, `statement:${st.id}`) })) })),
      stoppingPoints: claims.filter((c) => c.field === "human_handover" && c.component === "stopping_points" && c.validation.outcome === "validated").map((c) => ({ text: c.text, claimIds: [c.id] })),
    },
    steps: core.steps,
    questions: questionsFor(ledger, claims, rejected, s, opts.mode ?? "live"),
    alternatives: routes.filter((r) => launchable.has(r.verdict) && r.verdict !== "restricted_access").map((r) => ({ route: r.route, verdict: r.verdict, claimIds: r.claimIds })),
    evidence: { claims, rejected, conflicts: ledger.conflicts, observationRefs: ledger.observationRefs, unresolvedGaps: unresolvedGaps(ledger) },
  };
  return { kind: "guide", guide };
}

export { VERDICT_NAMES };
