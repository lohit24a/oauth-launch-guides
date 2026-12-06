import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildGuide } from "../src/lib/guide/build.ts";
import { GuideSchema, type Guide, type GuideResult } from "../src/lib/guide/types.ts";
import type { Claim, Rejected } from "../src/lib/evidence/ledger.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { cover, mkLedger, testingCoverage } from "./helpers/ledger.ts";

beforeEach(() => resetClaimIds());
const D = "2026-12-06";
function guide(claims: Claim[], scenario = {}, over: Parameters<typeof mkLedger>[1] = {}, date = D): Guide {
  const r: GuideResult = buildGuide(mkLedger(claims, over), scenario, date);
  assert.equal(r.kind, "guide");
  return (r as Extract<GuideResult, { kind: "guide" }>).guide;
}
const verdicts = (g: Guide) => Object.fromEntries(g.routes.map((r) => [r.route, r.verdict]));
const rejectedGate = (kind: Rejected["gate"] extends infer G ? (G extends { kind: infer K } ? K : never) : never, route: "own_test" | "own_production" | "managed" | "any", layer = 5): Rejected => ({ key: `r-${kind}`, text: "x", gate: { route, kind }, critical: true, layer, reasons: ["semantic:structure_no"] });

const productionCoverage = (): Claim[] => ["mandatory_approval", "eligibility_gates", "connection_user_caps", "certifications", "paid_tiers"].map((c) => cover("production", c));

test("R9 Conditional is a positive verdict: it needs the same viability, no-approval evidence and field coverage as Self-service", () => {
  const prereq = gateClaim("prerequisite", "own_production", { requirement: "user_agent" });
  const onlyPrereq = guide([gateClaim("route_available", "own_production"), prereq]).routes.find((r) => r.route === "own_production")!;
  assert.equal(onlyPrereq.verdict, "unknown", "a prerequisite plus a usable route says nothing about approval or restrictions");
  assert.ok(onlyPrereq.reasons.includes("no_evidence_that_no_approval_is_needed"));
  const noCoverage = guide([gateClaim("route_available", "own_production"), gateClaim("no_approval_required", "own_production"), prereq]).routes.find((r) => r.route === "own_production")!;
  assert.equal(noCoverage.verdict, "unknown");
  assert.ok(noCoverage.reasons.some((x) => x.startsWith("coverage_missing:production.")));
  const full = guide([gateClaim("route_available", "own_production"), gateClaim("no_approval_required", "own_production"), prereq, ...productionCoverage()]).routes.find((r) => r.route === "own_production")!;
  assert.equal(full.verdict, "conditional");
  const unresolved = guide([gateClaim("route_available", "own_production"), gateClaim("no_approval_required", "own_production"), prereq, ...productionCoverage()], {}, { rejected: [rejectedGate("mandatory_approval", "own_production")] }).routes.find((r) => r.route === "own_production")!;
  assert.equal(unresolved.verdict, "unknown", "a rejected critical candidate keeps a positive verdict from being confident");
});

test("all six verdict categories are computed from validated gate facts", () => {
  const g = guide([
    ...testingCoverage(), gateClaim("route_available", "own_test"), gateClaim("no_approval_required", "own_test"),
    gateClaim("route_available", "own_production"), gateClaim("no_approval_required", "own_production"), gateClaim("prerequisite", "own_production", { requirement: "privacy_policy" }), ...productionCoverage(),
  ]);
  assert.deepEqual([verdicts(g).own_test, verdicts(g).own_production], ["self_service", "conditional"]);
  assert.equal(verdicts(guide([gateClaim("mandatory_approval", "own_production")])).own_production, "approval_required");
  assert.equal(verdicts(guide([gateClaim("security_assessment", "own_production")])).own_production, "approval_required");
  assert.equal(verdicts(guide([gateClaim("restricted_access", "own_production")])).own_production, "restricted_access");
  assert.equal(verdicts(guide([gateClaim("route_unavailable", "own_production")])).own_production, "not_supported");
  assert.equal(verdicts(guide([])).own_production, "unknown");
  assert.deepEqual(guide([]).routes.map((r) => r.verdictName), ["Unknown", "Unknown", "Unknown"]);
});

