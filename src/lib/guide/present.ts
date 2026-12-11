// Pure presentation helpers over the typed guide. Every string is built from verdicts, ranges and claim texts that are
// already in the guide: no new facts and no AI call. Hands-on effort and external waiting are never combined.
import { humanizeReason, launchLabel } from "./render.ts";
import { INTEGRATION_PHRASE } from "./who.ts";
import { matchWhen } from "./scenario.ts";
import type { Guide, Ref, Timeline } from "./types.ts";

const UNIT: Record<string, [string, string]> = { minutes: ["minute", "minutes"], hours: ["hour", "hours"], days: ["day", "days"], business_days: ["business day", "business days"], weeks: ["week", "weeks"] };

export function formatRange(min: number | undefined, max: number, unit: string): string {
  const [one, many] = UNIT[unit] ?? [unit, unit];
  if (min === undefined) return `up to ${max} ${max === 1 ? one : many}`;
  return min === max ? `${min} ${min === 1 ? one : many}` : `${min}–${max} ${many}`;
}

export function effortText(t: Pick<Timeline, "handsOn">): string {
  return t.handsOn.status === "range" ? `${formatRange(t.handsOn.min, t.handsOn.max, t.handsOn.unit)} of work` : "hands-on effort unknown";
}

export function waitText(t: Pick<Timeline, "providerWait">): string {
  const w = t.providerWait;
  // only a validated duration is ever shown; no evidence establishes "no wait"
  return w.status === "range" ? `${formatRange(w.min, w.max, w.unit)} of external waiting` : "external wait unknown";
}

export function timingLine(t: Timeline): string {
  if (t.verdict === "not_supported") return "not applicable: this route is not supported";
  return `${effortText(t)} · ${waitText(t)}`;
}

export interface Approval { who: string; when: string; text: string; claimIds: string[] }
const OWNER: Record<string, string> = { provider: "The provider (review or approval)", customer_admin: "Your customer's administrator", end_user: "Each end user (ordinary sign-in consent, not a review)" };

export function whoHasToSayYes(g: Guide): Approval[] {
  const out: Approval[] = [];
  const seen = new Set<string>();
  const add = (r: Ref, when: string, owner?: string) => {
    if (r.claimIds.some((id) => seen.has(id))) return;
    r.claimIds.forEach((id) => seen.add(id));
    out.push({ who: owner ?? OWNER[r.approver ?? ""] ?? "Approver not stated by the sources", when: r.trigger ? `only if ${r.trigger}` : when, text: r.text, claimIds: r.claimIds });
  };
  const [test, prod] = [g.routes[0]!, g.routes[1]!];
  for (const r of test.approvals) add(r, "before you can test");
  for (const r of prod.approvals) add(r, `for ${launchLabel(g.scenario.audience).replace(/^./, (c) => c.toLowerCase())}`);
  for (const r of [...test.conditional, ...prod.conditional]) if (r.approver && r.approver !== "end_user") add(r, "under a documented condition");
  for (const r of prod.blockers) add(r, "eligibility restriction on this route", "The provider (eligibility restriction)");
  for (const r of [...test.userConsent, ...prod.userConsent]) add(r, "when they connect");
  return out;
}

export interface Uncertainty { stage: string; established: Array<{ text: string; claimIds: string[] }>; notEstablished: string[]; why: string; nextAction: string }

const REASON: Array<[RegExp, string]> = [
  [/^no_route_viability_evidence/, "whether this route can be used at all"],
  [/^setup_requirements_not_assessed/, "whether any setup requirement was missed (part of the assessment did not run)"],
  [/^no_testing_access_statement/, "whether testing is open to your app (the sources do not say)"],
  [/^no_public_use_statement/, "who may use your app publicly and whether review applies (the sources do not say)"],
  [/^prerequisite_without_viability_evidence/, "whether the route is usable once the prerequisite is met"],
  [/^coverage_missing:\w+\.(\w+)/, "$1"],
  [/^(higher_severity_unresolved|unresolved_critical_candidate)/, "a possible requirement that could not be validated"],
  [/^unresolved:applicability_unresolved/, "whether a documented condition applies to your case"],
  [/^unresolved:/, "a related claim that did not pass validation"],
];

