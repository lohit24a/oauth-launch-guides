// Live-guide decision rules after the 2026-12-08 remediation: an unverified item blocks a positive verdict unless
// established information makes it inapplicable or a validated claim establishes the EQUIVALENT fact; established
// approvals and restrictions stay visible; an Unknown says what is established, what is open and where to check.
// Reviewed guides keep their approved behaviour (curated hash test).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildGuide } from "../src/lib/guide/build.ts";
import type { Claim, Ledger, Rejected } from "../src/lib/evidence/ledger.ts";
import type { Guide } from "../src/lib/guide/types.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { SRC } from "./helpers/packet.ts";

beforeEach(() => resetClaimIds());
const D = "2026-12-08";
const at = (quote: string) => [{ kind: "source" as const, sourceId: SRC.official, quote, retrievedAt: "2026-12-08T10:00:00.000Z" }];
const OPEN = "Anyone may build and share applications that use the API.";
const credential = () => gateClaim("route_available", "any", { mechanism: "oauth_app" }, { field: "registration", component: "registration_path", text: "Create an app in the console.", evidence: at("Create an app in the console to receive a client id.") });
const openUse = (quote = OPEN) => mkClaim({ field: "production", topic: "descriptive", text: "Anyone may build and share apps.", component: "eligibility_gates", componentStatus: "not_applicable", evidence: at(quote) });
const testAccess = () => mkClaim({ field: "testing", topic: "test_access", text: "You can test with your own account before review.", component: "test_access", evidence: at("You can test with your own account before any review.") });
const prereq = (requirement: string, extra: Record<string, unknown> = {}) => gateClaim("prerequisite", "any", { requirement, ...extra }, { text: `The ${requirement} must be configured.`, evidence: at(`You must configure the ${requirement} first.`) });
const rejected = (over: Partial<Rejected>): Rejected => ({ key: `r${Math.random()}`, text: "An unverified statement.", critical: true, layer: 5, reasons: ["semantic:structure_partial"], ...over });
const live = (claims: Claim[], rej: Rejected[] = [], extra: Partial<Ledger> = {}): Guide => {
  const r = buildGuide({ ...mkLedger(claims, { rejected: rej }), ...extra }, {}, D);
  if (r.kind !== "guide") throw new Error("no guide");
  return r.guide;
};
const v = (g: Guide) => g.routes.slice(0, 2).map((r) => r.verdict);
const base = () => [credential(), openUse(), testAccess()];

test("a test blocker is not a statement that testing is open", () => {
  const blocker = mkClaim({ field: "testing", topic: "descriptive", text: "Real employee data should not be used while testing.", component: "test_blockers", evidence: at("Avoid using real employee data while testing.") });
  // (an open-use statement counts for testing too, under the approved rule, so it is left out here)
  assert.equal(v(live([credential(), blocker]))[0], "unknown");
  assert.equal(v(live([credential(), blocker, testAccess()]))[0], "self_service");
});

test("one passage may support both registration and access once that access claim is validated", () => {
  const shared = "Create an app in the console; anyone may then share it with their users.";
  const reg = gateClaim("route_available", "any", { mechanism: "oauth_app" }, { field: "registration", component: "registration_path", text: "Create an app in the console.", evidence: at(shared) });
  assert.equal(v(live([reg, openUse(shared), testAccess()]))[1], "self_service");
});

test("an unverified requirement blocks unless a validated claim establishes the equivalent fact", () => {
  const conditional = [...base(), prereq("redirect_url")];
  assert.deepEqual(v(live(conditional)), ["conditional", "conditional"]);
  const other = rejected({ gate: { kind: "prerequisite", route: "any", requirement: "paid_plan" } });
  assert.deepEqual(v(live(conditional, [other])), ["unknown", "unknown"], "a different unverified prerequisite could decide eligibility");
  const same = rejected({ gate: { kind: "prerequisite", route: "any", requirement: "redirect_url" } });
  assert.deepEqual(v(live(conditional, [same])), ["conditional", "conditional"], "an unverified duplicate of an established requirement adds nothing");
  const narrower = rejected({ gate: { kind: "prerequisite", route: "any", requirement: "redirect_url", trigger: "you request offline access" } });
  assert.deepEqual(v(live(conditional, [narrower])), ["unknown", "unknown"], "a different condition is not the same fact");
});

test("an unverified exemption or access statement blocks unless an equivalent validated fact covers it", () => {
  assert.deepEqual(v(live(base())), ["self_service", "self_service"]);
  const exemption = rejected({ gate: { kind: "no_approval_required", route: "any", requirement: "certification" } });
  assert.deepEqual(v(live(base(), [exemption])), ["unknown", "unknown"], "it may hide a conditional review");
  const validatedExemption = gateClaim("no_approval_required", "any", { requirement: "certification" }, { text: "Certification is not required.", evidence: at("Certification is not required to share your app.") });
  assert.deepEqual(v(live([...base(), validatedExemption], [exemption])), ["self_service", "self_service"]);

  const access = rejected({ field: "production", topic: "descriptive", component: "eligibility_gates", componentStatus: "not_applicable", quotes: ["Anyone may build and share applications"] });
  assert.deepEqual(v(live(base(), [access])), ["self_service", "self_service"], "the validated statement was judged on the same text with the same credit");
  const elsewhere = rejected({ field: "production", topic: "descriptive", component: "eligibility_gates", componentStatus: "not_applicable", quotes: ["Commercial use is allowed if you do not compete with us."] });
  assert.deepEqual(v(live(base(), [elsewhere])), ["self_service", "unknown"], "a passage the validated claim did not cover may hold a restriction");
  const conditioned = rejected({ field: "production", topic: "descriptive", component: "eligibility_gates", componentStatus: "not_applicable", quotes: ["Anyone may build and share applications"], conditions: { appliesTo: "non-commercial apps" } });
  assert.deepEqual(v(live(base(), [conditioned])), ["self_service", "unknown"], "different applicability is not the same fact");
});