test("R2 evidenced unavailability/restriction needs no viability evidence; viability is required only for positive verdicts", () => {
  assert.equal(verdicts(guide([gateClaim("route_unavailable", "own_test")])).own_test, "not_supported");
  const noViab = guide([gateClaim("prerequisite", "own_production", { requirement: "privacy_policy" })]).routes.find((r) => r.route === "own_production")!;
  assert.equal(noViab.verdict, "unknown", "R7: a prerequisite alone does not establish that the route is viable");
  assert.ok(noViab.reasons.includes("prerequisite_without_viability_evidence"));
  const noApprovalOnly = guide([...testingCoverage(), gateClaim("no_approval_required", "own_test")]).routes.find((r) => r.route === "own_test")!;
  assert.equal(noApprovalOnly.verdict, "unknown");
  assert.ok(noApprovalOnly.reasons.includes("no_route_viability_evidence"));
});

test("R2 Self-service needs adequate coverage, not just the absence of an identified approval", () => {
  const base = [gateClaim("route_available", "own_test"), gateClaim("no_approval_required", "own_test")];
  const noCoverage = guide(base).routes.find((r) => r.route === "own_test")!;
  assert.equal(noCoverage.verdict, "unknown");
  assert.ok(noCoverage.reasons.some((x) => x.startsWith("coverage_missing:testing.")));
  const withUnresolved = guide([...base, ...testingCoverage()], {}, { rejected: [rejectedGate("mandatory_approval", "own_test")] }).routes.find((r) => r.route === "own_test")!;
  assert.equal(withUnresolved.verdict, "unknown", "a rejected critical candidate propagates uncertainty to the route");
  const unvalidated = { ...gateClaim("restricted_access", "own_test"), validation: { layers: { schema: "pass", source: "pass", quote_numeric: "pass", observation: "n/a", semantic: "not_run" }, outcome: "unvalidated", reasons: ["semantic_failed"] } } as Claim;
  assert.equal(guide([...base, ...testingCoverage(), unvalidated]).routes.find((r) => r.route === "own_test")!.verdict, "unknown");
});

test("R2 a blocker verdict stands with lower-severity unresolved facts, but not with a higher-severity unresolved candidate", () => {
  const approval = gateClaim("mandatory_approval", "own_production");
  const lower = guide([approval], {}, { rejected: [rejectedGate("prerequisite", "own_production")] });
  assert.equal(verdicts(lower).own_production, "approval_required");
  assert.ok(lower.routes.find((r) => r.route === "own_production")!.unresolved.length > 0, "the gap stays visible");
  const higher = guide([approval], {}, { rejected: [rejectedGate("restricted_access", "own_production")] });
  assert.equal(verdicts(higher).own_production, "unknown");
  assert.ok(higher.routes.find((r) => r.route === "own_production")!.reasons.some((x) => x.startsWith("higher_severity_unresolved")));
});

test("routes are independent: a blocker on one route never invalidates another", () => {
  const g = guide([...testingCoverage(), gateClaim("route_available", "own_test"), gateClaim("no_approval_required", "own_test"), gateClaim("restricted_access", "own_production")]);
  assert.deepEqual([verdicts(g).own_test, verdicts(g).own_production, verdicts(g).managed], ["self_service", "restricted_access", "unknown"]);
  assert.ok(g.alternatives.some((a) => a.route === "own_test" && a.verdict === "self_service"));
});

