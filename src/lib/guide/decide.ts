// Deterministic decision engine (Part 2C): TypeScript only, no AI call, no numeric scores, no rules framework.
// It reads the validated ledger, the selected scenario and an explicit evaluation date, and computes per-route verdicts
// (the six categories of master document §4), two-stage timelines and managed suitability from the SAME claims.
import { isAccessCredit, type Claim, type GateFact, type GateKind, type Ledger, type Rejected, type Route } from "../evidence/ledger.ts";
import { FIELD_SPECS } from "../research/types.ts";
import { normalizeQuoteText } from "../evidence/text.ts";
import { capabilityOptions, matchWhen, SCENARIO_KEYS, type Scenario } from "./scenario.ts";
import { humanizeReason, UNCONFIRMED_ACTION } from "./render.ts";
import { gapRoutes } from "../evidence/openItems.ts";
import { ownDeveloperHost } from "../sources/devHost.ts";
import { PROPERTY_NAMES, VERDICT_NAMES, type Managed, type RangeOut, type Ref, type RouteResult, type Timeline, type Verdict } from "./types.ts";

const BLOCKER_RANK: Partial<Record<GateKind, number>> = { route_unavailable: 5, restricted_access: 4, mandatory_approval: 3, security_assessment: 3, prerequisite: 2, paid_tier: 2 };
const VERDICT_RANK: Record<Verdict, number> = { not_supported: 5, restricted_access: 4, approval_required: 3, conditional: 2, self_service: 1, unknown: 0 };
const rank = (k: GateKind | undefined) => (k ? BLOCKER_RANK[k] ?? 0 : 0);

export interface Unresolved { reason: string; kind?: GateKind; rank: number; claimIds: string[]; rejected?: Rejected; claim?: Claim; access?: boolean }
interface Blocker extends Ref { rank: number; route: Route }
export interface RouteEval { result: RouteResult; active: Claim[]; blockers: Blocker[]; unresolved: Unresolved[]; /** What can change the result (reviewed guides: all unresolved). */ material?: Unresolved[]; /** Validated statements that this route is open. */ access: Claim[]; /** A requirement on this route that could not be verified. */ openGap?: Claim }

const ref = (c: Claim): Ref => ({ text: c.text, claimIds: [c.id], ...(c.gate?.approver ? { approver: c.gate.approver } : {}), ...(c.gate?.trigger ? { trigger: c.gate.trigger } : {}) });
/** Gate kinds that state a requirement or restriction (as opposed to viability, timing, scope or managed facts). */
const REQUIREMENT_KINDS = new Set<GateKind>(["prerequisite", "paid_tier", "mandatory_approval", "security_assessment", "restricted_access", "route_unavailable"]);
const onRoute = (g: GateFact | undefined, route: Route) => !!g && (g.route === route || g.route === "any");

/** A personal token or API key is access to one's own account, never a developer's OAuth app. */
const appRoute = (c: Claim) => c.gate?.mechanism !== "personal_token" && c.gate?.mechanism !== "api_key";

function registrationClaim(ledger: Ledger): Claim | undefined {
  return ledger.claims.find((c) => c.field === "registration" && c.component === "registration_path" && c.validation.outcome === "validated" && c.label !== "Unknown" && (c.componentStatus ?? "satisfied") === "satisfied" && appRoute(c));
}

/**
 * Validated official statements that this route is open: an exemption, a statement that use or distribution is open,
 * and (for testing only) a statement about test access. The sentence that explains how to register, or one about a
 * personal token, never counts as proof that the result may be used.
 */
function accessStatements(claims: Claim[], route: "own_test" | "own_production", s: Scenario, live = false): Claim[] {
  const quotes = (c: Claim) => c.evidence.flatMap((e) => (e.kind === "source" ? [normalizeQuoteText(e.quote)] : []));
  // reviewed guides: a different passage than the registration sentence. Live guides: the role-aware support check has
  // judged the claim as an access statement, so one passage may support both when it explicitly says so (2026-12-08).
  const registration = new Set(live ? [] : claims.filter((c) => c.gate?.kind === "route_available").flatMap(quotes));
  return claims.filter((c) => {
    if (c.validation.outcome !== "validated" || c.label === "Unknown" || c.policy.status !== "current") return false;
    // a personal token or API key reaches one's own account: it is never access through an OAuth app
    if (live && c.gate && !appRoute(c)) return false;
    const exemption = c.gate?.kind === "no_approval_required";
    if (matchWhen(c.conditions?.when, s) !== "match" || (c.gate && (!onRoute(c.gate, route) || (c.gate.optional && !exemption) || c.gate.trigger))) return false;
    const openUse = c.field === "production" && c.component === "eligibility_gates" && c.componentStatus === "not_applicable";
    // a documented test blocker is not a statement that testing is open (live guides; reviewed guides as approved)
    const testing = route === "own_test" && c.field === "testing" && (c.component === "test_access" || (!live && c.component === "test_blockers"));
    // a requirement says what you must do, never that the route is open
    if ((c.gate && REQUIREMENT_KINDS.has(c.gate.kind)) || (!exemption && !openUse && !testing)) return false;
    const own = quotes(c);
    return own.length === 0 || own.some((q) => !registration.has(q));
  });
}

