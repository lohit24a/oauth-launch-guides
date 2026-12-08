// Policy dates and applicability (code only). Distinguishes currently effective requirements, officially announced
// upcoming changes, applicable legacy conditions and genuine conflicts. Publication dates alone never decide
// supersession; future requirements never apply to today's verdict; different requirements, scopes, audiences or
// stated applicability are never conflicts.
import { extractMaterialNumbers } from "./numbers.ts";
import { assertedBy, type Claim, type GateFact, type GateKind, type Rejected, type When } from "./ledger.ts";

export function effectiveDate(s: string): { iso: string; precision: "day" | "month" } | null {
  const keys = extractMaterialNumbers(s);
  const day = keys.find((k) => /^date:\d{4}-\d{2}-\d{2}$/.test(k));
  if (day) return { iso: day.slice(5), precision: "day" };
  const month = keys.find((k) => /^date:\d{4}-\d{2}$/.test(k));
  return month ? { iso: `${month.slice(5)}-01`, precision: "month" } : null;
}

function rejectedFrom(c: Claim, layer: 3, reasons: string[]): Rejected {
  return { key: c.key, field: c.field, topic: c.topic, text: c.text.slice(0, 300), ...assertedBy(c), critical: c.critical, layer, reasons };
}

/** Date-based current/upcoming classification, legacy applicability and supersession reference resolution. */
export function classifyPolicy(claims: Claim[], evaluationDate: string): { claims: Claim[]; rejected: Rejected[] } {
  // supersession may reference a claim by key (before ledger assembly) or by id (already resolved); both are idempotent
  const idByKey = new Map<string, string>([...claims.map((c) => [c.key, c.id] as [string, string]), ...claims.map((c) => [c.id, c.id] as [string, string])]);
  const out: Claim[] = [];
  const rejected: Rejected[] = [];
  for (const c of claims) {
    const p = { ...c.policy };
    if (p.status === "legacy" && !c.conditions?.appliesTo?.trim()) { rejected.push(rejectedFrom(c, 3, ["legacy_requires_applicability"])); continue; }
    if (p.status === "superseded") {
      const target = p.supersededBy ? idByKey.get(p.supersededBy) : undefined;
      if (!target) { rejected.push(rejectedFrom(c, 3, ["superseding_claim_not_found"])); continue; }
      p.supersededBy = target;
    }
    if ((p.status === "current" || p.status === "upcoming") && p.effectiveAt) {
      const d = effectiveDate(p.effectiveAt);
      if (d) {
        const inForce = d.precision === "day" ? d.iso <= evaluationDate : evaluationDate.slice(0, 7) > d.iso.slice(0, 7);
        p.status = inForce ? "current" : "upcoming";
      }
    }
    out.push({ ...c, policy: p });
  }
  return { claims: out, rejected };
}

export interface ConflictCandidate { id: string; requirement: string; a: string; b: string }

export function whenOverlap(a: When | undefined, b: When | undefined): boolean {
  for (const k of ["capability", "audience", "data"] as const) {
    const x = a?.[k] as string[] | undefined;
    const y = b?.[k] as string[] | undefined;
    if (x && y && !x.some((v) => y.includes(v))) return false;
  }
  return true;
}

const FAMILY: Record<GateKind, string> = {
  mandatory_approval: "approval", no_approval_required: "approval", route_available: "availability", route_unavailable: "availability",
  restricted_access: "access", security_assessment: "assessment", prerequisite: "prerequisite", wait_time: "wait", effort_time: "effort",
  cost: "cost", paid_tier: "cost", scope_mapping: "scope", managed_property: "managed_property", managed_limits: "managed_limits", managed_custody: "managed_custody",
};

// for comparison only, an upper bound covers everything beneath it
const rangesOverlap = (a: GateFact, b: GateFact) => !!a.range && !!b.range && (a.range.min ?? 0) <= b.range.max && (b.range.min ?? 0) <= a.range.max;

/** Do the two facts oppose each other (incompatible values for the same requirement)? */
function opposes(a: GateFact, b: GateFact): boolean {
  const kinds = new Set([a.kind, b.kind]);
  if (kinds.has("mandatory_approval") && kinds.has("no_approval_required")) return !a.optional && !b.optional;
  if (kinds.has("route_available") && kinds.has("route_unavailable")) return true;
  if (kinds.has("restricted_access") && (kinds.has("route_available") || kinds.has("no_approval_required"))) return true;
  if (a.kind === b.kind && (a.kind === "wait_time" || a.kind === "effort_time")) return a.stage === b.stage && !!a.total && !!b.total && !!a.range && !!b.range && a.range.unit === b.range.unit && !rangesOverlap(a, b);
  if (a.kind === b.kind && a.kind === "cost") return !!a.range && !!b.range && a.range.unit === b.range.unit && !rangesOverlap(a, b);
  if (a.kind === "managed_property" && b.kind === "managed_property") return a.property === b.property && !!a.value && !!b.value && a.value !== b.value;
  return false;
}

const norm = (s: string | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

function timeOverlap(a: Claim, b: Claim): boolean {
  if (a.policy.status === "current" && b.policy.status === "current") return true;
  if (a.policy.status === "upcoming" && b.policy.status === "upcoming") return norm(a.policy.effectiveAt) === norm(b.policy.effectiveAt);
  return false;
}

/** Pairs of validated claims stating the SAME requirement with overlapping scenario and time but incompatible values. */
export function conflictCandidates(claims: Claim[], _evaluationDate: string): ConflictCandidate[] {
  const live = claims.filter((c) => c.gate && (c.policy.status === "current" || c.policy.status === "upcoming"));
  const out: ConflictCandidate[] = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i]!, b = live[j]!;
      const ga = a.gate!, gb = b.gate!;
      if (!opposes(ga, gb)) continue;
      if (!(ga.route === gb.route || ga.route === "any" || gb.route === "any")) continue;
      if (ga.requirement && gb.requirement && ga.requirement !== gb.requirement) continue;
      if (ga.capabilityId && gb.capabilityId && ga.capabilityId !== gb.capabilityId) continue;
      if ((ga.trigger ?? "") !== (gb.trigger ?? "")) continue; // a conditional requirement and an unconditional statement apply differently
      if (!whenOverlap(a.conditions?.when, b.conditions?.when)) continue;
      const ap = norm(a.conditions?.appliesTo), bp = norm(b.conditions?.appliesTo);
      if (ap && bp && ap !== bp) continue;
      if (!timeOverlap(a, b)) continue;
      const fam = FAMILY[ga.kind];
      out.push({ id: `P${out.length + 1}`, requirement: `${fam}:${ga.route === "any" ? gb.route : ga.route}:${ga.requirement ?? gb.requirement ?? "default"}`, a: a.id, b: b.id });
    }
  }
  return out;
}