test("only current, validated, applicable facts decide; legacy/superseded/unvalidated claims do not", () => {
  const legacy = gateClaim("mandatory_approval", "own_production", {}, { policy: { status: "legacy" }, conditions: { appliesTo: "apps created before 2025" } });
  assert.equal(verdicts(guide([legacy])).own_production, "unknown");
  const sup = gateClaim("restricted_access", "own_production", {}, { policy: { status: "superseded", supersededBy: "C-00000099" } });
  assert.equal(verdicts(guide([sup])).own_production, "unknown");
});

test("conflicted facts leave the affected route Unknown with the conflict named", () => {
  const a = gateClaim("mandatory_approval", "own_production", {}, { policy: { status: "conflicted", conflictsWith: ["x"] } });
  const g = guide([a], {}, { conflicts: [{ requirement: "approval:own_production:default", claimIds: [a.id, "C-0000ffff"], status: "conflicted" }] });
  assert.equal(verdicts(g).own_production, "unknown");
  assert.ok(g.routes.find((r) => r.route === "own_production")!.reasons.some((x) => x.startsWith("higher_severity_unresolved") || x.includes("conflict")));
});

test("scenario answers change applicable outcomes without any model call, and unanswered choices propagate uncertainty", () => {
  const pub = gateClaim("mandatory_approval", "own_production", {}, { conditions: { when: { audience: ["public"] } } });
  const dev = gateClaim("route_available", "own_production", {}, { conditions: { when: { audience: ["developer"] } } });
  const noAppr = gateClaim("no_approval_required", "own_production", {}, { conditions: { when: { audience: ["developer"] } } });
  const cov = [cover("production", "mandatory_approval"), cover("production", "eligibility_gates"), cover("production", "connection_user_caps"), cover("production", "certifications"), cover("production", "paid_tiers")];
  const all = [pub, dev, noAppr, ...cov];
  assert.equal(verdicts(guide(all)).own_production, "unknown", "audience unanswered => uncertain");
  assert.equal(verdicts(guide(all, { audience: "public" })).own_production, "approval_required");
  assert.equal(verdicts(guide(all, { audience: "developer" })).own_production, "self_service");
  const g = guide(all);
  assert.ok(g.assumptions.some((a) => a.id === "audience_unanswered"));
});

test("R4 managed suitability: six properties verbatim; disabled Composio is not_checked, never presumed usable, Conditional or unavailable", () => {
  const g = guide([]);
  assert.deepEqual(g.managed.properties.map((p) => p.name), ["Application available", "Action available", "Scope identified", "Managed authentication available", "Managed scope approved", "Custom OAuth required"]);
  assert.ok(g.managed.properties.every((p) => p.state === "not_checked"));
  assert.equal(g.managed.verdict, "unknown");
  assert.ok(g.managed.checks.every((c) => c.state === "not_checked"));
  assert.deepEqual(g.managed.checks.map((c) => c.id), ["coverage", "limits", "custody"]);
});

test("R4 managed: not in the catalog is property 1 = no (not available) but NEVER sets Custom OAuth required; own-app routes are untouched", () => {
  const own = [...testingCoverage(), gateClaim("route_available", "own_test"), gateClaim("no_approval_required", "own_test")];
  const g = guide(own, {}, { composio: { status: "ok", found: false, reason: "not_in_catalog_is_not_evidence_of_no_oauth" } });
  assert.equal(g.managed.properties[0]!.state, "no");
  assert.equal(g.managed.verdict, "not_supported");
  assert.equal(g.managed.properties[5]!.state, "unknown", "custom OAuth required is never inferred");
  assert.equal(g.managed.checks.find((c) => c.id === "coverage")!.state, "not_available");
  assert.equal(verdicts(g).own_test, "self_service", "own-app viability is independent of managed availability");
});

