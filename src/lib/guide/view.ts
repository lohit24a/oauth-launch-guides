// Phase 4A presentation view-models. Pure functions over the existing typed guide: no new facts, no decision logic, no
// AI call. Every display choice (which path tile exists, what an approval row is, how unknown time reads) is derived from
// validated route data, claim ids and the selected scenario, so the components stay thin and this file can be tested.
import type { Claim } from "../evidence/ledger.ts";
import { effectiveDate } from "../evidence/policy.ts";
import { formatRange, managedSummary, plainReason, safeSourceUrl, uncertainties, whoHasToSayYes } from "./present.ts";
import { SHORT, launchLabel } from "./render.ts";
import type { Guide, Ref, RouteResult, Timeline, Verdict } from "./types.ts";

export interface SourceRefLike { id: string; url: string; class: "official" | "third-party" | "unverified"; retrieval?: "rendered" | "embedded" }
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const claimsById = (g: Guide) => new Map(g.evidence.claims.map((c) => [c.id, c]));
const uniqueBy = <T>(items: T[], key: (t: T) => string): T[] => { const seen = new Set<string>(); return items.filter((i) => { const k = key(i); if (seen.has(k)) return false; seen.add(k); return true; }); };

// ---------- identity and the verdict sentence ----------
/** A deterministic mark for the application tile (no logo is fetched). */
export function initials(name: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length === 0) return "?";
  return words.length === 1 ? words[0]![0]!.toUpperCase() : `${words[0]![0]!}${words[1]![0]!}`.toUpperCase();
}

/**
 * The verdict sentence split for hierarchy, never rewritten. A small lead ("Name: " or "Name (capability): "), then the
 * stage statements (up to three leading sentences) as the headline, then every qualification ("If ...", "Documented: ...",
 * "That assumes ...") in a quieter block. Every sentence is kept; only a qualification that came before a stage statement
 * moves after it. For an ordinary sentence, lead + headline + qualifications joined with spaces is the original.
 */
export function verdictParts(sentence: string, name: string): { lead: string; plainLead: boolean; headline: string; more: string[]; size: "md" | "sm" | "xs" } {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = sentence.match(new RegExp(`^${escaped}( \\([^)]*\\))?: `));
  const lead = m ? m[0] : "";
  const sentences = sentence.slice(lead.length).split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/).filter(Boolean);
  const main: string[] = [];
  const more: string[] = [];
  for (const s of sentences) (QUALIFIER.test(s) || main.length >= 3 ? more : main).push(s);
  if (main.length === 0 && more.length) main.push(more.shift()!);
  const headline = main.join(" ");
  return { lead, plainLead: lead === `${name}: `, headline, more, size: headline.length > 320 ? "xs" : headline.length > 180 ? "sm" : "md" };
}
const QUALIFIER = /^(If |Documented:|That assumes|Its other requirements)/;

// ---------- audience-correct wording (presentation only) ----------
/**
 * Some engine templates say "public" whatever the selected audience. For an organization or developer scenario a closed
 * list of those exact phrases is reworded at display time. Stored guides, claims and verdicts are never changed.
 */
export function audienceWording(text: string, audience?: string): string {
  if (audience !== "organization" && audience !== "developer") return text;
  const who = audience === "organization" ? "within your organization" : "as you and your testers";
  return text
    .replace(/who may use your app publicly/g, `who may use your app ${who}`)
    .replace(/Before public launch, confirm with/g, `Before ${lower(launchLabel(audience))}, confirm with`);
}

/**
 * Display text: the audience correction above plus one more closed rule. A live guide can say `Not verified: "."` because the
 * stored ledger blanks a rejected claim's text before the guide is built (an engine limitation, recorded in BUILD_LOG); an
 * empty quotation is shown as what it is. A non-empty quotation is never touched.
 */
