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
import { alternativeNotes } from "../src/lib/guide/present.ts";
import { glance } from "../src/lib/guide/view.ts";
import { quickAnswers } from "../src/lib/guide/answers.ts";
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
  assert.match(unverified.routes[1]!.nextAction.text, /An applicable requirement could not be confirmed from the available evidence\. Check https:\/\/acme\.test\/docs\/oauth or ask Acme Inc\./);
  assert.doesNotMatch(unverified.routes[1]!.nextAction.text, /demo video|Not verified/, "the rejected statement is never quoted");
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

// ---- Phase 5A: honest explanations for a live Unknown (verdict logic is unchanged) ----
const pageRef = (id: string, url: string) => ({ id, url, class: "official" as const, retrievedAt: "2026-12-08T10:00:00.000Z", sha256: id });
const MISMATCH = ["semantic:text_partial", "semantic:structure_partial", "semantic:applicability_mismatch"];

test("a rejected claim the check judged not applicable still blocks; the Unknown says so neutrally and points to another official page (Dropbox testing)", () => {
  const refs = [pageRef(SRC.official, "https://acme.test/developers/legacy-alpha"), pageRef(SRC.other, "https://acme.test/docs/oauth")];
  const redirect = rejected({ gate: { kind: "prerequisite", route: "any", requirement: "registered_redirect_uri" }, reasons: MISMATCH, text: "The redirect_uri must exactly match a registered URI.", sourceIds: [SRC.official] });
  const g = live(base(), [redirect], { sourceRefs: refs });
  assert.deepEqual(v(g), ["unknown", "unknown"], "no exclusion: a rejection never stops blocking");
  const next = g.routes[0]!.nextAction.text;
  assert.match(next, /This evidence could not be established as applicable to your selected route, so it is not used\. Check https:\/\/acme\.test\/docs\/oauth or ask Acme Inc\./);
  assert.doesNotMatch(next, /product|version|Not verified|legacy-alpha/i, "it claims nothing about why, and never sends the reader to the rejected page");
  // when no other official page exists, no page is named
  const only = live(base(), [redirect], { sourceRefs: [pageRef(SRC.official, "https://acme.test/developers/legacy-alpha")], identity: { status: "resolved", canonicalName: "Acme", provider: "Acme Inc", entityKey: "acme.test", officialHosts: ["acme.test"], candidates: [] } });
  assert.match(only.routes[0]!.nextAction.text, /not used\. Ask Acme Inc\./);
  assert.doesNotMatch(only.routes[0]!.nextAction.text, /legacy-alpha|Check /);
});

test("other rejections point to their own page without quoting the rejected statement", () => {
  const refs = [pageRef(SRC.official, "https://acme.test/docs/oauth")];
  for (const reasons of [["semantic:text_partial"], ["semantic:applicability_unclear"]]) {
    const g = live(base(), [rejected({ gate: { kind: "prerequisite", route: "any", requirement: "redirect_url" }, reasons, text: "A redirect URL must be configured.", sourceIds: [SRC.official] })], { sourceRefs: refs });
    assert.deepEqual(v(g), ["unknown", "unknown"]);
    assert.match(g.routes[0]!.nextAction.text, /An applicable requirement could not be confirmed from the available evidence\. Check https:\/\/acme\.test\/docs\/oauth or ask Acme Inc\./);
    assert.doesNotMatch(g.routes[0]!.nextAction.text, /redirect URL must be configured|Not verified/);
  }
});

test("the registration sentence, not a test-access sentence, leads the next action in a live guide; curated text is unchanged", () => {
  const testRoute = gateClaim("route_available", "own_test", { mechanism: "oauth_app" }, { field: "testing", component: "test_access", text: "A new app gets development status and can only be connected to its owner's account.", evidence: at("A new app starts in development status, connected to its owner's account.") });
  const claims = [testRoute, credential(), openUse()];
  const g = live(claims);
  assert.equal(g.routes[0]!.verdict, "self_service");
  assert.match(g.routes[0]!.nextAction.text, /^Register your app: Create an app in the console\./);
  assert.equal(g.routes[0]!.credential?.text, "Create an app in the console.");
  const curated = buildGuide(mkLedger(claims), {}, D, { mode: "curated" });
  assert.equal(curated.kind, "guide");
  if (curated.kind === "guide") assert.match(curated.guide.routes[0]!.nextAction.text, /^Register your app: A new app gets development status/, "approved reviewed-guide behaviour is untouched");
});

