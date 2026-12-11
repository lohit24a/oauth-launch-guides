// buildGuide(ledger, scenario, evaluationDate): the verdict-first guide, computed in code from the validated ledger.
// Pure and deterministic: identical ledger, scenario and evaluation date give identical output. No AI call.
import { classifyPolicy } from "../evidence/policy.ts";
import type { Claim, Ledger, Rejected } from "../evidence/ledger.ts";
import { INTEGRATION_TYPES, untieIntegration, AUDIENCES, DATA_MODES } from "../evidence/ledger.ts";
import { capabilityOptions, matchWhen, parseScenario, type Scenario } from "./scenario.ts";
import { conditionOutranked, evalManaged, evalOwnRoute, managedRouteResult, timelineFor, unresolvedGaps, type RouteEval, type Unresolved } from "./decide.ts";
import { dependsSentence, humanizeReason, isMissingEvidence, launchLabel, routeLabel, UNCONFIRMED_GAP, verdictSentence } from "./render.ts";
import { WHO_CHOICES } from "./who.ts";
import { VERDICT_NAMES, type ByAnswer, type Guide, type GuideResult, type RangeOut, type Ref, type Verdict } from "./types.ts";

export interface GuideOptions { mode?: "live" | "curated"; reviewed?: boolean }

interface Core { test: RouteEval; prod: RouteEval; managedRes: ReturnType<typeof managedRouteResult>; managed: ReturnType<typeof evalManaged>; timelines: Guide["timelines"]; steps: Guide["steps"] }