/** The retrieved official page a person should open first: authorization docs, then developer docs, then the homepage. */
/** The retrieved official page to open first, never one of `exclude` (pages whose evidence the check refused to apply); undefined when none is left. */
function officialPage(ledger: Ledger, exclude: string[] = [], live = false): string | undefined {
  const out = new Set(exclude);
  // live guides: never a legal, marketing or token-introspection page as the place to start (owner decision 2026-12-10)
  const unsuitable = (u: string) => live && /\/(?:legal|privacy|terms|cookies?|blog|customers?|press|careers)(?:\/|$|[-_])|introspect|\/token\/|authorized-by/i.test(u);
  const official = ledger.sourceRefs.filter((r) => r.class === "official" && r.url.startsWith("https://") && !out.has(r.url) && !unsuitable(r.url)).map((r) => r.url);
  const home = ledger.identity.homepageUrl && !out.has(ledger.identity.homepageUrl) ? ledger.identity.homepageUrl : undefined;
  return official.find((u) => /oauth|authori[sz]|authenticat/i.test(u)) ?? official.find((u) => /developer|\/docs|\/api(?:\/|$)/i.test(u)) ?? home;
}
function bestOfficialPage(ledger: Ledger): string {
  return officialPage(ledger) ?? "see the identity section";
}
/**
 * Live guides: the page a person should open when setup is still open. The page a validated registration claim cites,
 * else an official page about registering an app or its credentials, else the homepage. A generic authentication,
 * token-introspection, legal or marketing page is never offered as the place to start (owner correction 2026-12-10).
 */
function liveStart(ledger: Ledger, credentialKnown = false): { url: string; docs: boolean } {
  const home = ledger.identity.homepageUrl ?? "see the identity section";
  // with a credential route established, an open access question may point to official authorization docs
  if (credentialKnown) return { url: officialPage(ledger, [], true) ?? home, docs: false };
  const reg = registrationClaim(ledger)?.evidence.flatMap((e) => (e.kind === "source" ? [e.sourceId] : [])).map((id) => ledger.sourceRefs.find((r) => r.id === id)?.url).find((u) => !!u && u.startsWith("https://"));
  if (reg) return { url: reg, docs: false };
  const official = ledger.sourceRefs.filter((r) => r.class === "official" && r.url.startsWith("https://")).map((r) => r.url);
  const registration = official.find(isRegistrationPage);
  if (registration) return { url: registration, docs: false };
  // otherwise the provider's own developer documentation, never a page nobody read and never a registration claim
  const docs = developerDocsPage(official, ledger.identity.homepageUrl) ?? official.find(isDeveloperPortal);
  return docs ? { url: docs, docs: true } : { url: home, docs: false };
}
const startText = (s: { url: string; docs: boolean }) => (s.docs ? `the developer documentation at ${s.url}` : s.url);
/** A page already read from the provider's own developer host: its front page, else the page closest to it. */
function developerDocsPage(official: string[], homepageUrl: string | undefined): string | undefined {
  if (!homepageUrl) return undefined;
  // never a legal, token, or generic authorization page as the place to start (owner correction 2026-12-10)
  const own = official.filter((u) => { const p = parts(u); return !!p && ownDeveloperHost(p.host, homepageUrl) && !/\.(?:txt|xml|md|json)$|sitemap|llms|robots|introspect|\/legal\/|privacy|cookie|terms|\/token\/|authorized-by|oauth|authori[sz]|authenticat/i.test(u); });
  return own.find((u) => parts(u)!.path === "/") ?? [...own].sort((a, b) => parts(a)!.path.length - parts(b)!.path.length)[0];
}

// A word such as "register" in an address proves nothing: a marketplace listing for another company's product can
// carry it (Fortnox, 2026-12-11). Without a validated claim, only the provider's own developer documentation is offered.
const DOCS_HOST = /^(?:developers?|docs?|apidocs)\./i;
const DOCS_SECTION = /\/(?:docs?|documentation|developers?|reference|apidocs|api-docs)(?:\/|$)/i;
const LISTING = /\/(?:marketplace|directory|integration[a-z]*)\/[^/]+/i;
const REGISTRATION_PAGE = /regist(?:er|ering|ration)[-_](?:an?[-_])?(?:your[-_])?(?:new[-_])?(?:app|application|integration|client)|(?:app|application|client)[-_]regist|\/regist(?:er|ration)\/?$|creat(?:e|ing)[-_](?:an?[-_])?(?:your[-_])?(?:new[-_])?app|app[-_]credentials|client[-_]id|developer[-_]console|getting[-_]started/i;
function parts(url: string): { host: string; path: string } | null {
  try { const u = new URL(url); return { host: u.hostname, path: u.pathname }; } catch { return null; }
}
function isRegistrationPage(url: string): boolean {
  const u = parts(url);
  if (!u || /introspect|\/legal\/|privacy|cookie/i.test(url)) return false;
  const inDocs = DOCS_SECTION.test(u.path);
  return (inDocs || (DOCS_HOST.test(u.host) && !LISTING.test(u.path))) && REGISTRATION_PAGE.test(u.path);
}
/** The front page of the provider's developer site or section. */
function isDeveloperPortal(url: string): boolean {
  const u = parts(url);
  return !!u && /^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/(?:developers?\/?|(?:developers?\/)?developer-portal\/?)$/i.test(u.path);
}

const sentence = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