export function plainReason(code: string): string {
  for (const [re, text] of REASON) { const m = code.match(re); if (m) return text.replace("$1", (m[1] ?? "").replace(/_/g, " ")); }
  // every other code has its words in the one table the verdict text uses, so no internal code reaches the page
  return humanizeReason(code, undefined, true);
}

export function uncertainties(g: Guide): Uncertainty[] {
  const claim = new Map(g.evidence.claims.map((c) => [c.id, c]));
  const known = g.evidence.claims.filter((c) => c.validation.outcome === "validated" && c.label !== "Unknown" && ["authentication", "registration", "testing"].includes(c.field) && c.topic !== "probe_result");
  const out: Uncertainty[] = [];
  for (const [i, stage] of ["Testing", launchLabel(g.scenario.audience)].entries()) {
    const r = g.routes[i]!;
    // a stage the answers decide is not an evidence gap
    if (r.verdict !== "unknown" || g.byAnswer?.some((x) => x.stage === (i === 0 ? "test_ready" : "production_ready"))) continue;
    const facts = r.claimIds.flatMap((id) => (claim.has(id) ? [{ text: claim.get(id)!.text, claimIds: [id] }] : []));
    // a live guide lists every established fact (this route's first); reviewed guides keep their approved layout
    const others = known.filter((c) => !r.claimIds.includes(c.id)).map((c) => ({ text: c.text, claimIds: [c.id] }));
    const established = g.reviewStatus === "ai_generated" ? [...facts, ...others] : facts.length ? facts : others.slice(0, 3);
    out.push({
      stage,
      established: established.length ? established : [{ text: `Nothing about ${stage.toLowerCase()} requirements was established from the retrieved sources.`, claimIds: [] }],
      notEstablished: [...new Set(r.reasons.map(plainReason))].slice(0, 6),
      why: i === 0 ? "Until this is known you cannot be sure you can start building against real accounts." : "Until this is known you cannot plan a launch date with confidence.",
      nextAction: r.nextAction.text,
    });
  }
  return out;
}

export function managedSummary(g: Guide): { headline: string; checks: Array<{ question: string; answer: string; claimIds: string[] }> } {
  const disabled = g.managed.properties.some((p) => p.reason.startsWith("composio_disabled"));
  // a scope identified from provider documentation says nothing about the managed app: without a lookup it is unassessed
  const notChecked = disabled || g.managed.properties.every((p) => p.state === "not_checked");
  const headline = notChecked
    ? `Not assessed. ${disabled ? "Managed OAuth assessment is not enabled in the current release." : "The Composio lookup did not run."} This says nothing about whether it would work.`
    : g.managed.verdict === "not_supported" ? "Evidence indicates the managed route does not cover this application." : "Not established: managed coverage could not be confirmed.";
  const answer = (c: Guide["managed"]["checks"][number]) => {
    if (c.state === "not_checked") return "Not assessed";
    if (c.state === "supported") return c.claimIds.map((id) => g.evidence.claims.find((x) => x.id === id)?.text).filter(Boolean).join(" ") || "Established";
    return c.state === "not_available" ? "Not covered, per the cited evidence" : "Not established";
  };
  return { headline, checks: g.managed.checks.map((c) => ({ question: c.question, answer: answer(c), claimIds: c.claimIds })) };
}

/** The permissions for the selected capability, or null when none is selected. Listing a scope is not approval to use it. */
export function permissionsLine(g: Guide): string | null {
  const scopes = g.capabilities.options.find((o) => o.id === g.capabilities.selected)?.scopes;
  return scopes?.length ? `Permissions to request: ${scopes.join(", ")}` : null;
}

/** Validated, current claims that apply, or could apply, to the selection. */
function applying(g: Guide) {
  return g.evidence.claims.filter((c) => c.validation.outcome === "validated" && c.label !== "Unknown" && c.policy.status === "current" && matchWhen(c.conditions?.when, g.scenario) !== "no_match");
}

/** How sign-in works, as far as the sources established it (grant types, endpoints, credentials), whatever the verdict. */
export function authorizationFacts(g: Guide): Ref[] {
  const seen = new Set<string>();
  return applying(g).filter((c) => (c.field === "authentication" || c.field === "registration") && c.topic !== "probe_result" && c.topic !== "operational_limit" && !seen.has(c.text) && !!seen.add(c.text)).map((c) => ({ text: c.text, claimIds: [c.id] }));
}

