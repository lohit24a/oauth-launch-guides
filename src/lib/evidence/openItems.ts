// A statement rejected because its citation could not be matched is never evidence. When it could restrict a route, that
// route stays open until separately validated evidence establishes the SAME requirement, as judged by the support check
// (layer 5) in the same batched call. Nothing is matched on keywords, and a rejected statement never closes anything.
import type { Candidate, Claim, GateFact } from "./ledger.ts";
import type { GapCheck, SemanticReport } from "./semantic.ts";
import type { OpenItem } from "../research/types.ts";

type OwnRoute = OpenItem["routes"][number];

/** Gate facts that state a requirement or restriction. An exemption or an availability statement never closes a gap. */
const REQUIREMENT_KINDS = new Set<GateFact["kind"]>(["prerequisite", "paid_tier", "mandatory_approval", "security_assessment", "restricted_access", "route_unavailable"]);
const onRoute = (g: GateFact, route: OwnRoute) => g.route === route || g.route === "any";

/** The gate kinds that usually state each kind of open item: compared first, never the only ones compared. */
const SAME_KIND: Record<OpenItem["kind"], ReadonlyArray<GateFact["kind"]>> = {
  approval: ["mandatory_approval"], security_review: ["security_assessment", "mandatory_approval"], prerequisite: ["prerequisite"],
  paid: ["paid_tier"], restriction: ["restricted_access", "route_unavailable"], cap: ["restricted_access", "prerequisite"],
};
/** Comparisons one support check can hold beside its claims; a statement not compared simply stays open. */
const MAX_COMPARISONS = 48;
/** A claim can close a statement only if it covers it: not optional, nor narrowed by a condition the statement lacks. */
const covers = (c: Claim, item: OpenItem) => !c.gate!.optional && (!!item.appliesTo || (!c.gate!.trigger && !c.conditions?.when));

/** Requirement claims on an item's routes, offered to the support check as possibly the same requirement. */
export function gapChecks(items: readonly OpenItem[], claims: readonly Claim[]): GapCheck[] {
  const perItem = items.map((item, i) => claims
    .filter((c) => c.gate && REQUIREMENT_KINDS.has(c.gate.kind) && item.routes.some((r) => onRoute(c.gate!, r)) && covers(c, item))
    .sort((a, b) => Number(!SAME_KIND[item.kind].includes(a.gate!.kind)) - Number(!SAME_KIND[item.kind].includes(b.gate!.kind)))
    .map((c) => ({ id: `gap${i}.${c.id}`, claimId: c.id, statement: item.statement, kind: item.kind.replace(/_/g, " "), routes: item.routes.map((r) => (r === "own_test" ? "testing" : "launch")), ...(item.appliesTo ? { appliesTo: item.appliesTo } : {}) })));
  // one comparison per statement in turn, so every statement is compared within the bound
  const out: GapCheck[] = [];
  for (let k = 0; out.length < MAX_COMPARISONS && perItem.some((p) => k < p.length); k++) for (const p of perItem) if (p[k] && out.length < MAX_COMPARISONS) out.push(p[k]!);
  return out;
}

/** The routes of an item still open: a route closes only when a claim that passed every check was judged the same requirement. */
export function openRoutes(item: OpenItem, checks: readonly GapCheck[], report: SemanticReport, claims: readonly Claim[]): OwnRoute[] {
  const index = checks.filter((c) => c.statement === item.statement);
  const closing = index.filter((c) => report.status === "ok" && report.pairs.get(c.id) === "yes")
    .flatMap((c) => claims.filter((x) => x.id === c.claimId && x.validation.outcome === "validated" && x.policy.status === "current"));
  return item.routes.filter((r) => !closing.some((c) => onRoute(c.gate!, r)));
}

const KIND_WORDS: Record<OpenItem["kind"], string> = {
  approval: "an approval requirement", security_review: "a security or certification review", prerequisite: "a prerequisite",
  paid: "a paid plan or fee", restriction: "an access restriction", cap: "a user or connection limit",
};
const ROUTE_WORDS: Record<OwnRoute, string> = { own_test: "testing", own_production: "launch" };

/**
 * The ledger entry for a gap that stays open, in the existing gap-claim shape. It names the kind and the page in plain
 * words; the rejected statement itself is never stored or shown.
 */
export function gapClaim(item: OpenItem, i: number, routes: OwnRoute[], page: string | undefined): Candidate {
  const field = routes.length > 1 ? "registration" : routes[0] === "own_test" ? "testing" : "production";
  const where = page && page.startsWith("https://") ? ` on ${page.split("?")[0]}` : "";
  return {
    key: `gap:open:${i + 1}`, field, topic: "unknown_gap", evidence: [], origin: "code_gap",
    text: `${KIND_WORDS[item.kind].charAt(0).toUpperCase()}${KIND_WORDS[item.kind].slice(1)} for ${routes.map((r) => ROUTE_WORDS[r]).join(" and ")} is mentioned${where} but could not be verified.`.slice(0, 300),
    gap: `open_requirement:${routes.join("+")} — the statement's citation could not be matched to the page`,
  };
}

/** The routes an open-requirement gap claim concerns; empty for any other gap. */
export function gapRoutes(gap: string | undefined): string[] {
  const m = /^open_requirement:([a-z_+]+)/.exec(gap ?? "");
  return m ? m[1]!.split("+") : [];
}