/** A URL the agent actually requested (query removed), from the logged probe of that kind. */
const probed = (ledger: Ledger, kind: "console" | "authorize-dummy") => ledger.observationRefs.find((o) => o.recordedBy === "code" && o.kind === kind && typeof o.status === "number" && o.target)?.target?.replace(/\?.*$/, "");

interface ActionParts { reviewed: boolean; credential?: Claim; prereqs: Claim[]; open: Claim[]; approvals: Claim[]; restricted: Claim[]; unavailable: Claim[]; reasons: string[]; unresolved: Unresolved[]; material?: Unresolved[]; hasAccess?: boolean; openGap?: Claim }

/** What the developer can do now, built only from validated claims and logged probes. */
function nextActionFor(ledger: Ledger, route: "own_test" | "own_production", verdict: Verdict, parts: ActionParts): Ref {
  if (verdict === "approval_required") return { text: `${parts.prereqs.length ? "Satisfy the documented prerequisites, then " : ""}prepare and submit the provider's required approval: ${parts.approvals[0]!.text}`, claimIds: [parts.approvals[0]!.id] };
  if (verdict === "restricted_access") return { text: `Request the restricted or partner access this route requires: ${parts.restricted[0]!.text}`, claimIds: [parts.restricted[0]!.id] };
  if (verdict === "not_supported") return { text: `This route is not supported (${parts.unavailable[0]?.text ?? "evidenced unavailability"}); use another route if one is established.`, claimIds: parts.unavailable[0] ? [parts.unavailable[0].id] : [] };

  if (verdict === "unknown" && !parts.reviewed) return liveUnknownAction(ledger, route, parts);
  const provider = ledger.identity.provider ?? ledger.identity.canonicalName ?? "the provider";
  // a reviewed registration note was checked by a person; live, only a credential route says how to register
  const credential = parts.credential ?? (parts.reviewed ? registrationClaim(ledger) : undefined);
  const steps: string[] = [];
  const ids: string[] = [];
  if (credential) {
    const consoleUrl = probed(ledger, "console");
    steps.push(credential.gate?.mechanism === "public_client" ? `No app registration is needed: ${sentence(credential.text)}` : `Register your app: ${sentence(credential.text)}${consoleUrl ? ` Console: ${consoleUrl}.` : ""}`);
    ids.push(credential.id);
  } else steps.push(`No way to create credentials was established; ask ${provider} how to register an OAuth app, starting from ${parts.reviewed ? bestOfficialPage(ledger) : startText(liveStart(ledger))}.`);
  if (parts.prereqs.length) {
    steps.push(`Meet the documented requirement${parts.prereqs.length > 1 ? "s" : ""}: ${parts.prereqs.map((p) => sentence(p.text)).join(" ")}`);
    ids.push(...parts.prereqs.map((p) => p.id));
  }
  for (const c of parts.open) { steps.push(`If ${c.gate!.trigger}: ${sentence(c.text)}`); ids.push(c.id); }
  const authorize = credential ? probed(ledger, "authorize-dummy") : undefined;
  if (authorize) steps.push(`Send your authorization request to ${authorize} (the agent only tried it with a dummy client id).`);
  if (verdict === "unknown") {
    const open = [...new Set(parts.reasons.filter((r) => r !== "no_route_viability_evidence").map((r) => humanizeReason(r, parts.unresolved[0]?.kind)))].slice(0, 2);
    if (open.length) steps.push(`Before ${route === "own_test" ? "relying on this for testing" : "public launch"}, confirm with ${provider}: ${open.join("; ")}.`);
  }
  return { text: steps.join(" "), claimIds: [...new Set(ids)] };
}