/** Rules documented for a different kind of integration than the one chosen, so a change of plan holds no surprise. */
export function otherIntegrationRules(g: Guide): Ref[] {
  const mine = g.scenario.integration;
  if (!mine) return [];
  return g.evidence.claims
    .filter((c) => c.validation.outcome === "validated" && c.policy.status === "current" && c.conditions?.when?.integration?.length && !c.conditions.when.integration.includes(mine))
    .map((c) => ({ text: `If instead your app is ${c.conditions!.when!.integration!.map((t) => INTEGRATION_PHRASE[t]).join(" or ")}: ${c.text}`, claimIds: [c.id] }));
}

/** A validated statement that something does not exist or is not published: it answers that question, nothing more. */
export function documentedAbsence(g: Guide, component: "scope_mappings" | "waiting_range"): Ref | null {
  const c = applying(g).find((x) => x.component === component && x.componentStatus === "not_applicable");
  return c ? { text: c.text, claimIds: [c.id] } : null;
}

/** Documented waits that are only part of the total, or are not given as a figure: listed one by one, never added up. */
export function reviewStages(g: Guide): Ref[] {
  return applying(g).filter((c) => (c.gate ? c.gate.kind === "wait_time" && !c.gate.total : c.component === "waiting_range")).map((c) => ({ text: c.text, claimIds: [c.id] }));
}

/**
 * User caps, rate limits, token lifetimes and test-mode limits the sources state. An operational limit that applies to
 * one endpoint, operation or tier says so, so it is never read as a limit on the whole API.
 */
export function documentedLimits(g: Guide): Ref[] {
  const limit = (c: Guide["evidence"]["claims"][number]) => (c.component === "connection_user_caps" || (c.component === "test_blockers" && !c.gate) || c.topic === "operational_limit");
  const scoped = (c: Guide["evidence"]["claims"][number]) => {
    const parts = [c.limit?.scope, c.limit?.tier].filter((x): x is string => !!x && !c.text.toLowerCase().includes(x.toLowerCase()));
    return parts.length ? `${c.text} (applies to ${parts.join(", ")} only)` : c.text;
  };
  const seen = new Set<string>();
  return applying(g).filter((c) => limit(c) && !seen.has(c.text) && !!seen.add(c.text)).map((c) => ({ text: scoped(c), claimIds: [c.id] }));
}

/** Other ways to connect that the sources name. They are not assessed and have no verdict of their own. */
export function alternativeNotes(g: Guide): Ref[] {
  const notes = applying(g).filter((c) => c.field === "registration" && c.topic === "descriptive").map((c) => ({ text: c.text, claimIds: [c.id] }));
  // a personal token or API key is a way to call the API with your own account, never the OAuth flow (W5, 2026-12-10)
  const tokens = applying(g).filter((c) => c.gate?.mechanism === "personal_token" || c.gate?.mechanism === "api_key")
    .map((c) => ({ text: `API testing with a ${c.gate!.mechanism === "api_key" ? "key" : "personal token"} (your own account; not the OAuth flow): ${c.text}`, claimIds: [c.id] }));
  return [...notes, ...tokens];
}

export function costClaims(g: Guide): Ref[] {
  return applying(g).filter((c) => c.field === "cost").map((c) => ({ text: c.text, claimIds: [c.id] }));
}

/** One excerpt credited to several components is one piece of evidence to a reader. */
export function uniqueClaimIds(claims: Array<{ id: string; text: string; evidence: Array<{ kind: string; quote?: string; observationId?: string; relation?: string }> }>): string[] {
  const seen = new Set<string>();
  return claims.filter((c) => {
    const key = JSON.stringify([c.text, c.evidence.map((e) => e.quote ?? `${e.observationId}:${e.relation}`)]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((c) => c.id);
}

export function safeSourceUrl(sourceId: string, sources: Array<{ id: string; url: string }>): string | null {
  const u = sources.find((s) => s.id === sourceId)?.url;
  if (!u) return null;
  try { return new URL(u).protocol === "https:" ? u : null; } catch { return null; }
}