test("R4 managed: an affirmative capability-specific claim sets Custom OAuth required; available scopes never set managed scope approved", () => {
  const custom = gateClaim("managed_property", "managed", { property: 6, value: "yes" }, { text: "Restricted scopes need your own OAuth app." });
  const g = guide([custom], {}, { composio: { status: "ok", found: true, reason: "metadata_read_not_stored", toolsCount: 10, triggersCount: 2, authSchemes: ["OAUTH2"] } });
  assert.equal(g.managed.properties[5]!.state, "yes");
  assert.deepEqual(g.managed.properties[5]!.claimIds, [custom.id]);
  assert.equal(g.managed.properties[0]!.state, "yes");
  assert.equal(g.managed.properties[3]!.state, "yes");
  assert.equal(g.managed.properties[4]!.state, "unknown", "listing a managed app or scopes is not approval");
  assert.equal(g.managed.verdict, "unknown");
});

test("timelines: ranges come only from validated stage-total claims; waits are never inferred from an approval", () => {
  const approval = gateClaim("mandatory_approval", "own_production");
  const noWait = guide([gateClaim("route_available", "own_production"), approval]).timelines.production_ready;
  assert.equal(noWait.providerWait.status, "unknown", "No evidenced approval wait => Unknown duration");
  assert.equal(noWait.handsOn.status, "unknown");
  const wait = gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { min: 5, max: 10, unit: "business_days" } }, { field: "time" });
  const withWait = guide([approval, wait]).timelines.production_ready;
  assert.deepEqual(withWait.providerWait, { status: "range", min: 5, max: 10, unit: "business_days", claimIds: [wait.id] });
  assert.equal(guide([approval, wait]).timelines.test_ready.providerWait.status, "unknown", "stages are independent");
  const step = gateClaim("wait_time", "own_production", { stage: "production_ready", total: false, range: { min: 1, max: 2, unit: "days" } }, { field: "time" });
  assert.equal(guide([approval, step]).timelines.production_ready.providerWait.status, "unknown", "step-level numbers are never summed or promoted");
  const other = gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { min: 20, max: 30, unit: "days" } }, { field: "time" });
  const differing = guide([approval, wait, other]).timelines.production_ready.providerWait;
  assert.equal(differing.status, "unknown");
});

test("R7 Not supported routes get not_applicable timelines even with stray duration claims; self-service has no approval wait", () => {
  const unavailable = gateClaim("route_unavailable", "own_production");
  const stray = gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { min: 5, max: 10, unit: "days" } }, { field: "time" });
  const t = guide([unavailable, stray]).timelines.production_ready;
  assert.equal(t.verdict, "not_supported");
  assert.equal(t.providerWait.status, "not_applicable");
  assert.equal(t.handsOn.status, "not_applicable");
  const ss = guide([...testingCoverage(), gateClaim("route_available", "own_test"), gateClaim("no_approval_required", "own_test")]).timelines.test_ready;
  assert.equal(ss.providerWait.status, "not_applicable");
});

test("measured human time, probe elapsed time and provider waiting time stay distinct", () => {
  const g = guide([], {}, { observationRefs: [
    { id: "O-1", recordedBy: "code", kind: "rfc8414", target: "acme.test/.well-known/x", status: 404, outcome: "observed: HTTP 404", atIst: "2026-12-06 15:31 IST", elapsedMs: 120 },
    { id: "H-x-001", recordedBy: "human", kind: "human", outcome: "o", atIst: "2026-12-06", activeMinutes: "unknown", providerWaitMinutes: "unknown", statements: [] },
  ] });
  assert.deepEqual(g.timelines.test_ready.measured, { humanActiveMinutes: null, humanProviderWaitMinutes: null, probeElapsedMs: [120] });
});

