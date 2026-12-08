// Pure presentation helpers over the typed guide. Every string is built from verdicts, ranges and claim texts that are
// already in the guide: no new facts and no AI call. Hands-on effort and external waiting are never combined.
import type { Guide, Ref, Timeline } from "./types.ts";

const UNIT: Record<string, [string, string]> = { minutes: ["minute", "minutes"], hours: ["hour", "hours"], days: ["day", "days"], business_days: ["business day", "business days"], weeks: ["week", "weeks"] };

export function formatRange(min: number, max: number, unit: string): string {
  const [one, many] = UNIT[unit] ?? [unit, unit];
  return min === max ? `${min} ${min === 1 ? one : many}` : `${min}–${max} ${many}`;
}

export function effortText(t: Timeline): string {
  return t.handsOn.status === "range" ? `${formatRange(t.handsOn.min, t.handsOn.max, t.handsOn.unit)} of work` : "hands-on effort unknown";
}

export function waitText(t: Timeline): string {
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
  for (const r of prod.approvals) add(r, "for public launch");
  for (const r of [...test.conditional, ...prod.conditional]) if (r.approver && r.approver !== "end_user") add(r, "under a documented condition");
  for (const r of prod.blockers) add(r, "eligibility restriction on this route", "The provider (eligibility restriction)");
  for (const r of [...test.userConsent, ...prod.userConsent]) add(r, "when they connect");
  return out;
}

export interface Uncertainty { stage: "Testing" | "Public launch"; established: Array<{ text: string; claimIds: string[] }>; notEstablished: string[]; why: string; nextAction: string }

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
  return code.replace(/[:_]/g, " ");
}

export function uncertainties(g: Guide): Uncertainty[] {
  const claim = new Map(g.evidence.claims.map((c) => [c.id, c]));
  const known = g.evidence.claims.filter((c) => c.validation.outcome === "validated" && c.label !== "Unknown" && ["authentication", "registration", "testing"].includes(c.field) && c.topic !== "probe_result");
  const out: Uncertainty[] = [];
  for (const [i, stage] of (["Testing", "Public launch"] as const).entries()) {
    const r = g.routes[i]!;
    if (r.verdict !== "unknown") continue;
    const facts = r.claimIds.flatMap((id) => (claim.has(id) ? [{ text: claim.get(id)!.text, claimIds: [id] }] : []));
    const established = facts.length ? facts : known.slice(0, 3).map((c) => ({ text: c.text, claimIds: [c.id] }));
    out.push({
      stage,
      established: established.length ? established : [{ text: `Nothing about ${stage.toLowerCase()} requirements was established from the retrieved sources.`, claimIds: [] }],
      notEstablished: [...new Set(r.reasons.map(plainReason))].slice(0, 6),
      why: stage === "Testing" ? "Until this is known you cannot be sure you can start building against real accounts." : "Until this is known you cannot plan a public launch date with confidence.",
      nextAction: r.nextAction.text,
    });
  }
  return out;
}

export function managedSummary(g: Guide): { headline: string; checks: Array<{ question: string; answer: string; claimIds: string[] }> } {
  const notChecked = g.managed.properties.every((p) => p.state === "not_checked");
  const disabled = g.managed.properties.some((p) => p.reason.startsWith("composio_disabled"));
  const headline = notChecked
    ? `Not assessed. ${disabled ? "Composio data is switched off until its permitted use is clarified." : "The Composio lookup did not run."} This says nothing about whether it would work.`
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