export function displayText(text: string, audience?: string): string {
  return audienceWording(text.replace(/Not verified: "\.?"/g, "A statement was found but is not in the saved record, so it could not be verified."), audience);
}

// ---------- timing ----------
export interface Seg { state: "known" | "unknown" | "not_applicable"; text: string }
const seg = (r: Timeline["handsOn"], supported: boolean): Seg => {
  if (!supported || r.status === "not_applicable") return { state: "not_applicable", text: "not applicable" };
  return r.status === "range" ? { state: "known", text: formatRange(r.min, r.max, r.unit) } : { state: "unknown", text: "unknown" };
};
/** Hands-on effort and external waiting, always separate. Unknown is "unknown": never zero, none, instant or a total. */
export function stageTrack(t: Timeline): { hands: Seg; wait: Seg } {
  const supported = t.verdict !== "not_supported";
  return { hands: seg(t.handsOn, supported), wait: seg(t.providerWait, supported) };
}

// ---------- approvals ----------
export type ApprovalKind = "provider" | "admin" | "security" | "restriction" | "unspecified" | "prerequisite" | "consent";
export interface ApprovalRow { kind: ApprovalKind; strength: "required" | "conditional" | "optional"; route: "own_test" | "own_production"; who: string; when: string; text: string; claimIds: string[] }
const FORMAL: ReadonlySet<ApprovalKind> = new Set(["provider", "admin", "security", "restriction", "unspecified"]);
const WHO: Record<string, string> = { provider: "The provider (review or approval)", admin: "Your customer's administrator", security: "A security assessment", restriction: "The provider (eligibility restriction)", unspecified: "Approver not stated by the sources", prerequisite: "You (a prerequisite)", consent: "Each end user (ordinary sign-in consent, not a review)" };

function kindOf(claim: Claim | undefined, ref: Ref): ApprovalKind {
  const gate = claim?.gate;
  const approver = gate?.approver ?? ref.approver;
  // who says yes comes first: a restriction a customer administrator sets is the administrator's, not the provider's
  if (approver === "end_user") return "consent";
  if (approver === "customer_admin") return "admin";
  if (gate?.kind === "security_assessment") return "security";
  if (gate?.kind === "restricted_access") return "restriction";
  if (gate?.kind === "prerequisite" || gate?.kind === "paid_tier") return approver === "provider" ? "provider" : "prerequisite";
  return approver === "provider" ? "provider" : "unspecified";
}