const fifty = () => gateClaim("mandatory_approval", "own_production", { requirement: "production_status", trigger: "app links 50 users", approver: "provider" }, { field: "production", component: "mandatory_approval", text: "Once an app links 50 users, you have two weeks to apply for production approval, or linking is frozen.", evidence: at("Once an app links 50 users you have two weeks to apply for production approval.") });

test("an Unknown with an established conditional approval names its owner, trigger and window, and stays Unknown (Dropbox production)", () => {
  const g = live([credential(), testAccess(), fifty()]);
  const prod = g.routes[1]!;
  assert.equal(prod.verdict, "unknown");
  assert.equal(prod.approvals.length, 0, "a model-proposed trigger is still not enforced");
  assert.match(g.verdict.sentence, /If app links 50 users: Once an app links 50 users, you have two weeks to apply for production approval, or linking is frozen\./);
  assert.match(g.verdict.biggestBlocker!.text, /^If app links 50 users: Once an app links 50 users/);
  assert.match(prod.nextAction.text, /Established, but whether it applies depends on your case: "Once an app links 50 users, you have two weeks/, "the established window stays in the next action");
});

test("a higher-ranked unresolved gap is not displaced by the known conditional approval", () => {
  const restriction = rejected({ gate: { kind: "restricted_access", route: "own_production" }, text: "Only partners may launch.", sourceIds: [SRC.official] });
  const g = live([credential(), testAccess(), fifty()], [restriction]);
  assert.equal(g.routes[1]!.verdict, "unknown");
  assert.doesNotMatch(g.verdict.biggestBlocker!.text, /^If app links 50 users/);
  assert.match(g.verdict.biggestBlocker!.text, /^Not established/);
});

test("an unvalidated trigger claim is never shown as established; an unconditional approval stays Approval required", () => {
  const weak = { ...fifty(), validation: { layers: { schema: "pass", source: "pass", quote_numeric: "pass", observation: "n/a", semantic: "not_run" }, outcome: "unvalidated", reasons: ["semantic_not_covered"] } } as Claim;
  const g = live([credential(), testAccess(), weak]);
  assert.doesNotMatch(g.verdict.sentence, /If app links 50 users/);
  const plain = live([credential(), testAccess(), gateClaim("mandatory_approval", "own_production", { approver: "provider" }, { field: "production", text: "A review by the provider is required before launch.", evidence: at("The provider reviews every app before it can launch.") })]);
  assert.equal(plain.routes[1]!.verdict, "approval_required");
  assert.match(plain.verdict.sentence, /Public launch requires approval\./);
});

test("the conditional line is live-only: a reviewed (curated) guide's sentences are byte-identical to before", () => {
  const r = buildGuide(mkLedger([credential(), testAccess(), fifty()]), {}, D, { mode: "curated", reviewed: true });
  assert.equal(r.kind, "guide");
  if (r.kind === "guide") {
    assert.doesNotMatch(r.guide.verdict.sentence, /If app links 50 users/);
    assert.match(r.guide.verdict.sentence, /Whether review or other limits apply to public launch is not yet confirmed\./);
  }
});

// ---- 2026-12-10, from the live Miro benchmark: classification and honest presentation (verdict rules unchanged) ----
const registration = () => gateClaim("route_available", "any", { mechanism: "oauth_app" }, { field: "registration", component: "registration_path", text: "Create an app in the developer console to get its client ID and secret.", evidence: at("Create your app in the developer console; it shows the client ID and client secret.") });
const team = () => gateClaim("prerequisite", "any", { requirement: "developer_team" }, { field: "registration", text: "You need a developer team before creating an app.", evidence: at("Before you begin, create a developer team.") });

test("self-service app creation is the credential route; a team to hold stays a separate prerequisite; registering alone establishes no access", () => {
  const g = live([registration(), team(), openUse(), testAccess()]);
  assert.deepEqual(v(g), ["conditional", "conditional"]);
  assert.match(g.routes[0]!.nextAction.text, /^Register your app: Create an app in the developer console/);
  assert.match(g.routes[0]!.nextAction.text, /Meet the documented requirement: You need a developer team before creating an app\./);
  const open = live([registration(), team()]);
  assert.deepEqual(v(open), ["unknown", "unknown"]);
  for (const r of open.routes.slice(0, 2)) { assert.match(r.nextAction.text, /Register your app/); assert.doesNotMatch(r.nextAction.text, /No way to create OAuth credentials/); }
});

test("credentials behind a partner program are restricted access, never self-service", () => {
  const partner = gateClaim("restricted_access", "any", { requirement: "partner_program" }, { field: "registration", text: "API credentials are only available to partner program members.", evidence: at("To get API credentials, apply through our partner program.") });
  const g = live([registration(), partner, openUse(), testAccess()]);
  assert.deepEqual(v(g), ["restricted_access", "restricted_access"]);
  assert.match(g.verdict.biggestBlocker!.text, /partner program/);
});

test("an optional marketplace listing is not a requirement for direct distribution", () => {
  const listing = gateClaim("mandatory_approval", "own_production", { requirement: "marketplace_listing", optional: true, approver: "provider", trigger: "you list the app in the marketplace" }, { field: "production", text: "Apps listed in the marketplace are reviewed before they appear.", evidence: at("Apps listed in the marketplace are reviewed before they appear.") });
  const g = live([...base(), listing]);
  assert.equal(v(g)[1], "self_service");
  assert.ok(g.routes[1]!.optionalGates.some((o) => /marketplace/.test(o.text)));
  assert.ok(g.steps.some((s) => s.text.startsWith("Optional path, not required for launch")));
});

test("a customer administrator's approval keeps its condition and owner; an administrator install is a prerequisite, not an approval", () => {
  const adminApproval = gateClaim("mandatory_approval", "own_production", { requirement: "admin_approval", approver: "customer_admin", trigger: "the customer's workspace restricts app installs" }, { field: "production", text: "A workspace admin must approve the app before members can use it.", evidence: at("If your workspace restricts app installs, an admin must approve the app before members can use it.") });
  const g = live([...base(), adminApproval]);
  assert.equal(v(g)[1], "unknown", "whether the condition applies is the customer's case");
  assert.equal(g.routes[1]!.approvals.length, 0, "never an approval required of every customer");
  assert.match(g.verdict.biggestBlocker!.text, /^If the customer's workspace restricts app installs: A workspace admin must approve the app/);
  assert.equal(g.routes[1]!.conditional[0]?.approver, "customer_admin");
  const install = gateClaim("prerequisite", "own_production", { requirement: "admin_install", approver: "customer_admin" }, { field: "production", text: "A workspace admin installs the app for the team.", evidence: at("A workspace admin installs the app for the whole team.") });
  const h = live([...base(), install]);
  assert.equal(v(h)[1], "conditional");
  assert.equal(h.routes[1]!.approvals.length, 0);
});

test("a rejected legal-age clause still blocks, but never heads the page as restricted or partner access (Miro, 2026-12-09)", () => {
  const legalAge = rejected({ field: "production", topic: "gate", text: "", gate: { kind: "restricted_access", route: "any", requirement: "legal_age_or_developer_entity" }, component: "eligibility_gates", componentStatus: "satisfied", sourceIds: [SRC.other], quotes: ["You must be of legal age to form a binding contract."] });
  const refs = [pageRef(SRC.official, "https://acme.test/docs/oauth"), pageRef(SRC.other, "https://acme.test/legal/developer-terms")];
  const missing = live([credential()], [legalAge], { sourceRefs: refs });
  assert.deepEqual(v(missing), ["unknown", "unknown"]);
  assert.match(missing.verdict.biggestBlocker!.text, /^Not established \(own app for production\): no official statement about who may use your app publicly/, "the missing evidence leads");
  const covered = live(base(), [legalAge], { sourceRefs: refs });
  assert.deepEqual(v(covered), ["unknown", "unknown"], "the rejection never stops blocking");
  assert.equal(covered.verdict.biggestBlocker!.text, "Open question (own app for testing): an applicable requirement could not be established.");
  for (const g of [missing, covered]) {
    assert.doesNotMatch(`${g.verdict.biggestBlocker!.text} ${g.verdict.nextAction.text}`, /restricted or partner access|Not verified|legal age/);
    assert.match(g.routes[1]!.nextAction.text, /An applicable requirement could not be confirmed from the available evidence\. Check https:\/\/acme\.test\/legal\/developer-terms or ask Acme Inc\./);
  }
});

test("a validated mandatory approval still leads as an established blocker beside an unverified item", () => {
  const approval = gateClaim("mandatory_approval", "own_production", { approver: "provider" }, { text: "Production apps need the provider's review.", evidence: at("Production apps require a review by the provider.") });
  const g = live([...base(), approval], [rejected({ gate: { kind: "prerequisite", route: "own_production", requirement: "video" }, text: "" })]);
  assert.equal(v(g)[1], "approval_required");
  assert.match(g.verdict.biggestBlocker!.text, /provider's review/);
  assert.match(g.verdict.sentence, /Public launch requires approval\./);
});

test("credentials established for testing only: the launch route says so instead of 'no way to create credentials'", () => {
  const testOnly = gateClaim("route_available", "own_test", { mechanism: "oauth_app" }, { field: "registration", component: "registration_path", text: "Create an app and install it in your own team to test it.", evidence: at("Create an app and install it to your team to test the authorization flow.") });
  const g = live([testOnly, testAccess()]);
  assert.deepEqual(v(g), ["self_service", "unknown"]);
  assert.match(g.routes[1]!.nextAction.text, /^Register your app: Create an app and install it in your own team to test it\. This is established for testing; whether the same app may be used for public launch is not established\./);
  assert.doesNotMatch(g.routes[1]!.nextAction.text, /No way to create OAuth credentials/);
});

test("a checked registration statement without a credential route is shown as documented registration, with credentials unconfirmed", () => {
  const regPrereq = gateClaim("prerequisite", "any", { requirement: "developer_team_and_app" }, { field: "registration", component: "registration_path", text: "Before you begin, create a developer team and an app.", evidence: at("Before you begin, ensure you have created a Developer team and created your app.") });
  const g = live([regPrereq]);
  assert.deepEqual(v(g), ["unknown", "unknown"]);
  const next = g.routes[0]!.nextAction.text;
  assert.match(next, /^Registering an app is documented: Before you begin, create a developer team and an app\. Whether it gives you OAuth credentials for this route is not established\./);
  assert.doesNotMatch(next, /No way to create OAuth credentials|Meet the documented requirement: Before you begin/, "and it is not repeated as a requirement");
});

// ---- 2026-12-10: capability-specific approvals, personal tokens, the headline (R2, R5, owner corrections) ----
const uploadApproval = (over: Record<string, unknown> = {}) => gateClaim("mandatory_approval", "own_production", { requirement: "upload access review", capabilityId: "upload", trigger: "on the Free plan", approver: "provider", ...over }, { text: "Upload access on the Free plan is reviewed by Developer Support within 5 business days.", evidence: at("Free members must request upload access; Developer Support reviews requests within 5 business days.") });

test("a capability-only approval makes an established launch route Conditional, never Self-service and never Unknown", () => {
  const g = live([...base(), uploadApproval()]);
  assert.deepEqual(v(g), ["self_service", "conditional"]);
  const prod = g.routes[1]!;
  assert.ok(prod.reasons.includes("capability_condition"), prod.reasons.join(","));
  const cond = prod.conditional[0]!;
  assert.match(`If ${cond.trigger}: ${cond.text}`, /^If your app needs upload \(on the Free plan\): /);
  assert.equal(cond.approver, "provider", "the owner is the capability's approver");
  assert.ok(!/undefined/.test(g.verdict.sentence), g.verdict.sentence);
});

test("a capability condition never makes an unestablished route positive: it stays Unknown and the condition is still shown", () => {
  const g = live([credential(), testAccess(), uploadApproval()]); // no statement that public use is open
  assert.equal(v(g)[1], "unknown");
  assert.ok(g.routes[1]!.conditional.some((c) => /^your app needs upload/.test(c.trigger ?? "")));
});

test("customer consent is not provider approval, and a capability gate without a capability stays an ordinary requirement", () => {
  const consent = gateClaim("mandatory_approval", "own_production", { approver: "end_user", capabilityId: "upload" }, { text: "Each user approves the upload scope on the consent screen.", evidence: at("Each user approves the upload scope on the consent screen.") });
  assert.deepEqual(v(live([...base(), consent])), ["self_service", "self_service"]);
  const general = gateClaim("mandatory_approval", "own_production", { requirement: "app review", approver: "provider" }, { text: "Every public app is reviewed.", evidence: at("Every public app is reviewed before launch.") });
  assert.equal(v(live([...base(), general]))[1], "approval_required");
});

test("a personal access token is a way to test the API, never OAuth test access, and is noted separately", () => {
  const pat = gateClaim("route_available", "own_test", { mechanism: "personal_token" }, { field: "testing", component: "test_access", text: "You can generate a personal access token to call the API with your own account.", evidence: at("Generate a personal access token to make API calls with your own account.") });
  const g = live([credential(), pat]);
  assert.equal(v(g)[0], "unknown", "a personal token is not the OAuth flow");
  assert.ok(alternativeNotes(g).some((n) => /personal (access )?token/i.test(n.text) && /not the OAuth flow/i.test(n.text)), JSON.stringify(alternativeNotes(g)));
});

test("headline: with both routes Unknown, a conditional clause never heads the page, and owners stay consistent", () => {
  const fee = gateClaim("mandatory_approval", "own_production", { requirement: "written authorization", trigger: "you charge end users a fee", approver: "provider" }, { text: "You need express written authorization.", evidence: at("If you charge end users a fee you need our express written authorization.") });
  const g = live([credential(), fee]);
  assert.deepEqual(v(g), ["unknown", "unknown"]);
  assert.ok(!/charge end users a fee/.test(g.verdict.biggestBlocker?.text ?? ""), g.verdict.biggestBlocker?.text);
  assert.ok(g.routes[1]!.conditional.some((c) => /charge end users a fee/.test(c.trigger ?? "")), "the condition stays visible");
  assert.ok(glance(g).owners.every((o) => !/fee/.test(o.when) || /^only if/.test(o.when)), "the first screen names the approval only with its condition, as the approvals section does (D08)");
  assert.match(glance(g).ownersText, /only if you charge end users a fee/);
  // an established testing route keeps the Dropbox behaviour: the production condition may head the page
  const g2 = live([credential(), testAccess(), fee]);
  assert.equal(v(g2)[0], "self_service");
  assert.match(g2.verdict.biggestBlocker?.text ?? "", /charge end users a fee/);
});

test("an open setup question sends the reader to a registration page, never a token-introspection or generic authentication page", () => {
  const unassessed = mkClaim({ field: "registration", topic: "unknown_gap", label: "Unknown", gap: "assessment_unavailable:invalid_citation", evidence: [], critical: false, text: "Registration was not fully assessed." });
  const refs = (urls: string[]) => urls.map((url, i) => ({ id: `src_x${i}`, url, class: "official", sha256: String(i), retrievedAt: "2026-12-08T10:00:00.000Z" })) as never;
  const g = live([unassessed], [], { sourceRefs: refs(["https://acme.test/data/reference/token/authorized-by", "https://acme.test/docs/oauth-overview", "https://acme.test/data/docs/register-an-app"]) });
  assert.match(g.verdict.nextAction.text, /Check https:\/\/acme\.test\/data\/docs\/register-an-app/, g.verdict.nextAction.text);
  const none = live([unassessed], [], { sourceRefs: refs(["https://acme.test/data/reference/token/authorized-by", "https://acme.test/docs/oauth-overview"]) });
  assert.ok(!/authorized-by|oauth-overview/.test(none.verdict.nextAction.text), "no registration page: the homepage, not a generic authentication page");
  assert.match(none.verdict.nextAction.text, /Check https:\/\/acme\.test\//);
});

// ---- open requirements: a rejected statement keeps only its own route open (D02, 2026-12-11) ----
const gapFor = (routes: string, over: Partial<Claim> = {}) => mkClaim({ field: routes === "own_test" ? "testing" : routes === "own_production" ? "production" : "registration", topic: "unknown_gap", label: "Unknown", critical: false, evidence: [], gap: `open_requirement:${routes} — the statement's citation could not be matched`, text: `A security or certification review for launch is mentioned on https://acme.test/docs/review but could not be verified.`, ...over });

test("a launch requirement that could not be verified leaves testing established and keeps only launch open", () => {
  const g = live([...base(), gapFor("own_production")]);
  assert.deepEqual(v(g), ["self_service", "unknown"]);
  assert.ok(g.routes[1]!.reasons.includes("open_requirement"));
  assert.match(g.verdict.nextAction.text + g.verdict.sentence + (g.verdict.biggestBlocker?.text ?? ""), /certification review for launch is mentioned on https:\/\/acme\.test\/docs\/review/, "named in plain words");
});

test("a sandbox requirement that could not be verified never blocks launch", () => {
  assert.deepEqual(v(live([...base(), gapFor("own_test")])), ["unknown", "self_service"]);
});

test("a registration requirement that could not be verified keeps both routes open, and the headline still states validated access", () => {
  const g = live([...base(), gapFor("own_test+own_production")]);
  assert.deepEqual(v(g), ["unknown", "unknown"]);
  assert.match(g.verdict.sentence, /Documented: You can test with your own account before review\./, "validated access reaches the summary");
  assert.doesNotMatch(g.verdict.sentence, /test access is not yet confirmed/);
});

test("a third party's listing is never offered as the place to register; the developer portal is, else the homepage", () => {
  const unassessed = mkClaim({ field: "registration", topic: "unknown_gap", label: "Unknown", gap: "assessment_unavailable:invalid_citation", evidence: [], critical: false, text: "Registration was not fully assessed." });
  const refs = (urls: string[]) => urls.map((url, i) => ({ id: `src_x${i}`, url, class: "official", sha256: String(i), retrievedAt: "2026-12-08T10:00:00.000Z" })) as never;
  const listings = ["https://acme.test/integrationer/integration/7-out-media-ab/lei-register", "https://acme.test/marketplace/some-vendor-app-registration", "https://acme.test/integrations/vendor/getting-started"];
  const portal = live([unassessed], [], { sourceRefs: refs([...listings, "https://acme.test/developer/developer-portal"]) });
  assert.match(portal.verdict.nextAction.text, /Check the developer documentation at https:\/\/acme\.test\/developer\/developer-portal or ask/, portal.verdict.nextAction.text);
  const none = live([unassessed], [], { sourceRefs: refs(listings) });
  assert.ok(!/lei-register|vendor/.test(none.verdict.nextAction.text), none.verdict.nextAction.text);
  const docs = live([unassessed], [], { sourceRefs: refs([...listings, "https://developers.acme.test/docs/register-your-application", "https://acme.test/developer"]) });
  assert.match(docs.verdict.nextAction.text, /Check https:\/\/developers\.acme\.test\/docs\/register-your-application /, docs.verdict.nextAction.text);
});

// ---- 2026-12-11 (owner decision): a documented "only if" prerequisite is a condition of an established route, not a
// missing fact. A live Procore guide showed "testing is not established" beside a validated sandbox statement.
const onlyIf = (over: Record<string, unknown> = {}, kind: "prerequisite" | "mandatory_approval" | "paid_tier" = "prerequisite", trigger = "you test in a customer's sandbox") => gateClaim(kind, "own_test", { requirement: trigger, trigger, ...over }, { field: "testing", text: `A key is needed when ${trigger}.`, evidence: at(`A key is needed when ${trigger}.`) });
const testing = () => [credential(), testAccess()];

test("established testing access with a prerequisite for particular cases is Conditional, and says the case everywhere", () => {
  const g = live([...testing(), onlyIf({ approver: "customer_admin" })]);
  const t = g.routes[0]!;
  assert.equal(t.verdict, "conditional");
  assert.deepEqual(t.conditional.map((c) => c.trigger), ["you test in a customer's sandbox"]);
  assert.match(g.verdict.sentence, /Testing is possible\. If you test in a customer's sandbox: A key is needed/);
  assert.match(t.nextAction.text, /If you test in a customer's sandbox: A key is needed/);
  assert.match(quickAnswers(g).find((a) => a.question === "Can I test now?")!.answer, /^Yes, with conditions:.*customer's sandbox/);
});

test("what is not a documented condition still keeps the route Unknown", () => {
  const is = (claims: Claim[]) => v(live(claims))[0];
  assert.equal(is([...testing(), onlyIf({ approver: "provider" })]), "unknown", "it needs the provider's approval");
  assert.equal(is([...testing(), onlyIf({ approver: "end_user" })]), "unknown");
  assert.equal(is([...testing(), onlyIf({}, "mandatory_approval")]), "unknown", "an approval is never turned into a condition");
  assert.equal(is([...testing(), onlyIf({}, "paid_tier")]), "unknown");
  const unproven = { ...onlyIf(), validation: { layers: { schema: "pass", source: "pass", quote_numeric: "pass", observation: "n/a", semantic: "not_run" }, outcome: "unvalidated", reasons: ["semantic_not_covered"] } } as Claim;
  assert.equal(is([...testing(), unproven]), "unknown", "an unverified prerequisite is not a documented one");
  assert.equal(is([credential(), onlyIf()]), "unknown", "no statement that testing is open");
  const open = mkClaim({ field: "testing", topic: "unknown_gap", label: "Unknown", gap: "open_requirement:own_test — x", evidence: [], critical: false, text: "A prerequisite for testing is mentioned but could not be verified." });
  assert.equal(is([...testing(), onlyIf(), open]), "unknown");
});

test("a newly Conditional testing route never hides the unverified launch requirement from the headline", () => {
  const openLaunch = mkClaim({ field: "production", topic: "unknown_gap", label: "Unknown", gap: "open_requirement:own_production — x", evidence: [], critical: false, text: "An approval requirement for launch is mentioned but could not be verified." });
  const g = live([...testing(), openUse(), onlyIf(), openLaunch]);
  assert.deepEqual(v(g), ["conditional", "unknown"]);
  assert.match(g.verdict.biggestBlocker!.text, /^Open question .*approval requirement for launch/);
});

test("with more than two conditions the headline says the others are listed below", () => {
  const g = live([...testing(), onlyIf({}, "prerequisite", "you use webhooks"), onlyIf({}, "prerequisite", "you use two regions"), onlyIf({}, "prerequisite", "you test with real data")]);
  assert.equal(v(g)[0], "conditional");
  assert.match(g.verdict.sentence, /Further conditions are listed below\./);
});

test("a reviewed guide's trigger rules are unchanged", () => {
  const r = buildGuide(mkLedger([...testing(), onlyIf({ approver: "provider" })]), {}, D, { mode: "curated", reviewed: true });
  assert.equal(r.kind === "guide" && r.guide.routes[0]!.verdict, "conditional", "reviewed guides already read a trigger as an open condition");
});

test("an approval among several conditions is named in the headline, ahead of ordinary prerequisites", () => {
  const approval = gateClaim("mandatory_approval", "own_test", { requirement: "upload review", capabilityId: "upload", approver: "provider", trigger: "your app uploads files" }, { field: "testing", text: "Upload access is reviewed by the provider.", evidence: at("Upload access is reviewed by the provider.") });
  const g = live([...testing(), onlyIf({}, "prerequisite", "you use webhooks"), onlyIf({}, "prerequisite", "you use two regions"), approval]);
  assert.equal(v(g)[0], "conditional");
  assert.match(g.routes[0]!.conditional[0]!.text, /reviewed by the provider/);
  assert.match(g.verdict.sentence, /Upload access is reviewed by the provider\./);
});

// ---- 2026-12-11: the fallback link prefers the provider's own developer documentation to the consumer homepage ----
test("with no registration page, a page already read from the provider's developer host is offered as documentation, not as a registration page", () => {
  const unassessed = mkClaim({ field: "registration", topic: "unknown_gap", label: "Unknown", gap: "assessment_unavailable:invalid_citation", evidence: [], critical: false, text: "Registration was not fully assessed." });
  const refs = (urls: string[]) => urls.map((url, i) => ({ id: `src_x${i}`, url, class: "official", sha256: String(i), retrievedAt: "2026-12-08T10:00:00.000Z" })) as never;
  const text = (g: Guide) => g.verdict.nextAction.text;
  const home = ["https://acme.test/en-us/faqs/how-do-i-share-data"];
  const portal = live([unassessed], [], { sourceRefs: refs([...home, "https://developers.acme.test/docs/rate-limits", "https://developers.acme.test/"]) });
  assert.match(text(portal), /Check the developer documentation at https:\/\/developers\.acme\.test\/ or ask/, text(portal));
  assert.doesNotMatch(text(portal), /register/i);
  const deep = live([unassessed], [], { sourceRefs: refs([...home, "https://developers.acme.test/docs/rate-limits/overview", "https://developers.acme.test/docs/rate-limits"]) });
  assert.match(text(deep), /developer documentation at https:\/\/developers\.acme\.test\/docs\/rate-limits or ask/, "the page closest to the front");
  const register = live([unassessed], [], { sourceRefs: refs([...home, "https://developers.acme.test/", "https://developers.acme.test/docs/register-an-app"]) });
  assert.match(text(register), /Check https:\/\/developers\.acme\.test\/docs\/register-an-app or ask/, "a registration page keeps first place, worded as before");
  for (const other of ["https://developers.other.test/", "https://developers.acme.github.io/"]) assert.doesNotMatch(text(live([unassessed], [], { sourceRefs: refs([...home, other]) })), /developer documentation at/, `${other} is not the provider's own developer host`);
  const unread = live([unassessed], [], { identity: { ...mkLedger([]).identity, officialHosts: ["acme.test", "developers.acme.test"], homepageUrl: "https://acme.test/" }, sourceRefs: refs(home) });
  assert.doesNotMatch(text(unread), /developer documentation at/, "a host nobody read is never offered");
});

test("the developer-documentation link is never a machine-readable file or a sitemap", () => {
  const unassessed = mkClaim({ field: "registration", topic: "unknown_gap", label: "Unknown", gap: "assessment_unavailable:invalid_citation", evidence: [], critical: false, text: "Registration was not fully assessed." });
  const refs = (urls: string[]) => urls.map((url, i) => ({ id: `src_f${i}`, url, class: "official", sha256: String(i), retrievedAt: "2026-12-08T10:00:00.000Z" })) as never;
  const g = live([unassessed], [], { sourceRefs: refs(["https://acme.test/en-us/faqs/x", "https://developers.acme.test/llms.txt", "https://developers.acme.test/auth.md", "https://developers.acme.test/sitemap.xml", "https://developers.acme.test/docs/overview"]) });
  assert.match(g.verdict.nextAction.text, /developer documentation at https:\/\/developers\.acme\.test\/docs\/overview or ask/, g.verdict.nextAction.text);
});
