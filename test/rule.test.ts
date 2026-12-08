// Phase 3A evidence-sufficiency rule (user decision): a positive verdict needs an OAuth credential path and an
// affirmative official access statement (public use for production), no established or unresolved gate. Blanket
// "no approval" statements are not required; silence, registration alone and personal tokens never qualify.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildGuide } from "../src/lib/guide/build.ts";
import { validateCandidates, contextFromPacket } from "../src/lib/evidence/validate.ts";
import { buildNormalizationInput, normalizePacket } from "../src/lib/evidence/normalize.ts";
import { describeGate } from "../src/lib/evidence/semantic.ts";
import type { Claim, GateFact, Rejected } from "../src/lib/evidence/ledger.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { SRC, T, makePacket } from "./helpers/packet.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";
import { asCited, mc, gate } from "./helpers/model.ts";

beforeEach(() => resetClaimIds());

const quoted = (quote: string) => [{ kind: "source" as const, sourceId: SRC.official, quote, retrievedAt: "2026-12-07T10:00:00.000Z" }];
const credential = (mechanism: GateFact["mechanism"] = "oauth_app") => gateClaim("route_available", "any", { ...(mechanism ? { mechanism } : {}) }, { field: "registration", component: "registration_path", text: "Developers create an app in the console.", evidence: quoted("create your app in the developer console") });
const testAccess = (quote = "you can test with your own account right away") => mkClaim({ field: "testing", topic: "test_access", component: "test_access", componentStatus: "satisfied", text: "Developers can test with their own account.", evidence: quoted(quote) });
const openToAll = () => mkClaim({ field: "production", topic: "descriptive", component: "eligibility_gates", componentStatus: "not_applicable", text: "Anyone may use the API in their own applications.", evidence: quoted("anyone may use the API in their own applications") });
const exemption = (route: GateFact["route"], requirement?: string) => gateClaim("no_approval_required", route, requirement ? { requirement } : {}, { text: requirement ? "Certification is not required to share your integration." : "No review or approval is needed.", evidence: quoted(requirement ? "certification is not required to share your integration" : "no review or approval of any kind is needed") });
const prerequisite = () => gateClaim("prerequisite", "any", { requirement: "redirect_url" }, { text: "Configure a redirect URL.", evidence: quoted("configure at least one redirect URL first") });

const build = (claims: Claim[], rejected: Rejected[] = []) => {
  const r = buildGuide(mkLedger(claims, { rejected }), {}, "2026-12-07");
  if (r.kind !== "guide") throw new Error("no guide");
  return r.guide;
};
const verdicts = (claims: Claim[], rejected: Rejected[] = []) => build(claims, rejected).routes.slice(0, 2).map((r) => r.verdict);

test("testing: a credential path plus a statement about test access is enough; a documented prerequisite makes it Conditional", () => {
  assert.deepEqual(verdicts([credential(), testAccess()]), ["self_service", "unknown"]);
  assert.deepEqual(verdicts([credential(), testAccess(), prerequisite()]), ["conditional", "unknown"]);
});

test("registration alone never establishes access; one passage may support both once the access claim is validated (2026-12-08)", () => {
  assert.deepEqual(verdicts([credential()]), ["unknown", "unknown"]);
  // live: the role-aware support check judged this claim as an access statement, so the same sentence may carry both
  assert.deepEqual(verdicts([credential(), testAccess("create your app in the developer console")]), ["self_service", "unknown"]);
  // reviewed guides keep the approved rule: a different passage from the registration sentence
  const curated = buildGuide(mkLedger([credential(), testAccess("create your app in the developer console")]), {}, "2026-12-07", { mode: "curated" });
  if (curated.kind !== "guide") throw new Error("no guide");
  assert.equal(curated.guide.routes[0]!.verdict, "unknown");
});

test("a personal token or API key is not an OAuth app route", () => {
  for (const m of ["personal_token", "api_key"] as const) {
    const g = build([credential(m), testAccess(), openToAll()]);
    assert.deepEqual(g.routes.slice(0, 2).map((r) => r.verdict), ["unknown", "unknown"], m);
    assert.ok(g.routes[0]!.reasons.includes("no_route_viability_evidence"));
    assert.ok(!/Register your app/.test(g.verdict.nextAction.text), "the token route is not presented as registration");
    assert.match(g.verdict.nextAction.text, /not an OAuth app that other people can authorize/);
  }
});