/** Every approval, restriction, prerequisite, optional gate and consent row, per route, before any cross-route de-duplication. */
function collectRows(g: Guide): ApprovalRow[] {
  const claims = claimsById(g);
  const label = launchLabel(g.scenario.audience);
  const [test, prod] = [g.routes[0]!, g.routes[1]!];
  const out: ApprovalRow[] = [];
  const add = (r: Ref, route: ApprovalRow["route"], when: string, forceKind?: ApprovalKind) => {
    const claim = claims.get(r.claimIds[0] ?? "");
    const kind = forceKind ?? kindOf(claim, r);
    const strength: ApprovalRow["strength"] = claim?.gate?.optional ? "optional" : r.trigger ? "conditional" : "required";
    out.push({ kind, strength, route, who: WHO[kind]!, when: r.trigger ? `only if ${r.trigger}` : when, text: r.text, claimIds: r.claimIds });
  };
  const stage = (route: ApprovalRow["route"]) => (route === "own_test" ? "before you can test" : `for ${lower(label)}`);
  for (const r of test.approvals) add(r, "own_test", stage("own_test"));
  for (const r of prod.approvals) add(r, "own_production", stage("own_production"));
  for (const [route, rr] of [["own_test", test], ["own_production", prod]] as const) {
    for (const r of rr.conditional) add(r, route, "under a documented condition", r.approver === "end_user" ? "consent" : r.approver ? undefined : "prerequisite");
    for (const r of rr.blockers) { const c = claims.get(r.claimIds[0] ?? ""); if (c?.gate?.kind === "restricted_access") add(r, route, "eligibility restriction on this route", "restriction"); }
    for (const r of rr.prerequisites) add(r, route, "before you launch", "prerequisite");
    for (const r of rr.optionalGates) { out.push({ kind: kindOf(claims.get(r.claimIds[0] ?? ""), r), strength: "optional", route, who: "Optional, not required", when: "only if you choose it", text: r.text, claimIds: r.claimIds }); }
    for (const r of rr.userConsent) add(r, route, "when they connect", "consent");
  }
  // reviewed guides whose answers still decide a stage keep their requirements per answer: the owners found there count too
  const formalRef = (r: Ref) => r.approver !== "end_user" && (!!r.approver || ["mandatory_approval", "security_assessment", "restricted_access"].includes(claims.get(r.claimIds[0] ?? "")?.gate?.kind ?? ""));
  for (const st of g.byAnswer ?? []) {
    const route: ApprovalRow["route"] = st.stage === "test_ready" ? "own_test" : "own_production";
    const kindsIn = (o: (typeof st.outcomes)[number]) => new Set(o.requirements.filter((r) => formalRef(r) && !r.trigger).map((r) => kindOf(claims.get(r.claimIds[0] ?? ""), r)));
    const everywhere = new Set([...kindsIn(st.outcomes[0]!)].filter((k) => st.outcomes.every((o) => kindsIn(o).has(k))));
    for (const o of st.outcomes) for (const r of o.requirements.filter(formalRef)) {
      const kind = kindOf(claims.get(r.claimIds[0] ?? ""), r);
      const always = !r.trigger && everywhere.has(kind);
      out.push({ kind, strength: always ? "required" : "conditional", route, who: WHO[kind]!, when: r.trigger ? `only if ${r.trigger}` : always ? stage(route) : "depending on your answers", text: r.text, claimIds: r.claimIds });
    }
  }
  return out;
}

/** Who has to say yes, by kind: formal approvals and restrictions, developer prerequisites, optional gates and ordinary consent. */
export function approvalRows(g: Guide): { formal: ApprovalRow[]; prerequisites: ApprovalRow[]; optional: ApprovalRow[]; consent: ApprovalRow[] } {
  const rows = uniqueBy(collectRows(g), (r) => `${r.claimIds.join()}|${r.strength === "optional" ? "optional" : r.kind}`);
  const optional = rows.filter((r) => r.strength === "optional");
  const rest = rows.filter((r) => r.strength !== "optional");
  return { formal: rest.filter((r) => FORMAL.has(r.kind)), prerequisites: rest.filter((r) => r.kind === "prerequisite"), optional, consent: rest.filter((r) => r.kind === "consent") };
}

// ---------- the opening summary ----------
export interface OwnerLine { who: string; when: string; claimIds: string[] }
export function glance(g: Guide): { stages: Array<{ id: "test_ready" | "production_ready"; label: string; hands: Seg; wait: Seg; claimIds: string[] }>; owners: OwnerLine[]; ownersText: string } {
  const aud = g.scenario.audience;
  const stages = ([["test_ready", "Testing"], ["production_ready", launchLabel(aud)]] as const).map(([id, label]) => ({ id, label, ...stageTrack(g.timelines[id]), claimIds: g.timelines[id].claimIds }));
  const rows = approvalRows(g);
  // with both routes Unknown, a condition-only approval is not shown as "who has to say yes" (it stays in the details),
  // so the first screen never names an approval the headline does not lead with (R2, 2026-12-10)
  const bothUnknown = g.reviewStatus === "ai_generated" && g.routes.slice(0, 2).every((r) => r.verdict === "unknown");
  const owners = uniqueBy(rows.formal.filter((r) => r.strength !== "optional" && !(bothUnknown && r.strength === "conditional")).map((r) => ({ who: r.who, when: r.when, claimIds: r.claimIds })), (o) => `${o.who}|${o.when}`);
  const ownersText = owners.length ? owners.map((o) => `${o.who}, ${o.when}`).join("; ")
    : rows.consent.length ? "Only ordinary end-user sign-in consent is documented (not a review). That is not proof that no other approval exists."
    : "No approval requirement has been established. That is not proof that none exists.";
  return { stages, owners, ownersText };
}