/** Live Unknown: what is established, the one open item that matters most, and the page to check (no model call). */
function liveUnknownAction(ledger: Ledger, route: "own_test" | "own_production", parts: ActionParts): Ref {
  const provider = ledger.identity.provider ?? ledger.identity.canonicalName ?? "the provider";
  const steps: string[] = [];
  const ids: string[] = [];
  const usable = (c: Claim) => c.validation.outcome === "validated" && c.label !== "Unknown" && c.policy.status === "current";
  if (parts.credential) {
    const consoleUrl = probed(ledger, "console");
    steps.push(parts.credential.gate?.mechanism === "public_client" ? `No app registration is needed: ${sentence(parts.credential.text)}` : `Register your app: ${sentence(parts.credential.text)}${consoleUrl ? ` Console: ${consoleUrl}.` : ""}`);
    ids.push(parts.credential.id);
  } else {
    // an API key or personal token is access to one's own account: say so instead of inventing an OAuth route
    const alt = ledger.claims.find((c) => usable(c) && (c.gate?.mechanism === "api_key" || c.gate?.mechanism === "personal_token"));
    // registration is separate from eligibility: say what IS established about credentials, never that nothing was found
    const forTesting = route === "own_production" ? ledger.claims.find((c) => usable(c) && c.gate?.kind === "route_available" && c.gate.route === "own_test" && appRoute(c)) : undefined;
    // only a registration statement whose structure passed the checks (a gate fact, such as "create a team and an app
    // first"); a bare registration credit can be marketing text (Healthchecks, 2026-12-08) and is never offered as one
    const registered = ledger.claims.find((c) => usable(c) && c.field === "registration" && c.component === "registration_path" && (c.componentStatus ?? "satisfied") === "satisfied" && !!c.gate && appRoute(c));
    if (alt) { steps.push(`The pages read describe ${alt.gate!.mechanism === "api_key" ? "API keys" : "personal access tokens"}, which reach your own account, not an OAuth app that other people can authorize: ${sentence(alt.text)}`); ids.push(alt.id); }
    else if (forTesting) { steps.push(`Register your app: ${sentence(forTesting.text)} This is established for testing; whether the same app may be used for public launch is not established.`); ids.push(forTesting.id); }
    else if (registered) { steps.push(`Registering an app is documented: ${sentence(registered.text)} Whether it gives you OAuth credentials for this route is not established.`); ids.push(registered.id); }
    else steps.push("No way to create OAuth credentials was found in the pages read.");
  }
  for (const b of [...parts.unavailable, ...parts.restricted, ...parts.approvals]) { steps.push(`Established: ${sentence(b.text)}`); ids.push(b.id); }
  const prereqs = parts.prereqs.filter((p) => !ids.includes(p.id)); // a statement already given above is not repeated
  if (prereqs.length) { steps.push(`Meet the documented requirement${prereqs.length > 1 ? "s" : ""}: ${prereqs.map((p) => sentence(p.text)).join(" ")}`); ids.push(...prereqs.map((p) => p.id)); }
  for (const c of parts.open) { steps.push(`If ${c.gate!.trigger}: ${sentence(c.text)}`); ids.push(c.id); }
  const authorize = parts.credential ? probed(ledger, "authorize-dummy") : undefined;
  if (authorize) steps.push(`Send your authorization request to ${authorize} (the agent only tried it with a dummy client id).`);
  const pageOf = (sourceIds: string[] | undefined) => (sourceIds ?? []).map((id) => ledger.sourceRefs.find((r) => r.id === id)?.url).find((u) => !!u && u.startsWith("https://"));
  const terms = ledger.sourceRefs.find((r) => r.class === "official" && r.url.startsWith("https://") && /terms|polic|guideline|agreement|licen/i.test(r.url))?.url;
  const clip = (t: string) => (t.length > 220 ? `${t.slice(0, 220).replace(/\s\S*$/, "")}…` : t);
  const top = [...(parts.material ?? [])].sort((a, b) => b.rank - a.rank)[0];
  let open: string | undefined;
  let where: string | undefined;
  // The check judged the evidence not applicable (another product, a wrong route or an unsupported condition: the record cannot say which),
  // so the claim keeps blocking but is not presented as evidence, and the reader is never sent to the page it came from.
  const notApplicable = !!top?.rejected && top.rejected.reasons.includes("semantic:applicability_mismatch");
  if (top?.rejected && notApplicable) {
    open = "This evidence could not be established as applicable to your selected route, so it is not used.";
    where = officialPage(ledger, (top.rejected.sourceIds ?? []).flatMap((id) => ledger.sourceRefs.find((r) => r.id === id)?.url ?? []), true);
  } else if (top?.rejected) { open = UNCONFIRMED_ACTION; where = pageOf(top.rejected.sourceIds); } // never the rejected model statement
  // a validated statement whose condition is unanswered is established; only whether it applies is open
  else if (top?.claim) { open = top.claim.validation.outcome === "validated" ? `Established, but whether it applies depends on your case: "${sentence(clip(top.claim.text))}"` : `Not verified: "${sentence(clip(top.claim.text))}"`; where = pageOf(top.claim.evidence.flatMap((e) => (e.kind === "source" ? [e.sourceId] : []))); }
  else if (parts.openGap) open = parts.openGap.text;
  else if (parts.reasons.includes("setup_requirements_not_assessed")) open = "Setup requirements were not fully assessed in this run, so one may be missing.";
  else if (parts.reasons.some((r) => r.startsWith("coverage_missing:"))) open = "The permissions this capability needs were not established.";
  else if (!parts.hasAccess) { open = route === "own_test" ? "No page read says whether you can test your own app before any review." : "No page read says whether you may offer your app to other people."; where = terms; }
  if (open) steps.push(notApplicable ? (where ? `${open} Check ${where} or ask ${provider}.` : `${open} Ask ${provider}.`) : `${open} Check ${where ?? startText(liveStart(ledger, !!parts.credential))} or ask ${provider}.`);
  return { text: steps.join(" "), claimIds: [...new Set(ids)] };
}

export interface RuleOptions {
  /** Reviewed guides: a documented requirement the answers cannot decide is an open condition, not missing evidence. */
  openConditions?: boolean;
}

/** Requirement kinds a capability-specific condition can carry (an approval, an assessment, a prerequisite or a paid tier). */
const CAPABILITY_KINDS = new Set<GateKind>(["mandatory_approval", "security_assessment", "prerequisite", "paid_tier"]);
/** The capability a requirement is limited to (its `when`, else a non-scope gate's capabilityId), if any. */
const capabilityOf = (c: Claim): string | undefined => c.conditions?.when?.capability?.[0] ?? (c.gate && c.gate.kind !== "scope_mapping" ? c.gate.capabilityId : undefined);