test("an unresolved material blocker keeps the verdict Unknown whatever else is documented", () => {
  const rejected: Rejected = { key: "r", text: "", critical: true, layer: 5, reasons: ["x"], gate: { route: "any", kind: "mandatory_approval" } };
  assert.deepEqual(verdicts([credential(), testAccess(), openToAll()], [rejected]), ["unknown", "unknown"]);
});

test("production: a statement about public use is enough without a blanket no-approval sentence; test access is not", () => {
  assert.deepEqual(verdicts([credential(), openToAll()]), ["self_service", "self_service"]);
  assert.deepEqual(verdicts([credential(), testAccess()]), ["self_service", "unknown"]);
  assert.deepEqual(verdicts([credential(), exemption("own_test", "certification")]), ["self_service", "unknown"], "a testing-only exemption never covers production");
});

test("a specific exemption is shown as itself and never generalised", () => {
  const g = build([credential(), exemption("any", "certification")]);
  assert.deepEqual(g.routes.slice(0, 2).map((r) => r.verdict), ["self_service", "self_service"]);
  assert.match(g.verdict.sentence, /certification is not required/i);
  assert.doesNotMatch(g.verdict.sentence, /without provider approval|no provider approval|needs no .*approval/i);
  assert.equal(g.routes[1]!.exemptions?.length, 1);
});

test("no verdict or no-approval statement establishes zero waiting", () => {
  const g = build([credential(), exemption("any")]);
  assert.equal(g.routes[1]!.verdict, "self_service");
  for (const t of [g.timelines.test_ready, g.timelines.production_ready]) assert.equal(t.providerWait.status, "unknown");
});