test("R-upcoming: an announced future rule is separate from current requirements and never changes today's verdict", () => {
  const future = gateClaim("security_assessment", "own_production", {}, { policy: { status: "upcoming", effectiveAt: "March 3, 2027" }, text: "New apps must complete a security assessment from March 3, 2027." });
  const g = guide([gateClaim("route_available", "own_production"), future]);
  assert.equal(verdicts(g).own_production, "unknown", "the future rule is not applied");
  assert.deepEqual(g.upcomingPolicy?.map((u) => [u.claimId, u.effectiveAt]), [[future.id, "March 3, 2027"]]);
  const none = guide([gateClaim("route_available", "own_production")]);
  assert.equal(none.upcomingPolicy, undefined, "omitted when nothing is established; never 'no changes exist'");
  const later = guide([gateClaim("route_available", "own_production"), future], {}, {}, "2027-03-03");
  assert.equal(verdicts(later).own_production, "approval_required", "on its effective date the same ledger yields the new verdict");
  assert.equal(later.upcomingPolicy, undefined);
});

test("identical validated inputs, scenario and evaluation date produce identical output", () => {
  const claims = [...testingCoverage(), gateClaim("route_available", "own_test"), gateClaim("no_approval_required", "own_test"), gateClaim("mandatory_approval", "own_production")];
  const a = JSON.stringify(buildGuide(mkLedger(claims), { audience: "public" }, D));
  resetClaimIds();
  const claims2 = [...testingCoverage(), gateClaim("route_available", "own_test"), gateClaim("no_approval_required", "own_test"), gateClaim("mandatory_approval", "own_production")];
  const b = JSON.stringify(buildGuide(mkLedger(claims2), { audience: "public" }, D));
  assert.equal(a, b);
});

test("the guide contract: every verdict-first section is present and every claim reference resolves in the ledger", () => {
  const reg = mkClaim({ field: "registration", topic: "registration_path", critical: false, text: "Create an application in the developer console to receive a client id.", component: "registration_path", componentStatus: "satisfied" });
  const claims = [...testingCoverage(), reg, gateClaim("route_available", "own_test"), gateClaim("no_approval_required", "own_test"), gateClaim("mandatory_approval", "own_production"), gateClaim("prerequisite", "own_production", { requirement: "privacy_policy" })];
  const g = guide(claims);
  assert.equal(GuideSchema.safeParse(g).success, true);
  for (const k of ["identity", "reviewStatus", "scenario", "assumptions", "verdict", "routes", "timelines", "managed", "observations", "steps", "questions", "alternatives", "evidence"]) assert.ok(k in g, k);
  assert.equal(g.reviewStatus, "ai_generated");
  assert.match(g.verdict.sentence, /Acme/);
  assert.ok(g.verdict.nextAction.text.length > 0 && g.verdict.nextAction.claimIds.length > 0);
  const known = new Set(g.evidence.claims.map((c) => c.id));
  const refs: string[] = [];
  const walk = (v: unknown, key = ""): void => {
    if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (k === "claimIds") refs.push(...(x as string[])); else if (k === "claimId") refs.push(x as string); else if (k !== "evidence") walk(x, k); }
  };
  walk({ ...g, evidence: undefined });
  assert.ok(refs.length > 0);
  for (const r of refs) assert.ok(known.has(r), `unresolved claim reference ${r}`);
  assert.ok(g.steps.length > 0 && g.steps.every((s) => s.claimIds.length > 0), "steps are claim-backed only");
  assert.ok(g.steps.some((s) => s.owner === "human"));
});

test("a made-up, ambiguous or unresolved application yields no guide", () => {
  for (const status of ["unresolved", "ambiguous", "rejected"] as const) {
    const r = buildGuide(mkLedger([], { identity: { status, candidates: ["Acme A", "Acme B"] } }), {}, D);
    assert.equal(r.kind, "no_guide", status);
    if (r.kind === "no_guide") { assert.equal(r.noGuide.identityStatus, status); assert.match(r.noGuide.message, /no guide/i); }
  }
});

test("a well-supported fact is not downgraded because an unrelated field is unresolved", () => {
  const g = guide([gateClaim("route_unavailable", "own_production")]);
  assert.equal(verdicts(g).own_production, "not_supported", "unresolved time/cost/managed fields do not erase an evidenced verdict");
  assert.ok(g.evidence.claims.every((c) => c.validation.outcome === "validated"));
});