function applicable(claims: Claim[], route: Route, s: Scenario, rules: RuleOptions) {
  const active: Claim[] = [], uncertain: Claim[] = [], conflicted: Claim[] = [], optionalPath: Claim[] = [], open: Claim[] = [], aside: Claim[] = [], capability: Claim[] = [];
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
    // live guides, no capability chosen: a requirement limited to one capability is that capability's condition, shown
    // as "If your app needs …"; it neither blocks the whole route nor makes it Unknown (owner decision 2026-12-10)
    const cap = capabilityOf(c);
    if (!rules.openConditions && !s.capability && cap && CAPABILITY_KINDS.has(g.kind) && !g.optional && g.approver !== "end_user") {
      const { capability: _c, ...rest } = c.conditions?.when ?? {};
      if (matchWhen(Object.keys(rest).length ? rest : undefined, s) === "match") { capability.push(c); continue; }
    }
    // A documented trigger that no scenario answer can decide: it applies only on the optional path it belongs to, or it
    // is unresolved. Live guides treat a trigger expressed through `when` and matched by the selection as enforced. In a
    // reviewed guide `when` alone means the answers decide it; a `trigger` means they cannot, so the condition stays open.
    const openKind = !!rules.openConditions && REQUIREMENT_KINDS.has(g.kind);
    // Live guides (owner decision 2026-12-11): a validated prerequisite that applies only in a stated case is a known
    // condition of the route ("If …"), not a missing fact. Never an approval, restriction or fee, and never one that
    // needs the provider's or the end user's approval: those stay unresolved.
    const documentedCondition = !rules.openConditions && g.kind === "prerequisite" && g.approver !== "provider" && g.approver !== "end_user";
    if (g.trigger && !g.optional && (openKind || !c.conditions?.when)) {
      if (g.requirement && optionalKeys.has(g.requirement)) optionalPath.push(c);
      else if (openKind && a === "match" && s.audience && g.asideFor?.includes(s.audience)) aside.push(c);
      else if ((openKind || documentedCondition) && a === "match") open.push(c);
      else uncertain.push(c);
    } else if (a === "match") active.push(c);
    else uncertain.push(c);
  }
  return { active, uncertain, conflicted, optionalPath, open, aside, capability };
}

const MANAGED_KINDS = new Set<GateKind>(["managed_property", "managed_limits", "managed_custody"]);

/**
 * Uncertainty only counts where it can change this route's result: managed-coverage facts never affect an own-app route,
 * and a scope fact affects a route only for the selected capability it concerns (or when it cannot be attributed).
 */
function concerns(ledger: Ledger, s: Scenario, gate: { kind: GateKind; capabilityId?: string }): boolean {
  if (MANAGED_KINDS.has(gate.kind)) return false;
  if (gate.kind !== "scope_mapping") return true;
  if (!s.capability) return false;
  if (!gate.capabilityId || gate.capabilityId === s.capability) return true;
  const selected = capabilityOptions(ledger).find((o) => o.id === s.capability)?.scopes ?? [];
  const other = ledger.claims.find((c) => c.gate?.capabilityId === gate.capabilityId)?.gate?.scopes ?? [];
  return other.some((x) => selected.includes(x));
}

function unresolvedFor(ledger: Ledger, claims: Claim[], rejected: Rejected[], route: Route, uncertain: Claim[], conflicted: Claim[], s: Scenario, rules: RuleOptions): Unresolved[] {
  // a reviewed claim's conditions were written and checked by a person; a model-proposed one is not trusted live
  const elsewhere = (r: Rejected) => !!rules.openConditions && matchWhen(r.conditions?.when, s) === "no_match";
  // how long an optional or exempted process takes cannot change whether the route is open
  const notNeeded = new Set(claims.filter((c) => c.validation.outcome === "validated" && onRoute(c.gate, route) && (c.gate!.optional || c.gate!.kind === "no_approval_required") && matchWhen(c.conditions?.when, s) === "match").flatMap((c) => c.gate!.requirement ?? []));
  const idle = (g: { kind: GateKind; requirement?: string | undefined }) => (g.kind === "wait_time" || g.kind === "effort_time") && !!g.requirement && notNeeded.has(g.requirement);
  const out: Unresolved[] = [];
  // ordinary user consent is never an approval requirement, so an unproven statement about it cannot hide one
  for (const c of claims) if (c.validation.outcome !== "validated" && onRoute(c.gate, route) && c.gate!.approver !== "end_user" && !idle(c.gate!) && concerns(ledger, s, c.gate!)) out.push({ reason: `unvalidated:${c.validation.reasons[0] ?? "layer5"}`, kind: c.gate!.kind, rank: rank(c.gate!.kind), claimIds: [c.id], claim: c });
  for (const r of rejected) if (r.critical && r.gate && !elsewhere(r) && !idle(r.gate) && r.gate.approver !== "end_user" && (r.gate.route === route || r.gate.route === "any") && concerns(ledger, s, r.gate)) out.push({ reason: `rejected_layer_${r.layer}:${r.reasons[0] ?? "rejected"}`, kind: r.gate.kind, rank: rank(r.gate.kind), claimIds: [], rejected: r });
  for (const c of conflicted.filter((x) => concerns(ledger, s, x.gate!))) out.push({ reason: "conflicted", kind: c.gate!.kind, rank: Math.max(rank(c.gate!.kind), ...c.policy.conflictsWith?.map((id) => rank(claims.find((x) => x.id === id)?.gate?.kind)) ?? [0]), claimIds: [c.id] });
  for (const cf of ledger.conflicts) {
    if (cf.status !== "unresolved_applicability") continue;
    const cs = cf.claimIds.map((id) => claims.find((c) => c.id === id)).filter((c): c is Claim => !!c && onRoute(c.gate, route) && concerns(ledger, s, c.gate!));
    if (cs.length) out.push({ reason: "unresolved_applicability", kind: cs[0]!.gate!.kind, rank: Math.max(...cs.map((c) => rank(c.gate!.kind))), claimIds: cs.map((c) => c.id) });
  }
  for (const c of uncertain.filter((x) => concerns(ledger, s, x.gate!))) out.push({ reason: "applicability_unresolved", kind: c.gate!.kind, rank: rank(c.gate!.kind), claimIds: [c.id], claim: c });
  return out;
}