function buildSteps(ledger: Ledger, claims: Claim[], test: RouteEval, prod: RouteEval, mode: "live" | "curated"): Guide["steps"] {
  const steps: Guide["steps"] = [];
  const add = (text: string, owner: "agent" | "human", stage: "test_ready" | "production_ready" | "any", claimIds: string[]) => { if (claimIds.length) steps.push({ order: steps.length + 1, text, owner, stage, claimIds }); };
  for (const c of claims) if (c.label === "Tested" && c.topic === "probe_result" && c.validation.outcome === "validated" && c.evidence.some((e) => e.kind === "observation" && e.relation === "response")) add(`Checked by the agent: ${c.text}`, "agent", "any", [c.id]);
  const usable = (c: Claim) => c.validation.outcome === "validated" && c.label !== "Unknown";
  const reg = mode === "curated"
    ? claims.find((c) => c.field === "registration" && c.component === "registration_path" && usable(c))
    : claims.find((c) => c.gate?.kind === "route_available" && c.gate.mechanism !== "personal_token" && c.gate.mechanism !== "api_key" && c.policy.status === "current" && usable(c));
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

function evaluate(ledger: Ledger, claims: Claim[], rejected: Rejected[], s: Scenario, mode: "live" | "curated"): Core {
  const rules = { openConditions: mode === "curated" };
  // until the person says what kind of integration theirs is, a rule for one kind reads as a condition
  if (!s.integration) claims = claims.map((c) => {
    // a rule the other answers already exclude stays excluded
    const { integration: _kind, ...others } = c.conditions?.when ?? {};
    return matchWhen(Object.keys(others).length ? others : undefined, s) === "no_match" ? c : untieIntegration(c);
  });
  const test = evalOwnRoute(ledger, claims, rejected, "own_test", s, rules);
  const prod = evalOwnRoute(ledger, claims, rejected, "own_production", s, rules);
  const managed = evalManaged(ledger, claims, s);
  return { test, prod, managed, managedRes: managedRouteResult(ledger, managed), timelines: { test_ready: timelineFor(ledger, "test_ready", test), production_ready: timelineFor(ledger, "production_ready", prod) }, steps: buildSteps(ledger, claims, test, prod, mode) };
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

/** What the headline may say about a stage: the verdict's facts, plus validated access and the named open item. */
const stageFacts = (e: RouteEval) => {
  // for testing, a statement about testing says more than a general one about who may use apps
  const own = e.result.route === "own_test" ? "test_access" : "eligibility_gates";
  const access = [...e.access].sort((a, b) => Number(b.component === own) - Number(a.component === own)).slice(0, 1);
  return { ...e.result, access: access.map((c) => ({ text: c.text, claimIds: [c.id] })), ...(e.openGap ? { openItem: e.openGap.text } : {}) };
};

/** Every combination of the options of the given questions, added to a base selection. */
function combinations(base: Scenario, dims: Array<{ id: keyof Scenario; options: string[] }>): Scenario[] {
  return dims.reduce<Scenario[]>((acc, d) => acc.flatMap((s) => d.options.map((o) => ({ ...s, [d.id]: o }) as Scenario)), [base]);
}

const AUDIENCE_LABEL: Record<string, string> = { developer: "Just me and my testers", organization: "My organization", public: "The public" };
const DATA_LABEL: Record<string, string> = { server: "Yes, it passes through my servers", client_only: "No, it stays on the user's side" };

function questionsFor(ledger: Ledger, claims: Claim[], rejected: Rejected[], s: Scenario, mode: "live" | "curated"): Guide["questions"] {
  const out: Guide["questions"] = [];
  const caps = capabilityOptions(ledger);
  const used = (k: "audience" | "data", all: readonly string[]) => all.filter((v) => claims.some((c) => (c.conditions?.when?.[k] as string[] | undefined)?.includes(v)));
  const ties = claims.filter((c) => c.validation.outcome === "validated" && c.conditions?.when?.integration?.length);
  // "who connects" has three real answers; if it matters at all, offer all of them
  const aud = mode === "curated" && used("audience", AUDIENCES).length ? [...AUDIENCES] : used("audience", AUDIENCES);
  // "no" is a real answer even when only the "yes" branch carries a requirement
  const dat = used("data", DATA_MODES).length ? [...DATA_MODES] : [];
  const dims = [{ id: "capability" as const, options: caps.map((o) => o.id) }, { id: "audience" as const, options: aud as string[] }, { id: "data" as const, options: dat as string[] }, { id: "integration" as const, options: (ties.length ? [...INTEGRATION_TYPES] : []) as string[] }];
  const print = (v: Scenario) => fingerprint(evaluate(ledger, claims, rejected, v, mode), v.capability ? caps.find((o) => o.id === v.capability)?.scopes ?? [] : []);
  const material = (id: "capability" | "audience" | "data" | "integration"): boolean => {
    const own = dims.find((d) => d.id === id)!.options;
    // a reviewed question matters if it changes the result under ANY combination of the other, still open, answers
    const others = mode === "curated" ? dims.filter((d) => d.id !== id && s[d.id] === undefined && d.options.length) : [];
    return combinations(s, others).some((base) => new Set(own.map((o) => print({ ...base, [id]: o } as Scenario))).size >= 2);
  };
  if (ties.length && material("integration")) {
    out.push({ id: "integration", prompt: "Who will connect?", reason: "Some rules apply only to one kind of integration.", options: INTEGRATION_TYPES.map((t) => ({ id: t, label: WHO_CHOICES.find((w) => w.id === t)!.label, claimIds: ties.filter((c) => c.conditions!.when!.integration!.includes(t)).map((c) => c.id) })) });
  }
  if (caps.length >= 2 && material("capability")) {
    out.push({ id: "capability", prompt: "What does your agent need to do?", reason: "Different capabilities map to different scopes, prerequisites, approvals, steps or timelines in the validated evidence.", options: caps.map((o) => ({ id: o.id, label: o.label, claimIds: o.claimIds })) });
  }
  if (mode === "curated") {
    if (aud.length >= 2 && material("audience")) out.push({ id: "audience", prompt: "Who will connect?", reason: "Requirements differ by audience in the validated evidence.", options: aud.map((a) => ({ id: a, label: AUDIENCE_LABEL[a] ?? a, claimIds: claims.filter((c) => (c.conditions?.when?.audience as string[] | undefined)?.includes(a)).map((c) => c.id) })) });
    if (dat.length >= 2 && material("data")) out.push({ id: "data", prompt: "Does data pass through your servers?", reason: "Requirements differ by data handling in the validated evidence.", options: dat.map((d) => ({ id: d, label: DATA_LABEL[d] ?? d, claimIds: claims.filter((c) => (c.conditions?.when?.data as string[] | undefined)?.includes(d)).map((c) => c.id) })) });
  }
  return out.slice(0, mode === "live" ? 2 : 3);
}

type Stage = "test" | "prod";
/** Among open conditions, the one the provider itself must approve matters most, then a customer administrator's. */
const weight = (r: Ref) => (r.approver === "provider" ? 2 : r.approver === "customer_admin" ? 1 : 0);
const heaviest = <T extends Ref>(list: T[]) => [...list].sort((a, b) => weight(b) - weight(a))[0];
const viable = new Set<Verdict>(["self_service", "conditional", "approval_required", "restricted_access"]);
const requirementsOf = (e: RouteEval): Ref[] => {
  const seen = new Set<string>();
  return [...e.result.blockers, ...e.result.approvals, ...e.result.prerequisites, ...e.result.conditional].filter((r) => { const k = r.claimIds.join(); return !seen.has(k) && !!seen.add(k); });
};

/** The answers leading to one outcome, written so it never covers a combination that leads elsewhere. */
function describeAnswers(group: Scenario[], open: Guide["questions"]): string {
  const label = (q: Guide["questions"][number], v: string) => q.options.find((o) => o.id === v)?.label ?? v;
  const sets = open.map((q) => ({ q, values: [...new Set(group.map((s) => s[q.id] as string))] }));
  if (sets.reduce((n, x) => n * x.values.length, 1) === group.length) {
    const narrowed = sets.filter((x) => x.values.length < x.q.options.length).map((x) => x.values.map((v) => label(x.q, v)).join(" or "));
    return narrowed.join(" · ") || "Every answer";
  }
  return group.map((s) => open.map((q) => label(q, s[q.id] as string)).join(" · ")).join("; ");
}

/** A route is the fastest only when every compared one has both figures, in the same units, with real lower figures. */
function fastestOf(outcomes: ByAnswer["outcomes"]): string | undefined {
  if (outcomes.length < 2) return undefined;
  const known = (r: RangeOut): r is Extract<RangeOut, { status: "range" }> & { min: number } => r.status === "range" && r.min !== undefined;
  if (!outcomes.every((o) => viable.has(o.verdict) && known(o.handsOn) && known(o.providerWait))) return undefined;
  for (const k of ["handsOn", "providerWait"] as const) if (new Set(outcomes.map((o) => (o[k] as { unit: string }).unit)).size > 1) return undefined;
  const figures = (o: ByAnswer["outcomes"][number]) => [o.handsOn, o.providerWait] as Array<{ min: number; max: number }>;
  return outcomes.find((a) => outcomes.every((b) => a === b || figures(a).every((r, i) => r.max <= figures(b)[i]!.min)))?.answers;
}

/** When the selection leaves a stage open, evaluate every remaining answer: no model call, no assumed answer. */
function byAnswerFor(ledger: Ledger, claims: Claim[], rejected: Rejected[], s: Scenario, core: Core, questions: Guide["questions"]) {
  const open = questions.filter((q) => s[q.id] === undefined);
  if (!open.length) return null;
  const combos = combinations(s, open.map((q) => ({ id: q.id, options: q.options.map((o) => o.id) })));
  const cores = combos.map((c) => ({ s: c, core: evaluate(ledger, claims, rejected, c, "curated") }));
  const stages: ByAnswer[] = [];
  for (const stage of ["test", "prod"] as Stage[]) {
    if (core[stage].result.verdict !== "unknown") continue;
    const id = stage === "test" ? "test_ready" as const : "production_ready" as const;
    const groups = new Map<string, typeof cores>();
    for (const c of cores) {
      const t = c.core.timelines[id];
      const key = JSON.stringify([c.core[stage].result.verdict, requirementsOf(c.core[stage]).map((r) => r.claimIds), t.handsOn, t.providerWait]);
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    const outcomes = [...groups.values()].map((g) => ({ answers: describeAnswers(g.map((x) => x.s), open), verdict: g[0]!.core[stage].result.verdict, handsOn: g[0]!.core.timelines[id].handsOn, providerWait: g[0]!.core.timelines[id].providerWait, requirements: requirementsOf(g[0]!.core[stage]) }));
    if (!outcomes.some((o) => o.verdict !== "unknown")) continue;
    const fastest = fastestOf(outcomes);
    stages.push({ stage: id, outcomes, ...(fastest ? { fastest } : {}) });
  }
  if (!stages.length) return null;
  // an established blocker first; otherwise an approval that applies under a condition the answers cannot decide
  const worst = cores.flatMap((c) => [...c.core.test.blockers, ...c.core.prod.blockers].map((b) => ({ b: b as Ref & { rank: number }, s: c.s }))).sort((a, b) => b.b.rank - a.b.rank)[0]
    ?? cores.flatMap((c) => [c.core.test, c.core.prod].filter((e) => e.result.verdict === "conditional").flatMap((e) => e.result.conditional.filter((r) => weight(r) > 0).map((r) => ({ b: { ...r, text: `If ${r.trigger}: ${r.text}`, rank: 0 }, s: c.s })))).sort((a, b) => weight(b.b) - weight(a.b))[0];
  const credential = core.prod.result.credential ?? core.test.result.credential;
  // name every answer under which this same blocker applies, so no unrelated choice is implied
  const holds = (c: (typeof cores)[number]) => [...c.core.test.blockers, ...c.core.prod.blockers, ...c.core.test.result.conditional, ...c.core.prod.result.conditional].some((r) => r.claimIds.join() === worst!.b.claimIds.join());
  return {
    stages,
    verdicts: (stage: "test_ready" | "production_ready") => stages.find((x) => x.stage === stage)?.outcomes.map((o) => o.verdict),
    blocker: worst ? { text: `For ${describeAnswers(cores.filter(holds).map((c) => c.s), open)}: ${worst.b.text}`, claimIds: worst.b.claimIds } : null,
    nextAction: { text: `${credential ? `Register your app: ${/[.!?]$/.test(credential.text) ? credential.text : `${credential.text}.`} ` : ""}Choose your answers to see which requirements apply to you.`, claimIds: credential?.claimIds ?? [] },
  };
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
  const mode = opts.mode ?? "live";
  const core = evaluate(ledger, claims, rejected, s, mode);
  const routes = [core.test.result, core.prod.result, core.managedRes];

  const blockers = [...core.test.blockers, ...core.prod.blockers].sort((a, b) => b.rank - a.rank || (a.route === "own_production" ? -1 : 1));
  let biggest: Ref | null = blockers[0] ? { text: `${routeLabel(blockers[0].route)}: ${blockers[0].text}`, claimIds: blockers[0].claimIds } : null;
  if (!biggest) {
    // Live guides, presentation order only (verdicts are unchanged): an item the checks rejected keeps blocking but never
    // heads the page under the kind it claimed; validated gaps come first, then a question about missing evidence.
    const shownRank = (u: Unresolved) => (mode === "live" && u.rejected ? -1 : u.rank);
    const gaps = [core.test, core.prod].flatMap((e) => (e.material ?? e.unresolved).map((u) => ({ route: e.result.route, u }))).sort((a, b) => shownRank(b.u) - shownRank(a.u));
    const firstUnknown = [core.prod, core.test].find((e) => e.result.verdict === "unknown");
    const missing = mode === "live" && gaps[0]?.u.rejected ? [core.prod, core.test].flatMap((e) => (e.result.verdict === "unknown" ? e.result.reasons.filter(isMissingEvidence).slice(0, 1).map((r) => ({ route: e.result.route, r })) : []))[0] : undefined;
    // a named requirement that could not be verified is the most useful open question to lead with
    const named = mode === "live" && !(gaps[0] && !gaps[0].u.rejected) ? [core.prod, core.test].find((e) => e.result.verdict === "unknown" && e.openGap) : undefined;
    if (named) biggest = { text: `Open question (${routeLabel(named.result.route)}): ${named.openGap!.text}`, claimIds: [named.openGap!.id] };
    else if (missing) biggest = { text: `Not established (${routeLabel(missing.route)}): ${humanizeReason(missing.r, undefined, mode === "live")}`, claimIds: [] };
    else if (gaps[0] && mode === "live" && gaps[0].u.rejected) biggest = { text: `Open question (${routeLabel(gaps[0].route)}): ${UNCONFIRMED_GAP}.`, claimIds: gaps[0].u.claimIds };
    else if (gaps[0]) biggest = { text: `Not established (${routeLabel(gaps[0].route)}): ${humanizeReason(`unresolved:${gaps[0].u.reason}`, gaps[0].u.kind, mode === "live")}`, claimIds: gaps[0].u.claimIds };
    else if (firstUnknown) biggest = { text: `Not established (${routeLabel(firstUnknown.result.route)}): ${humanizeReason(firstUnknown.result.reasons[0] ?? "not_established", undefined, mode === "live")}`, claimIds: [] };
  }
  // an open condition that needs someone's approval outranks "something could not be checked"
  const condition = [core.prod, core.test].find((e) => e.result.verdict === "conditional" && e.result.conditional.length)
    ?? [core.prod, core.test].find((e) => e.result.verdict === "self_service" && e.result.conditional.length)
    // live guides: an Unknown route that still states a validated conditional requirement says so, unless a higher-ranked gap is open
    // (only when the other route is established: with both routes Unknown, the missing evidence leads, R2 2026-12-10)
    ?? (mode === "live" && [core.prod, core.test].some((e) => e.result.verdict !== "unknown") ? [core.prod, core.test].find((e) => e.result.verdict === "unknown" && e.result.conditional.length && !conditionOutranked(e, claims)) : undefined);
  // live: a requirement that could not be verified on one route keeps leading the headline; a condition of the other,
  // established route does not take its place
  const unverified = mode === "live" && [core.prod, core.test].some((e) => e.result.verdict === "unknown" && (!!e.openGap || conditionOutranked(e, claims)));
  if (!blockers[0] && condition && !(unverified && condition.result.verdict !== "unknown")) { const c = heaviest(condition.result.conditional)!; biggest = { text: `If ${c.trigger}: ${c.text}`, claimIds: c.claimIds }; }
  const lead = [core.test, core.prod].find((e) => viable.has(e.result.verdict)) ?? core.prod;
  const questions = questionsFor(ledger, claims, rejected, s, mode);
  const depends = mode === "curated" ? byAnswerFor(ledger, claims, rejected, s, core, questions) : null;
  const caps = capabilityOptions(ledger);
  const assumptions = [{ id: "new_app", text: "Applies to a newly registered application (default)." }, ...(ledger.identity.assumptions ?? []).map((text, i) => ({ id: `identity_${i + 1}`, text }))];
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
    verdict: depends
      ? { sentence: dependsSentence(id.canonicalName, [{ label: "Testing", verdicts: depends.verdicts("test_ready") ?? [core.test.result.verdict] }, { label: launchLabel(s.audience), verdicts: depends.verdicts("production_ready") ?? [core.prod.result.verdict] }]), biggestBlocker: depends.blocker ?? biggest, nextAction: depends.nextAction }
      : { sentence: verdictSentence(id.canonicalName, stageFacts(core.test), stageFacts(core.prod), s.capability, s.audience, mode === "live"), biggestBlocker: biggest, nextAction: lead.result.nextAction },
    ...(depends ? { byAnswer: depends.stages } : {}),
    routes, timelines: core.timelines, managed: core.managed.managed,
    capabilities: { ...(s.capability ? { selected: s.capability } : {}), options: caps.map((o) => ({ id: o.id, scopes: o.scopes, claimIds: o.claimIds })) },
    ...(upcoming.length ? { upcomingPolicy: upcoming } : {}),
    observations: {
      code: ledger.observationRefs.filter((o) => o.recordedBy === "code").map((o) => ({ id: o.id, kind: o.kind, ...(o.target ? { target: o.target } : {}), ...(o.status !== undefined ? { status: o.status } : {}), atIst: o.atIst, ...(o.elapsedMs !== undefined ? { elapsedMs: o.elapsedMs } : {}), ...(o.stoppingPoint ? { stoppingPoint: o.stoppingPoint } : {}), ...(o.nextHumanAction ? { nextHumanAction: o.nextHumanAction } : {}), claimIds: byObs(o.id) })),
      human: ledger.observationRefs.filter((o) => o.recordedBy === "human").map((o) => ({ id: o.id, atIst: o.atIst, measuredActiveMinutes: typeof o.activeMinutes === "number" ? o.activeMinutes : null, statements: (o.statements ?? []).map((st) => ({ id: st.id, text: st.text, support: st.support, claimIds: byObs(o.id, `statement:${st.id}`) })) })),
      stoppingPoints: claims.filter((c) => c.field === "human_handover" && c.component === "stopping_points" && c.validation.outcome === "validated").map((c) => ({ text: c.text, claimIds: [c.id] })),
    },
    steps: core.steps,
    questions,
    alternatives: routes.filter((r) => viable.has(r.verdict) && r.verdict !== "restricted_access").map((r) => ({ route: r.route, verdict: r.verdict, claimIds: r.claimIds })),
    evidence: { claims, rejected, conflicts: ledger.conflicts, observationRefs: ledger.observationRefs, unresolvedGaps: unresolvedGaps(ledger) },
  };
  return { kind: "guide", guide };
}

export { VERDICT_NAMES };