test("missing applicability is never proof of inapplicability; only an unverified scope for another capability is set aside", () => {
  const noConditions = rejected({ gate: { kind: "restricted_access", route: "own_production" } });
  assert.deepEqual(v(live(base(), [noConditions])), ["self_service", "unknown"]);
  const scopeElsewhere = rejected({ gate: { kind: "scope_mapping", route: "any", capabilityId: "write" } });
  assert.deepEqual(v(live(base(), [scopeElsewhere])), ["self_service", "self_service"]);
});

test("an unverified duration affects only timing when its process is independently established", () => {
  const conditional = [...base(), prereq("privacy_policy")];
  const effort = rejected({ gate: { kind: "effort_time", route: "any", requirement: "privacy_policy" } });
  const g = live(conditional, [effort]);
  assert.deepEqual(v(g), ["conditional", "conditional"]);
  assert.equal(g.timelines.production_ready.handsOn.status, "unknown");
  const wait = rejected({ gate: { kind: "wait_time", route: "own_production", requirement: "app_review" } });
  assert.deepEqual(v(live(conditional, [wait])), ["conditional", "unknown"], "a wait for a review nobody established may mean one exists");
});

test("established approvals and restrictions stay visible even when a higher item is unverified", () => {
  const approval = gateClaim("mandatory_approval", "own_production", { approver: "provider" }, { text: "Production apps need the provider's review.", evidence: at("Production apps require a review by the provider.") });
  const g1 = live([...base(), approval], [rejected({ gate: { kind: "prerequisite", route: "own_production", requirement: "video" } }), rejected({ gate: { kind: "wait_time", route: "own_production", requirement: "app_review" } })]);
  assert.equal(v(g1)[1], "approval_required", "lower or timing items never erase an established approval");
  const g2 = live([...base(), approval], [rejected({ gate: { kind: "restricted_access", route: "own_production" }, text: "Only partners may launch." })]);
  assert.equal(v(g2)[1], "unknown");
  assert.match(g2.verdict.sentence, /requires approval/);
  assert.match(g2.verdict.biggestBlocker?.text ?? "", /provider's review/);
  assert.match(g2.routes[1]!.nextAction.text, /Established: Production apps need the provider's review\./);
  const restriction = gateClaim("restricted_access", "own_production", {}, { text: "Only organisations may apply for production access.", evidence: at("Only organisations may apply for production access.") });
  const g3 = live([...base(), restriction], [rejected({ gate: { kind: "route_unavailable", route: "own_production" } })]);
  assert.equal(v(g3)[1], "unknown");
  assert.match(g3.verdict.sentence, /Only organisations may apply for production access/);
});

test("an Unknown next action names what is established, the open item and the page to check", () => {
  const refs = [{ id: SRC.official, url: "https://acme.test/docs/oauth", class: "official" as const, retrievedAt: "2026-12-08T10:00:00.000Z", sha256: "x" }, { id: SRC.other, url: "https://acme.test/terms", class: "official" as const, retrievedAt: "2026-12-08T10:00:00.000Z", sha256: "y" }];
  const open = live([credential(), testAccess()], [], { sourceRefs: refs });
  assert.match(open.routes[1]!.nextAction.text, /Register your app/);
  assert.match(open.routes[1]!.nextAction.text, /No page read says whether you may offer your app to other people\. Check https:\/\/acme\.test\/terms or ask Acme Inc\./);
  const unverified = live(base(), [rejected({ gate: { kind: "prerequisite", route: "own_production", requirement: "video" }, text: "A demo video is required before launch.", sourceIds: [SRC.official] })], { sourceRefs: refs });
  assert.match(unverified.routes[1]!.nextAction.text, /Not verified: "A demo video is required before launch\." Check https:\/\/acme\.test\/docs\/oauth or ask Acme Inc\./);
  const keys = live([gateClaim("route_available", "any", { mechanism: "api_key" }, { field: "authentication", text: "Requests use an API key from account settings.", evidence: at("Use an API key from your account settings.") })], [], { sourceRefs: refs });
  assert.match(keys.routes[1]!.nextAction.text, /API keys, which reach your own account, not an OAuth app/);
  assert.doesNotMatch(keys.routes[1]!.nextAction.text, /Register your app/);
});

test("a validated restriction whose condition is unanswered is shown as established and depending on the person's case, never as not verified (Spotify replay)", () => {
  const orgsOnly = gateClaim("restricted_access", "own_production", { requirement: "organisation_applicant" }, { field: "production", component: "eligibility_gates", text: "Spotify only accepts quota extension applications from organizations, not individuals.", evidence: at("Spotify only accepts applications from organizations (not individuals)."), conditions: { when: { audience: ["organization"] } } });
  const g = live([credential(), openUse(), testAccess(), orgsOnly]);
  const prod = g.routes[1]!;
  assert.equal(prod.verdict, "unknown");
  assert.doesNotMatch(prod.nextAction.text, /Not verified/);
  assert.match(prod.nextAction.text, /depends on your case: "Spotify only accepts quota extension applications from organizations, not individuals\."/i);
});