/** Live guides: rejected or unvalidated statements that sought an access credit on this route; they may hide a condition. */
function unverifiedAccess(claims: Claim[], rejected: Rejected[], route: "own_test" | "own_production"): Unresolved[] {
  const field = route === "own_test" ? "testing" : "production";
  const out: Unresolved[] = [];
  for (const c of claims) if (c.field === field && !c.gate && c.validation.outcome === "unvalidated" && isAccessCredit(c)) out.push({ reason: `unvalidated_access:${c.validation.reasons[0] ?? "layer5"}`, rank: 0, claimIds: [c.id], claim: c, access: true });
  for (const r of rejected) if (r.critical && !r.gate && r.field === field && isAccessCredit({ field: r.field, component: r.component, componentStatus: r.componentStatus })) out.push({ reason: `rejected_access_layer_${r.layer}:${r.reasons[0] ?? "rejected"}`, rank: 0, claimIds: [], rejected: r, access: true });
  return out;
}

/** The kinds that name a process a duration can belong to. */
const PROCESS_KINDS = new Set<GateKind>(["mandatory_approval", "security_assessment", "prerequisite", "paid_tier", "restricted_access", "no_approval_required"]);
const SAME_KEYS = ["requirement", "mechanism", "trigger", "capabilityId"] as const;
type FactLike = { kind: GateKind; requirement?: string | undefined; mechanism?: string | undefined; trigger?: string | undefined; capabilityId?: string | undefined; optional?: boolean | undefined };

/**
 * Live guides (user decision 2026-12-08): an unresolved item stops blocking only when a validated, current claim on
 * this route establishes the EQUIVALENT fact (kind, requirement, mechanism, trigger, capability, optional,
 * applicability), or, for a duration, when validated evidence establishes its process with the same capability and
 * applicability (it then affects timing only). An unverified access statement is covered only by a validated one with
 * the same credit and applicability whose evidence contains all of its quoted text. Sharing a passage, a process name or
 * a credential route is never enough; conflicts and unresolved conditions are never covered.
 */
function coveredLive(u: Unresolved, claims: Claim[], route: Route): boolean {
  if (u.reason === "conflicted" || u.reason === "unresolved_applicability" || u.reason === "applicability_unresolved") return false;
  const established = claims.filter((c) => c.validation.outcome === "validated" && c.label !== "Unknown" && c.policy.status === "current");
  const conditions = u.rejected ? u.rejected.conditions : u.claim?.conditions;
  if (u.access) {
    const field = route === "own_test" ? "testing" : "production";
    const component = u.rejected?.component ?? u.claim?.component;
    const status = u.rejected?.componentStatus ?? u.claim?.componentStatus ?? "satisfied";
    const quotes = (u.rejected?.quotes ?? u.claim?.evidence.flatMap((e) => (e.kind === "source" ? [e.quote] : [])) ?? []).map(normalizeQuoteText).filter(Boolean);
    return quotes.length > 0 && established.some((v) => v.field === field && v.component === component && (v.componentStatus ?? "satisfied") === status && applicability(v.conditions) === applicability(conditions) && quotes.every((q) => v.evidence.some((e) => e.kind === "source" && normalizeQuoteText(e.quote).includes(q))));
  }
  const f: FactLike | undefined = u.rejected?.gate ?? u.claim?.gate;
  if (!f) return false;
  const onThis = established.filter((c) => onRoute(c.gate, route));
  if (f.kind === "wait_time" || f.kind === "effort_time") return !!f.requirement && onThis.some((c) => c.gate!.requirement === f.requirement && (PROCESS_KINDS.has(c.gate!.kind) || !!c.gate!.optional) && (c.gate!.capabilityId ?? "") === (f.capabilityId ?? "") && applicability(c.conditions) === applicability(conditions));
  return onThis.some((c) => c.gate!.kind === f.kind && SAME_KEYS.every((k) => (c.gate![k] ?? "") === (f[k] ?? "")) && !!c.gate!.optional === !!f.optional && applicability(c.conditions) === applicability(conditions));
}

const applicability = (c: Claim["conditions"]) => JSON.stringify([c?.appliesTo ?? "", ...SCENARIO_KEYS.map((k) => [...(c?.when?.[k] ?? [])].sort())]);

/** The same availability or exemption fact: kind, process, mechanism, trigger, capability and applicability all equal. */
function sameFact(r: Rejected, c: Claim): boolean {
  const a = r.gate, b = c.gate;
  if (!a || !b || a.kind !== b.kind) return false;
  return (["requirement", "mechanism", "trigger", "capabilityId"] as const).every((k) => (a[k] ?? "") === (b[k] ?? "")) && applicability(r.conditions) === applicability(c.conditions);
}