// ---------- the adaptive launch path ----------
export type NodeState = "established" | "conditions" | "gated" | "restricted" | "not_established" | "depends" | "not_supported";
/** An approval or restriction that applies AT a stage. It is attached to that stage, never drawn as a step between stages. */
export interface PathGate { state: NodeState; title: string; detail?: string; owners: string[]; claimIds: string[] }
export interface PathNode { id: "credentials" | "test" | "launch"; state: NodeState; title: string; detail: string; icon: "key" | "flask" | "rocket"; claimIds: string[]; gate?: PathGate }
export interface LaunchPathModel { nodes: PathNode[]; optional: Array<{ text: string; claimIds: string[] }>; notes: Array<{ text: string; claimIds: string[] }>; ended: boolean }

const STATE_OF: Record<Verdict, NodeState> = { self_service: "established", conditional: "conditions", approval_required: "gated", restricted_access: "restricted", not_supported: "not_supported", unknown: "not_established" };
const FORMAL_VERDICTS: ReadonlySet<Verdict> = new Set(["approval_required", "restricted_access"]);

/** The verdicts a stage can have: per answer when the answers still decide it (reviewed guides), otherwise the route's own. */
function stageVerdicts(g: Guide, id: "test_ready" | "production_ready", route: RouteResult): Verdict[] {
  const per = g.byAnswer?.find((s) => s.stage === id)?.outcomes.map((o) => o.verdict);
  return [...new Set(per?.length ? per : [route.verdict])];
}