test("access statements are decision claims: without the support check they cannot be used", () => {
  const ctx = contextFromPacket(makePacket(), [], "2026-12-07");
  const v = validateCandidates([{ key: "a", field: "testing", topic: "test_access", text: "Testing is open.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.pkce }], component: "test_access", componentStatus: "satisfied", origin: "normalization" }], ctx);
  assert.equal(v.claims[0]!.critical, true);
  assert.equal(v.claims[0]!.validation.outcome, "unvalidated");
});

test("normalization carries the credential mechanism and no longer treats a personal token as a route", async () => {
  const packet = makePacket();
  const llm = new FakeLlm((c) => reply({ text: JSON.stringify({ claims: asCited(c.user, [mc({ field: "authentication", topic: "gate", gate: gate({ kind: "route_available", route: "any", mechanism: "personal_token" }) })]) }) }));
  const r = await normalizePacket(packet, contextFromPacket(packet, [], "2026-12-07"), llm, { timeoutMs: 1000 });
  if (r.status === "skipped") return assert.fail("normalization was skipped");
  assert.equal((r.candidates[0] as { gate?: GateFact }).gate?.mechanism, "personal_token");
  const system = buildNormalizationInput(packet, contextFromPacket(packet, [], "2026-12-07")).system;
  assert.doesNotMatch(system, /or a personal token\)/);
  assert.match(system, /personal token or API key is NOT an OAuth app route/i);
  assert.match(describeGate({ kind: "route_available", route: "any", mechanism: "public_client" }), /mechanism=public_client/);
});

// ---- actionable guide: next actions come from ledger facts, never "check the documentation" ----
const probe = (id: string, kind: "console" | "authorize-dummy", target: string) => ({ id, recordedBy: "code" as const, kind, target, status: 200, outcome: "observed", atIst: "2026-12-07 10:00 IST" });
const withProbes = (claims: Claim[]) => {
  const r = buildGuide(mkLedger(claims, { observationRefs: [probe("O-1", "console", "https://app.acme.test/settings/apps"), probe("O-2", "authorize-dummy", "https://app.acme.test/oauth/authorize?client_id=dummy")] }), {}, "2026-12-07");
  if (r.kind !== "guide") throw new Error("no guide");
  return r.guide;
};

test("next action: register, prerequisite, authorization endpoint, then what to confirm and with whom", () => {
  const next = withProbes([credential(), prerequisite()]).routes[1]!.nextAction.text;
  assert.match(next, /Register your app: Developers create an app in the console\./);
  assert.match(next, /https:\/\/app\.acme\.test\/settings\/apps/);
  assert.match(next, /Configure a redirect URL\./);
  assert.match(next, /https:\/\/app\.acme\.test\/oauth\/authorize(?![?])/);
  assert.match(next, /dummy client id/);
  assert.match(next, /No page read says whether you may offer your app to other people\. Check \S+ or ask Acme Inc\./);
  assert.doesNotMatch(next, /check the provider's official documentation|will succeed|should work|\bdays?\b|\bweeks?\b/i);
});

test("next action: a public client needs no registration; with nothing established it says so and who to ask", () => {
  assert.match(withProbes([credential("public_client"), testAccess()]).routes[0]!.nextAction.text, /^No app registration is needed: /);
  const nothing = build([]).verdict.nextAction.text;
  assert.match(nothing, /No way to create OAuth credentials was found in the pages read/);
  assert.match(nothing, /ask Acme Inc/i);
});

// Review before the live runs.
test("the support check is told an obligation only for requirements and durations, never for access or scope facts", () => {
  for (const kind of ["no_approval_required", "route_available", "scope_mapping"] as const) assert.doesNotMatch(describeGate({ kind, route: "any" }), /obligation=/, kind);
  for (const kind of ["mandatory_approval", "prerequisite", "restricted_access", "wait_time"] as const) assert.match(describeGate({ kind, route: "any" }), /obligation=unconditional/, kind);
  assert.match(describeGate({ kind: "route_available", route: "any", trigger: "you are a partner" }), /obligation=only_if/);
});

test("a failed duplicate of a fact that validated evidence already establishes does not block", () => {
  const failed = (kind: "route_available" | "no_approval_required"): Rejected => ({ key: `r-${kind}`, text: "", critical: true, layer: 5, reasons: ["x"], gate: { route: "any", kind, ...(kind === "route_available" ? { mechanism: "oauth_app" as const } : { requirement: "certification" }) } });
  assert.deepEqual(verdicts([credential(), exemption("any", "certification")], [failed("route_available"), failed("no_approval_required")]), ["self_service", "self_service"]);
  assert.deepEqual(verdicts([credential(), testAccess(), openToAll()], [failed("no_approval_required")]), ["unknown", "unknown"], "an unanswered approval claim still counts");
});

test("an exemption cannot be optional: the flag never hides it", () => {
  const flagged = gateClaim("no_approval_required", "any", { requirement: "certification", optional: true }, { text: "Certification is not required.", evidence: quoted("certification is not required to develop and share") });
  assert.deepEqual(verdicts([credential(), flagged]), ["self_service", "self_service"]);
});

// User requirement: a rejected claim is ignored only when validated evidence establishes the SAME fact under the SAME
// applicable conditions.
test("a rejected claim is a duplicate only when route, requirement, mechanism, trigger and conditions all match", () => {
  const same = (over: Partial<NonNullable<Rejected["gate"]>> = {}, conditions?: Rejected["conditions"]): Rejected => ({ key: "r", text: "", critical: true, layer: 5, reasons: ["x"], gate: { route: "any", kind: "no_approval_required", requirement: "certification", ...over }, ...(conditions ? { conditions } : {}) });
  const base = [credential(), exemption("any", "certification")];
  const testing = (r: Rejected) => build(base, [r]).routes[0]!.verdict;
  assert.equal(testing(same()), "self_service", "the same fact");
  assert.equal(testing(same({ requirement: undefined })), "unknown", "a general 'no approval of any kind' is a different, unestablished fact");
  assert.equal(testing(same({ requirement: "app_review" })), "unknown", "another process");
  assert.equal(testing(same({ trigger: "you request restricted scopes" })), "unknown", "another trigger");
  assert.equal(testing(same({}, { when: { audience: ["public"] } })), "unknown", "other conditions");
  assert.equal(testing(same({}, { appliesTo: "partner applications" })), "unknown", "another applicability");
  const route = (mechanism: GateFact["mechanism"]): Rejected => ({ key: "c", text: "", critical: true, layer: 5, reasons: ["x"], gate: { route: "any", kind: "route_available", ...(mechanism ? { mechanism } : {}) } });
  assert.equal(testing(route("oauth_app")), "self_service");
  assert.equal(testing(route("public_client")), "unknown", "another way of obtaining credentials");
});

test("rejected claims keep the facts needed to tell a duplicate from a different claim", () => {
  const ctx = contextFromPacket(makePacket(), [], "2026-12-07");
  const v = validateCandidates([{ key: "e", field: "production", topic: "gate", text: "No review.", evidence: [{ kind: "source", sourceId: SRC.official, quote: "this sentence is not in the source" }], gate: { kind: "no_approval_required", route: "any", requirement: "certification", trigger: "you sell the app" }, conditions: { appliesTo: "new apps" }, origin: "normalization" }], ctx);
  assert.equal(v.rejected[0]!.gate?.requirement, "certification");
  assert.equal(v.rejected[0]!.gate?.trigger, "you sell the app");
  assert.equal(v.rejected[0]!.conditions?.appliesTo, "new apps");
});