export function evalOwnRoute(ledger: Ledger, claims: Claim[], rejected: Rejected[], route: "own_test" | "own_production", s: Scenario, rules: RuleOptions = {}): RouteEval {
  const { active, uncertain, conflicted, optionalPath, open, aside, capability } = applicable(claims, route, s, rules);
  // reviewed guides keep their approved rules; live guides use the 2026-12-08 coverage and access rules
  const live = !rules.openConditions;
  const unresolved = [...unresolvedFor(ledger, claims, rejected, route, uncertain, conflicted, s, rules), ...(live ? unverifiedAccess(claims, rejected, route) : [])];
  const required = active.filter((c) => !c.gate!.optional && c.gate!.approver !== "end_user"); // optional gates and user consent never block
  const of = (...kinds: GateKind[]) => required.filter((c) => kinds.includes(c.gate!.kind));
  const unavailable = of("route_unavailable"), restricted = of("restricted_access");
  const approvals = of("mandatory_approval", "security_assessment");
  const userConsent = active.filter((c) => c.gate!.approver === "end_user" && REQUIREMENT_KINDS.has(c.gate!.kind));
  const optionalGates = [...active.filter((c) => c.gate!.optional && REQUIREMENT_KINDS.has(c.gate!.kind)), ...optionalPath.filter((c) => REQUIREMENT_KINDS.has(c.gate!.kind))];
  const openRequired = open.filter((c) => c.gate!.approver !== "end_user");
  const asideRequired = aside.filter((c) => c.gate!.approver !== "end_user"); // stated, never counted in the verdict
  const conditional = [...uncertain.filter((c) => c.gate!.trigger && REQUIREMENT_KINDS.has(c.gate!.kind)), ...openRequired, ...asideRequired];
  // capability conditions: the condition names the capability (and the plan or tier when the source gives one)
  const capRef = (c: Claim): Ref => ({ ...ref(c), trigger: `your app needs ${capabilityOf(c)}${c.gate!.trigger ? ` (${c.gate!.trigger})` : ""}` });
  const needsSayso = (c: Claim) => ["mandatory_approval", "security_assessment", "restricted_access", "route_unavailable"].includes(c.gate!.kind) || c.gate!.approver === "provider";
  const prereqs = of("prerequisite", "paid_tier");
  const credential = of("route_available").filter(appRoute);
  // live guides: how to register is the registration claim, not a test-access sentence that happens to be listed first
  if (live) credential.sort((a, b) => Number(b.component === "registration_path") - Number(a.component === "registration_path"));
  const exemptions = active.filter((c) => c.gate!.kind === "no_approval_required"); // an exemption cannot be "optional"
  const access = accessStatements(claims, route, s, live);
  const hasAvail = credential.length > 0;
  // a field that carries requirements and was never assessed may hide one: no positive verdict then
  const requirementFields = new Set(["registration", route === "own_test" ? "testing" : "production"]);
  const unassessed = claims.some((c) => c.label === "Unknown" && requirementFields.has(c.field) && c.gap?.startsWith("assessment_unavailable"));
  // a requirement whose statement could not be verified keeps exactly its own route open
  const openGap = claims.find((c) => c.label === "Unknown" && gapRoutes(c.gap).includes(route));
  const reasons: string[] = [];
  let verdict: Verdict = "unknown";
  if (unavailable.length) verdict = "not_supported";
  else if (restricted.length) verdict = "restricted_access";
  else if (approvals.length) verdict = "approval_required";
  else if (prereqs.length && !hasAvail) reasons.push("prerequisite_without_viability_evidence");
  else if (hasAvail && access.length && !unassessed) {
    // Evidence sufficiency: a credential path and an affirmative access statement (about public use for production).
    // Caps, paid plans or certifications count only when a statement raises them; unresolved candidates still block.
    if (s.capability && !active.some((c) => c.gate!.kind === "scope_mapping" && c.gate!.capabilityId === s.capability)) reasons.push(`coverage_missing:scope_classification.${s.capability}`);
    else verdict = prereqs.length || openRequired.length ? "conditional" : "self_service";
  } else {
    if (unassessed) reasons.push("setup_requirements_not_assessed");
    if (!hasAvail) reasons.push("no_route_viability_evidence");
    if (!access.length) reasons.push(route === "own_test" ? "no_testing_access_statement" : "no_public_use_statement");
  }
  // uncertainty only where it could change the outcome; a positive verdict needs NO material unresolved candidate.
  // Reviewed guides: a rejected claim is not a blocker when validated evidence states the same availability or exemption.
  // Live guides: an item stops blocking only when validated evidence establishes the equivalent fact (coveredLive).
  const material = live ? unresolved.filter((u) => !coveredLive(u, claims, route)) : unresolved.filter((u) => !(u.rejected && [...credential, ...exemptions].some((c) => sameFact(u.rejected!, c))));
  if ((verdict === "self_service" || verdict === "conditional") && material.length) { reasons.push(`unresolved_critical_candidate:${material[0]!.kind ?? material[0]!.reason}`); verdict = "unknown"; }
  if ((verdict === "self_service" || verdict === "conditional") && openGap) verdict = "unknown";
  if (verdict === "unknown" && openGap) reasons.push("open_requirement");
  // a route established on its own evidence, with a requirement for one capability only: Conditional on that capability
  if (verdict === "self_service" && capability.length) { verdict = "conditional"; reasons.push("capability_condition"); }
  else if (verdict !== "unknown" && verdict !== "self_service" && verdict !== "conditional") {
    // an established approval or restriction stays unless an applicable, material, HIGHER requirement is unverified
    const higher = (live ? material : unresolved).filter((u) => u.rank > VERDICT_RANK[verdict]);
    if (higher.length) { reasons.push(`higher_severity_unresolved:${higher[0]!.kind ?? higher[0]!.reason}`); verdict = "unknown"; }
  }
  const shown = live ? material : unresolved;
  // live: approvals, reviews and restrictions are listed first, so a headline that shows two conditions never leaves
  // one of them out in favour of an ordinary prerequisite
  const listed = [...conditional.map((c) => ({ c, r: ref(c) })), ...capability.map((c) => ({ c, r: capRef(c) }))];
  if (live) listed.sort((a, b) => Number(needsSayso(b.c)) - Number(needsSayso(a.c)));
  if (verdict === "unknown") for (const u of shown) reasons.push(`unresolved:${u.reason}:${u.kind ?? "fact"}`);
  const blockers: Blocker[] = [...unavailable, ...restricted, ...approvals].map((c) => ({ ...ref(c), rank: rank(c.gate!.kind), route }));
  const specific = exemptions.filter((c) => c.gate!.requirement);
  const general = exemptions.find((c) => !c.gate!.requirement);
  const result: RouteResult = {
    ...(credential[0] ? { credential: ref(credential[0]) } : {}),
    ...(specific.length ? { exemptions: specific.map(ref) } : {}),
    ...(general ? { noApprovalStated: ref(general) } : {}),
    route, verdict, verdictName: VERDICT_NAMES[verdict], reasons,
    prerequisites: prereqs.map(ref), approvals: approvals.map(ref), optionalGates: optionalGates.map(ref), blockers: blockers.map(({ rank: _rank, route: _route, ...r }) => r),
    conditional: listed.map((x) => x.r), userConsent: userConsent.map(ref),
    unresolved: unresolved.map((u) => ({ reason: u.reason, claimIds: u.claimIds })),
    nextAction: nextActionFor(ledger, route, verdict, { reviewed: !!rules.openConditions, ...(credential[0] ? { credential: credential[0] } : {}), prereqs, open: [...openRequired, ...asideRequired], approvals, restricted, unavailable, reasons, unresolved, material, hasAccess: access.length > 0, ...(openGap ? { openGap } : {}) }),
    claimIds: [...new Set([...active, ...openRequired, ...asideRequired, ...access, ...capability].map((c) => c.id))],
  };
  return { result, active, blockers, unresolved, material: shown, access, ...(openGap ? { openGap } : {}) };
}