/** Only what validated route data supports becomes a tile, and each gate sits at the stage it applies to. Unresolved items stay visibly uncertain; nothing is "completed". */
export function launchPath(g: Guide): LaunchPathModel {
  const claims = claimsById(g);
  const [test, prod] = [g.routes[0]!, g.routes[1]!];
  const aud = g.scenario.audience;
  const verdicts = { own_test: stageVerdicts(g, "test_ready", test), own_production: stageVerdicts(g, "production_ready", prod) } as const;
  const allRows = collectRows(g).filter((r) => FORMAL.has(r.kind) && r.strength !== "optional");
  const notes: LaunchPathModel["notes"] = [];

  const gateFor = (route: "own_test" | "own_production", r: RouteResult): PathGate | undefined => {
    const v = verdicts[route];
    const rows = uniqueBy(allRows.filter((x) => x.route === route), (x) => `${x.claimIds.join()}|${x.kind}`);
    const required = rows.filter((x) => x.strength === "required");
    const owners = uniqueBy(rows, (x) => `${x.who}|${x.when}`).map((x) => `${upper(x.who.replace(/ \(.*\)$/, ""))}${x.strength === "conditional" ? `, ${x.when}` : ""}`);
    const claimIds = [...new Set(rows.flatMap((x) => x.claimIds))];
    // the answers decide whether an approval or restriction applies at this stage at all
    const answersDecide = v.length > 1 && v.some((x) => FORMAL_VERDICTS.has(x));
    if (rows.length && !(answersDecide && required.length === 0)) {
      const restricted = rows.some((x) => x.kind === "restriction" && x.strength === "required");
      const state: NodeState = restricted ? "restricted" : required.length ? "gated" : "conditions";
      return { state, title: restricted ? "Restricted access" : state === "gated" ? "Approval required" : "Approval may apply", owners, claimIds };
    }
    if (answersDecide) return { state: "depends", title: "Approval depends on your answers", detail: `Depends on your answers (${v.map((x) => SHORT[x]).join(", or ")})`, owners, claimIds };
    const none = r.noApprovalStated;
    if (none) { if (!notes.some((n) => n.claimIds.join() === none.claimIds.join())) notes.push({ text: `No approval stated as needed: ${none.text}`, claimIds: none.claimIds }); return undefined; }
    const unresolved = (r.verdict === "unknown" || r.unresolved.length > 0) && v.includes("unknown");
    return unresolved ? { state: "not_established", title: "Approval or restriction: not established", detail: audienceWording(plainReason(r.reasons[0] ?? "") || "Whether an approval or restriction applies is not established from the sources read.", aud), owners: [], claimIds: [] } : undefined;
  };
  const stage = (route: "own_test" | "own_production", r: RouteResult, id: "test" | "launch", title: string): PathNode => {
    const v = verdicts[route];
    const depends = v.length > 1;
    const gate = gateFor(route, r);
    return { id, icon: id === "test" ? "flask" : "rocket", title, claimIds: r.claimIds, state: depends ? "depends" : STATE_OF[v[0]!], detail: depends ? `Depends on your answers (${v.map((x) => SHORT[x]).join(", or ")})` : upper(SHORT[v[0]!]), ...(gate ? { gate } : {}) };
  };

  const nodes: PathNode[] = [];
  const credential = prod.credential ?? test.credential;
  if (credential) {
    const pub = claims.get(credential.claimIds[0] ?? "")?.gate?.mechanism === "public_client";
    nodes.push({ id: "credentials", icon: "key", state: "established", title: pub ? "No registration needed" : "Register an app", detail: credential.text, claimIds: credential.claimIds });
  } else if (!verdicts.own_test.every((v) => v === "not_supported")) {
    nodes.push({ id: "credentials", icon: "key", state: "not_established", title: "Credential route not established", detail: "No documented way to create OAuth credentials was found in the pages read.", claimIds: [] });
  }
  nodes.push(stage("own_test", test, "test", "Testing"), stage("own_production", prod, "launch", launchLabel(aud)));
  for (const r of uniqueBy([...(prod.exemptions ?? []), ...(test.exemptions ?? [])], (x) => x.claimIds.join())) notes.push({ text: `Documented: ${r.text}`, claimIds: r.claimIds });
  const optional = uniqueBy([...test.optionalGates, ...prod.optionalGates], (r) => r.claimIds.join()).map((r) => ({ text: r.text, claimIds: r.claimIds }));
  return { nodes, optional, notes, ended: verdicts.own_test.includes("not_supported") || verdicts.own_production.includes("not_supported") };
}

// ---------- heads-up ----------
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export interface UpcomingItem { claimId: string; text: string; dateText: string; dateKey: string; passed: boolean; appliesTo?: string; nextAction: string }
export function upcomingView(g: Guide, today: string): UpcomingItem[] {
  // the engine's own date reader: it understands "April 1, 2027", "1st April 2027", "2027-04-01" and "April 2027"
  const parse = (s: string): { key: string; text: string; end: string } | null => {
    const d = effectiveDate(s);
    if (!d) return null;
    const [y, m, day] = d.iso.split("-").map(Number) as [number, number, number];
    if (d.precision === "day") return { key: d.iso, text: `${MONTHS[m - 1]} ${day}, ${y}`, end: d.iso };
    return { key: `${d.iso.slice(0, 7)}-99`, text: `${MONTHS[m - 1]} ${y}`, end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
  };
  return (g.upcomingPolicy ?? []).map((u, i) => ({ i, p: parse(u.effectiveAt), u }))
    .sort((a, b) => (a.p && b.p ? a.p.key.localeCompare(b.p.key) : a.p ? -1 : b.p ? 1 : a.i - b.i) || a.u.claimId.localeCompare(b.u.claimId))
    .map(({ p, u }) => ({ claimId: u.claimId, text: u.text, dateText: p?.text ?? u.effectiveAt, dateKey: p && !p.key.endsWith("-99") ? p.key : u.effectiveAt, passed: p ? p.end < today : false, ...(u.appliesTo ? { appliesTo: u.appliesTo } : {}), nextAction: u.nextAction }));
}

// ---------- scenario ----------
export interface ScenarioOptionView { id: string; label: string; /** The label in full (the engine clamps long capability labels at 80 characters). */ full: string; scopes: string[] }
export interface ScenarioQuestionView { id: "capability" | "audience" | "data"; prompt: string; reason: string; selectedId: string | null; selectedLabel: string | null; options: ScenarioOptionView[]; collapsed: boolean; /** One option per line with its full text; chips are for short options only. */ list: boolean }
export const COLLAPSE_ABOVE = 6;
const LIST_ABOVE = 34;
/** Single-choice questions with their current answer. An unanswered question stays unanswered; every option is kept, in full. */
export function scenarioSummary(g: Guide): { questions: ScenarioQuestionView[]; answered: number } {
  const claims = claimsById(g);
  const questions = g.questions.map((q): ScenarioQuestionView => {
    const options = q.options.map((o): ScenarioOptionView => {
      const cap = q.id === "capability" ? g.capabilities.options.find((c) => c.id === o.id) : undefined;
      // a clamped label ends with an ellipsis: the provider's own description of the scope is the full text
      const text = cap ? claims.get(cap.claimIds[0] ?? "")?.text.replace(/^Scope \S+: /, "").replace(/\.$/, "") : undefined;
      const full = o.label.endsWith("…") && text && text.length > o.label.length - 1 ? text : o.label;
      return { id: o.id, label: o.label, full, scopes: cap?.scopes ?? [] };
    });
    const selectedId = g.scenario[q.id] ?? null;
    const picked = selectedId === null ? null : options.find((o) => o.id === selectedId);
    return { id: q.id, prompt: q.prompt, reason: q.reason, selectedId, selectedLabel: selectedId === null ? null : picked?.full ?? selectedId.replace(/_/g, " "), options, collapsed: options.length > COLLAPSE_ABOVE, list: options.length > COLLAPSE_ABOVE || options.some((o) => o.full.length > LIST_ABOVE) };
  });
  return { questions, answered: questions.filter((q) => q.selectedId !== null).length };
}

// ---------- managed OAuth ----------
export type ManagedState = "not_assessed" | "covered" | "not_covered" | "unknown";
const MSTATE: Record<string, ManagedState> = { not_checked: "not_assessed", supported: "covered", not_available: "not_covered", unknown: "unknown" };
const PSTATE: Record<string, { state: "yes" | "no" | "unknown" | "not_assessed"; text: string }> = { yes: { state: "yes", text: "Yes" }, no: { state: "no", text: "No" }, unknown: { state: "unknown", text: "Not established" }, not_checked: { state: "not_assessed", text: "Not assessed" } };
const SHORT_CHECK: Record<string, string> = { coverage: "Actions and triggers", limits: "Operational limits", custody: "Who holds the tokens" };
export function managedView(g: Guide) {
  const s = managedSummary(g);
  const checks = g.managed.checks.map((c, i) => ({ id: c.id, short: SHORT_CHECK[c.id] ?? c.id, question: s.checks[i]!.question, answer: s.checks[i]!.answer, state: MSTATE[c.state] ?? "unknown", claimIds: c.claimIds }));
  return {
    headline: s.headline,
    notAssessed: checks.every((c) => c.state === "not_assessed"),
    checks,
    distinctions: g.managed.properties.map((p) => ({ n: p.n, name: p.name, ...(PSTATE[p.state] ?? PSTATE["unknown"]!), claimIds: p.claimIds })),
  };
}

// ---------- evidence ----------
export type EvidenceItem = { kind: "quote"; quote: string; url: string | null; host: string | null; retrieved: string | null; official: boolean; rendered?: boolean } | { kind: "observation"; id: string; relation: string };
export interface EvidenceViewModel { id: string; label: Claim["label"]; validated: boolean; text: string; gap?: string; items: EvidenceItem[] }
export function evidenceView(g: Guide, refs: SourceRefLike[], id: string): EvidenceViewModel | null {
  const c = claimsById(g).get(id);
  if (!c) return null;
  const items = c.evidence.map((e): EvidenceItem => {
    if (e.kind === "observation") return { kind: "observation", id: e.observationId, relation: e.relation };
    const url = safeSourceUrl(e.sourceId, refs);
    let host: string | null = null;
    try { host = url ? new URL(url).host : null; } catch { host = null; }
    const ref = refs.find((r) => r.id === e.sourceId);
    return { kind: "quote", quote: e.quote, url, host, retrieved: e.retrievedAt ? e.retrievedAt.slice(0, 10) : null, official: ref?.class === "official", ...(ref?.retrieval === "rendered" ? { rendered: true } : {}) };
  });
  return { id: c.id, label: c.label, validated: c.validation.outcome !== "unvalidated", text: c.text, ...(c.gap ? { gap: c.gap } : {}), items };
}

/** A link to an official https page behind these claims, labelled with its address. Third-party and non-https sources are never offered. */
export function officialLink(g: Guide, refs: SourceRefLike[], claimIds: string[]): { href: string; label: string } | null {
  const claims = claimsById(g);
  for (const id of claimIds) for (const e of claims.get(id)?.evidence ?? []) {
    if (e.kind !== "source" || refs.find((r) => r.id === e.sourceId)?.class !== "official") continue;
    const href = safeSourceUrl(e.sourceId, refs);
    if (!href) continue;
    const u = new URL(href);
    const label = `${u.host}${u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "")}`;
    return { href, label: label.length > 64 ? `${label.slice(0, 63)}…` : label };
  }
  return null;
}

// ---------- observations ----------
export type ObservationRow =
  | { who: "code"; id: string; atIst: string; target: string; observed: string; elapsed: string | null; stoppedAt: string | null; next: string | null; claimIds: string[] }
  | { who: "human"; id: string; atIst: string; measured: string; confirmed: number; described: number; statements: Array<{ id: string; text: string; support: string; claimIds: string[] }> };
export function observationRows(g: Guide): ObservationRow[] {
  const code = g.observations.code.map((o): ObservationRow => ({ who: "code", id: o.id, atIst: o.atIst, target: o.target ?? o.kind, observed: `returned ${String(o.status)}`, elapsed: o.elapsedMs !== undefined ? `${o.elapsedMs} ms` : null, stoppedAt: o.stoppingPoint ?? null, next: o.nextHumanAction ?? null, claimIds: o.claimIds }));
  const human = g.observations.human.map((h): ObservationRow => ({ who: "human", id: h.id, atIst: h.atIst, measured: h.measuredActiveMinutes === null ? "time not measured" : `${h.measuredActiveMinutes} active minutes`, confirmed: h.statements.filter((s) => s.support === "user_confirmed").length, described: h.statements.filter((s) => s.support !== "user_confirmed").length, statements: h.statements.map((s) => ({ id: s.id, text: s.text, support: s.support === "user_confirmed" ? "confirmed by the person" : "described from screenshots", claimIds: s.claimIds })) }));
  return [...code, ...human];
}

/** One line for the top of "We tried it": how many attempts of each kind. Counts only; no outcome is implied. */
export function observationOverview(g: Guide): { code: number; human: number; line: string } {
  const code = g.observations.code.length;
  const human = g.observations.human.length;
  const part = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts = [code ? part(code, "safe request by code", "safe requests by code") : "", human ? part(human, "human setup attempt", "human setup attempts") : ""].filter(Boolean);
  return { code, human, line: parts.length ? parts.join(" and ") : "No attempt was recorded for this application" };
}

export { uncertainties };