/** True when a material unresolved gap on this route ranks above every conditional requirement it states (an unverified restriction must not be displaced by a known conditional approval). */
export function conditionOutranked(e: RouteEval, claims: Claim[]): boolean {
  const top = Math.max(0, ...e.result.conditional.map((r) => rank(claims.find((c) => c.id === r.claimIds[0])?.gate?.kind)));
  return (e.material ?? e.unresolved).some((u) => u.rank > top);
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

/** Only a validated duration is shown. No verdict or no-approval statement establishes that there is no wait. */
function rangeFor(kind: "wait_time" | "effort_time", stage: "test_ready" | "production_ready", ev: RouteEval, verdict: Verdict): RangeOut {
  const label = kind === "wait_time" ? "provider waiting time" : "hands-on effort";
  if (verdict === "not_supported") return { status: "not_applicable", reason: "route_not_supported" };
  // an Unknown verdict never hides an independently supported, applicable effort or waiting range
  const facts = ev.active.filter((c) => c.gate!.kind === kind && c.gate!.stage === stage && c.gate!.total && c.gate!.range && !c.gate!.optional);
  if (facts.length === 0) return { status: "unknown", reason: `no_supported_${label.replace(/ /g, "_")}_range` };
  const first = facts[0]!.gate!.range!;
  if (facts.some((c) => { const r = c.gate!.range!; return r.min !== first.min || r.max !== first.max || r.unit !== first.unit; })) return { status: "unknown", reason: "multiple_differing_total_ranges" };
  return { status: "range", ...(first.min !== undefined ? { min: first.min } : {}), max: first.max, unit: first.unit, claimIds: facts.map((c) => c.id) };
}

export function timelineFor(ledger: Ledger, stage: "test_ready" | "production_ready", ev: RouteEval): Timeline {
  const v = ev.result.verdict;
  const humanMinutes = ledger.observationRefs.filter((o) => o.recordedBy === "human").map((o) => o.activeMinutes);
  const waitMinutes = ledger.observationRefs.filter((o) => o.recordedBy === "human").map((o) => o.providerWaitMinutes);
  const sum = (xs: Array<number | "unknown" | undefined>) => { const n = xs.filter((x): x is number => typeof x === "number"); return n.length ? n.reduce((a, b) => a + b, 0) : null; };
  return {
    stage, route: STAGE[stage], verdict: v,
    handsOn: rangeFor("effort_time", stage, ev, v), providerWait: rangeFor("wait_time", stage, ev, v),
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
