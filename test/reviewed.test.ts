// Reviewed (curated) guides: conditions the questions cannot decide, the unanswered view, audience wording, upper
// bounds, documented stages and limits, and authored claims passing through the same validation layers.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildLedger } from "../src/lib/evidence/build.ts";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { launchLabel } from "../src/lib/guide/render.ts";
import { describeGate } from "../src/lib/evidence/semantic.ts";
import { buildSnapshot, guideFromSnapshot } from "../src/lib/persist/snapshot.ts";
import { humanCandidates, parseHumanObservation, refFromHuman } from "../src/lib/evidence/humanObs.ts";
import { normalizeQuoteText } from "../src/lib/evidence/text.ts";
import { alternativeNotes, documentedLimits, managedSummary, reviewStages, timingLine, uncertainties, whoHasToSayYes } from "../src/lib/guide/present.ts";
import type { Candidate, Claim, GateFact, Rejected, When } from "../src/lib/evidence/ledger.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { SRC, T, makePacket, mkSource } from "./helpers/packet.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";

beforeEach(() => resetClaimIds());

const quoted = (quote: string) => [{ kind: "source" as const, sourceId: SRC.official, quote, retrievedAt: "2026-12-08T10:00:00.000Z" }];
const when = (w: When) => ({ conditions: { when: w } });
const credential = () => gateClaim("route_available", "any", { mechanism: "oauth_app" }, { field: "registration", component: "registration_path", text: "Developers create an app in the console.", evidence: quoted("create your app in the developer console") });
const openUse = () => mkClaim({ field: "production", topic: "descriptive", component: "eligibility_gates", componentStatus: "not_applicable", text: "Anyone may connect third-party applications.", evidence: quoted("you can connect third-party applications") });
const testAccess = () => mkClaim({ field: "testing", topic: "test_access", component: "test_access", componentStatus: "satisfied", text: "Developers can test with their own account.", evidence: quoted("you can test with your own account right away") });
const ownerApproval = (extra: Partial<GateFact> = {}, over: Parameters<typeof mkClaim>[0] = {}) => gateClaim("mandatory_approval", "any", { requirement: "owner_approval", approver: "customer_admin", trigger: "the organization restricts apps", ...extra }, { text: "An organization owner must approve the app.", evidence: quoted("an owner must approve the app"), ...over });

const build = (claims: Claim[], scenario: Record<string, string> = {}, mode: "live" | "curated" = "curated", rejected: Rejected[] = []) => {
  const r = buildGuide(mkLedger(claims, { rejected }), scenario, "2026-12-08", { mode, reviewed: mode === "curated" });
  if (r.kind !== "guide") throw new Error("no guide");
  return r.guide;
};
const verdicts = (g: ReturnType<typeof build>) => g.routes.slice(0, 2).map((r) => r.verdict);

test("a requirement the questions cannot decide gives Conditional in a reviewed guide, never Self-service; live is unchanged", () => {
  const claims = [credential(), testAccess(), openUse(), ownerApproval()];
  const g = build(claims);
  assert.deepEqual(verdicts(g), ["conditional", "conditional"]);
  assert.match(g.verdict.sentence, /If the organization restricts apps: An organization owner must approve the app/);
  assert.match(g.verdict.biggestBlocker!.text, /If the organization restricts apps/);
  assert.match(g.verdict.nextAction.text, /If the organization restricts apps/);
  assert.equal(whoHasToSayYes(g)[0]!.who, "Your customer's administrator");
  assert.deepEqual(verdicts(build(claims, {}, "live")), ["unknown", "unknown"]);
});

test("a condition narrowed by the answers but still undecided stays Conditional; a condition the answers decide is enforced", () => {
  const narrowed = [credential(), testAccess(), openUse(), ownerApproval({}, when({ audience: ["organization"] }))];
  assert.deepEqual(verdicts(build(narrowed, { audience: "organization" })), ["conditional", "conditional"]);
  assert.deepEqual(verdicts(build(narrowed, { audience: "developer" })), ["self_service", "self_service"]);
  assert.deepEqual(verdicts(build(narrowed, { audience: "organization" }, "live")), ["approval_required", "approval_required"]);
  const decided = [credential(), testAccess(), openUse(), ownerApproval({ trigger: undefined }, when({ audience: ["organization"] }))];
  assert.deepEqual(verdicts(build(decided, { audience: "organization" })), ["approval_required", "approval_required"]);
});

test("Conditional needs both branches supported and no other unresolved requirement", () => {
  assert.deepEqual(verdicts(build([credential(), ownerApproval()])), ["unknown", "unknown"], "nothing shows the route is open when the condition does not apply");
  const rejected: Rejected = { key: "r", text: "", critical: true, layer: 5, reasons: ["x"], gate: { route: "any", kind: "security_assessment" } };
  assert.deepEqual(verdicts(build([credential(), testAccess(), openUse(), ownerApproval()], {}, "curated", [rejected])), ["unknown", "unknown"]);
});

const audienceClaims = () => [
  credential(), testAccess(),
  gateClaim("mandatory_approval", "own_production", { requirement: "verification", approver: "provider" }, { text: "Public apps must pass provider verification.", evidence: quoted("public apps must pass verification"), ...when({ audience: ["public"] }) }),
  gateClaim("no_approval_required", "own_production", { requirement: "verification" }, { text: "Internal apps do not need verification.", evidence: quoted("internal apps do not need verification"), ...when({ audience: ["organization"] }) }),
];

test("with nothing selected the guide shows the alternatives by answer instead of 'not established'", () => {
  const g = build(audienceClaims());
  assert.equal(g.routes[1]!.verdict, "unknown", "the route itself is not decided without an answer");
  assert.ok(!/not yet established|not yet confirmed/.test(g.verdict.sentence), g.verdict.sentence);
  assert.match(g.verdict.sentence, /depends on your answers/i);
  const prod = g.byAnswer!.find((s) => s.stage === "production_ready")!;
  assert.deepEqual(prod.outcomes.map((o) => o.verdict).sort(), ["approval_required", "self_service", "unknown"]);
  assert.deepEqual(g.questions.find((q) => q.id === "audience")!.options.map((o) => o.id), ["developer", "organization", "public"], "who connects always has its three answers");
  assert.ok(prod.outcomes.every((o) => o.answers.length > 0 && o.providerWait.status === "unknown"));
  assert.equal(prod.fastest, undefined, "no comparable timing, so no route is called fastest");
  assert.deepEqual(uncertainties(g).map((u) => u.stage), [], "an unanswered question is not an evidence gap");
  assert.equal(build(audienceClaims(), {}, "live").byAnswer, undefined);
});

test("a fastest route is named only when every compared route has comparable figures", () => {
  const devExempt = () => gateClaim("no_approval_required", "own_production", { requirement: "verification" }, { text: "Small apps need no verification.", evidence: quoted("small apps need no verification"), ...when({ audience: ["developer"] }) });
  const time = (kind: "wait_time" | "effort_time", n: number, audience: "public" | "organization" | "developer") => gateClaim(kind, "own_production", { stage: "production_ready", total: true, range: { min: n, max: n, unit: "days" } }, { text: `${kind} ${n} days`, evidence: quoted(`it takes ${n} days`), ...when({ audience: [audience] }) });
  const all = [...audienceClaims(), devExempt(), time("wait_time", 5, "developer"), time("effort_time", 5, "developer"), time("wait_time", 10, "public"), time("effort_time", 3, "public"), time("wait_time", 1, "organization"), time("effort_time", 1, "organization")];
  const prod = build(all).byAnswer!.find((s) => s.stage === "production_ready")!;
  assert.match(prod.fastest!, /organization/i);
  const partial = build(all.slice(0, -1)).byAnswer!.find((s) => s.stage === "production_ready")!;
  assert.equal(partial.fastest, undefined);
});

test("launch wording follows who connects", () => {
  assert.equal(launchLabel(undefined), "Public launch");
  assert.equal(launchLabel("organization"), "Launch to your organization");
  assert.equal(launchLabel("developer"), "Use by you and your testers");
  assert.match(build(audienceClaims(), { audience: "organization" }).verdict.sentence, /Launch to your organization|your organization/);
  assert.ok(!/Public launch/.test(build(audienceClaims(), { audience: "organization" }).verdict.sentence));
});

test("the data question is offered when only the server branch carries a requirement", () => {
  const claims = [...audienceClaims(), gateClaim("security_assessment", "own_production", { requirement: "assessment", approver: "provider" }, { text: "Server storage requires a security assessment.", evidence: quoted("storing data on servers requires an assessment"), ...when({ audience: ["public"], data: ["server"] }) })];
  const q = build(claims, { audience: "public" }).questions.find((x) => x.id === "data");
  assert.deepEqual(q?.options.map((o) => o.id), ["server", "client_only"]);
});

test("an upper bound stays an upper bound", () => {
  const text = "The review can take up to 10 days to complete. Another review takes 10 days.";
  const ctx = contextFromPacket(makePacket({ sources: [mkSource(SRC.official, text)] }), [], "2026-12-08");
  const cand = (quote: string, key: string): Candidate => ({ key, field: "time", topic: "timeline", text: "The review wait is bounded.", evidence: [{ kind: "source", sourceId: SRC.official, quote }], gate: { kind: "wait_time", route: "own_production", stage: "production_ready", total: true, range: { max: 10, unit: "days" } }, origin: "authored" });
  const v = validateCandidates([cand("The review can take up to 10 days to complete.", "a"), cand("Another review takes 10 days.", "b")], ctx);
  assert.deepEqual(v.claims.map((c) => c.key), ["a"]);
  assert.ok(v.rejected[0]!.reasons.includes("upper_bound_not_stated"));
  const wait = gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { max: 10, unit: "days" } }, { text: "Review can take up to 10 days." });
  const line = timingLine(build([credential(), openUse(), wait]).timelines.production_ready);
  assert.match(line, /up to 10 days of external waiting/);
  assert.ok(!/0/.test(line.replace("10", "")), line);
});

test("review stages are listed one by one and never totalled; limits are shown for the matching scenario only", () => {
  const stage = (text: string) => gateClaim("wait_time", "own_production", { stage: "production_ready", total: false }, { text, evidence: quoted(text) });
  const limit = (text: string, w?: When) => mkClaim({ field: "production", topic: "descriptive", component: "connection_user_caps", componentStatus: "satisfied", text, evidence: quoted(text), ...(w ? when(w) : {}) });
  const hedged = mkClaim({ field: "time", topic: "descriptive", component: "waiting_range", componentStatus: "satisfied", text: "Verification can potentially take several weeks.", evidence: quoted("can potentially take several weeks") });
  const claims = [credential(), openUse(), stage("Preliminary review: up to 10 business days."), stage("Functional review: up to 10 weeks."), hedged, limit("New unverified apps are capped at 100 users."), limit("History reads are limited to 1 request per minute.", { capability: ["read"] })];
  const g = build(claims, { capability: "post" });
  assert.deepEqual(reviewStages(g).map((s) => s.text), ["Preliminary review: up to 10 business days.", "Functional review: up to 10 weeks.", "Verification can potentially take several weeks."]);
  assert.equal(g.timelines.production_ready.providerWait.status, "unknown");
  assert.deepEqual(documentedLimits(g).map((s) => s.text), ["New unverified apps are capped at 100 users."]);
});

test("authored claims pass the same layers: no normalization call, no extra scope rows, one support check", async () => {
  const llm = new FakeLlm((c) => {
    const ids = [...c.user.matchAll(/^CLAIM (C-[0-9a-f]{8})/gm)].map((m) => m[1]!);
    return reply({ text: JSON.stringify({ results: ids.map((claimId) => ({ claimId, textSupported: "yes", structureSupported: "yes", applicability: "ok", dates: "ok" })), pairs: [] }) });
  });
  const authored: Candidate[] = [{ key: "reg", field: "registration", topic: "registration_path", text: "Developers create an application in the console.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.register }], component: "registration_path", origin: "authored" }];
  const ledger = await buildLedger(makePacket(), { llm, evaluationDate: "2026-12-08", authored });
  assert.deepEqual(llm.calls.map((c) => c.purpose), ["semantic_check"]);
  assert.equal(llm.calls[0]!.effort, "high", "without real thinking the check answers partial by default");
  assert.equal(llm.calls[0]!.maxTokens, 8000, "room for that thinking and every judgement");
  assert.ok(!/when\.audience/.test(llm.calls[0]!.user), "no legend when no claim has a condition");
  assert.equal(ledger.pipeline.normalization.status, "skipped");
  const reg = ledger.claims.find((c) => c.key === "reg")!;
  assert.equal(reg.provenance.origin, "authored");
  assert.equal(reg.validation.layers.semantic, "pass");
  assert.equal(ledger.claims.filter((c) => c.topic === "scope_mapping").length, 0);
});

test("a quote may be written as the page reads: Markdown bold and backslash escapes are not words", () => {
  const source = "In the console, go to Menu \> **Google Auth platform** \> **Clients** and click **Create**.";
  assert.ok(normalizeQuoteText(source).includes(normalizeQuoteText("go to Menu > Google Auth platform > Clients")));
  assert.equal(normalizeQuoteText("2 * 3 and a_b"), "2 * 3 and a_b", "single marks are left alone");
});

test("one stage of a review is not presented to the check as an unconditional requirement", () => {
  assert.ok(!/obligation=unconditional/.test(describeGate({ kind: "wait_time", route: "own_production", stage: "production_ready", total: false })));
  assert.match(describeGate({ kind: "wait_time", route: "own_production", stage: "production_ready", total: true, range: { max: 10, unit: "days" } }), /obligation=unconditional/);
});

test("a person's plain setup note is code-rendered from their record and needs no AI judgement", () => {
  const record = parseHumanObservation({ id: "H-test-1", provider: "acme", recordedBy: "human", account: "test account", identityKeys: ["acme"], attemptDate: "2026-12-08", attemptStartIst: "unknown", attemptEndIst: "unknown", activeMinutes: "unknown", providerWaitMinutes: "unknown", steps: [{ step: "Register", outcome: "completed", support: "user_confirmed", activeMinutes: "unknown", stoppingPoint: "", providerWait: "", humanNextAction: "", surprises: "", evidenceRef: "none" }], findings: [{ id: "HF-1", statement: "Registered an application and saw no review step.", support: "user_confirmed", scope: "observed_testing_configuration", generalizesTo: "none", field: "registration", topic: "human_step" }], approvalGatesSeen: [], redactionChecked: true, provenance: "test" });
  const ctx = contextFromPacket(makePacket(), [refFromHuman(record)], "2026-12-08");
  const [claim] = validateCandidates(humanCandidates(record), ctx).claims;
  assert.equal(claim!.validation.layers.semantic, "n/a");
  assert.equal(claim!.validation.outcome, "validated");
});

test("scenario labels are defined for the check when a claim carries them", async () => {
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({ results: [], pairs: [] }) }));
  await buildLedger(makePacket(), { llm, evaluationDate: "2026-12-08", authored: [{ key: "r", field: "testing", topic: "test_access", text: "Public apps can be tested.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.noReview }], conditions: { when: { audience: ["public"], data: ["server"] } }, origin: "authored" }] });
  assert.match(llm.calls[0]!.user, /when\.audience: developer = .+ organization = .+ public = /);
  assert.match(llm.calls[0]!.user, /when\.data: server = /);
});

test("when answer variants would not fit, repeated content is stored once and every variant reads back unchanged", () => {
  const claims = [...audienceClaims(), gateClaim("security_assessment", "own_production", { requirement: "assessment" }, { text: "Server storage requires a security assessment.", evidence: quoted("storing data on servers requires an assessment"), ...when({ audience: ["public"], data: ["server"] }) })];
  const o = { reviewStatus: "reviewed" as const, evaluationDate: "2026-12-08", now: new Date("2026-12-08T00:00:00Z"), pipeline: {}, curated: { slug: "slack", version: 1 } };
  const full = buildSnapshot(mkLedger(claims), o);
  assert.ok(full.kind === "snapshot" && full.snapshot.pool === undefined);
  if (full.kind !== "snapshot") return;
  const limit = Buffer.byteLength(JSON.stringify(full.snapshot)) - 1;
  const packed = buildSnapshot(mkLedger(claims), { ...o, maxBytes: limit });
  assert.ok(packed.kind === "snapshot" && packed.snapshot.pool!.length > 0);
  if (packed.kind !== "snapshot") return;
  assert.ok(Buffer.byteLength(JSON.stringify(packed.snapshot)) <= limit);
  assert.deepEqual(Object.keys(packed.snapshot.variants), Object.keys(full.snapshot.variants));
  for (const key of Object.keys(full.snapshot.variants)) {
    const params = Object.fromEntries(new URLSearchParams(key));
    assert.deepEqual(guideFromSnapshot(packed.snapshot, params), guideFromSnapshot(full.snapshot, params), key);
  }
});

test("ordinary user consent never blocks, whether its claim passed or not", () => {
  const consent: Rejected = { key: "c", text: "", critical: true, layer: 5, reasons: ["x"], gate: { route: "any", kind: "mandatory_approval", approver: "end_user" } };
  assert.deepEqual(verdicts(build([credential(), testAccess(), openUse()], {}, "curated", [consent])), ["self_service", "self_service"]);
  const review: Rejected = { ...consent, gate: { route: "any", kind: "mandatory_approval", approver: "provider" } };
  assert.deepEqual(verdicts(build([credential(), testAccess(), openUse()], {}, "curated", [review])), ["unknown", "unknown"]);
  const unchecked = gateClaim("mandatory_approval", "any", { approver: "end_user" }, { validation: { layers: { schema: "pass", source: "pass", quote_numeric: "pass", observation: "n/a", semantic: "not_run" }, outcome: "unvalidated", reasons: [] } });
  assert.deepEqual(verdicts(build([credential(), testAccess(), openUse(), unchecked], {}, "live")), ["self_service", "self_service"]);
});

test("one condition shared by both stages is said once", () => {
  const sentence = build([credential(), testAccess(), openUse(), ownerApproval()]).verdict.sentence;
  assert.equal(sentence.match(/If the organization restricts apps/g)!.length, 1, sentence);
  assert.match(sentence, /Testing and public launch are possible/);
});

test("with nothing selected, an open approval is the named blocker rather than a vague gap", () => {
  const g = build([credential(), testAccess(), openUse(), ownerApproval({}, when({ audience: ["organization"] })), gateClaim("prerequisite", "any", { requirement: "p" }, { text: "Publish a privacy policy.", evidence: quoted("publish a privacy policy first"), ...when({ audience: ["public"] }) })]);
  assert.match(g.verdict.biggestBlocker!.text, /My organization.*If the organization restricts apps/);
});

test("other ways to connect are listed as notes, not as routes with verdicts", () => {
  const other = mkClaim({ field: "registration", topic: "descriptive", component: "alternative_mechanisms", componentStatus: "satisfied", text: "A different app type exists.", evidence: quoted("consider a different app type") });
  const g = build([credential(), testAccess(), openUse(), other]);
  assert.deepEqual(alternativeNotes(g).map((x) => x.text), ["A different app type exists."]);
  assert.equal(g.routes.length, 3);
});

test("in a reviewed guide a rejected claim about another audience does not blur this view", () => {
  const rejected: Rejected = { key: "r", text: "", critical: true, layer: 5, reasons: ["x"], gate: { route: "any", kind: "mandatory_approval" }, conditions: { when: { audience: ["public"] } } };
  const claims = [credential(), testAccess(), openUse()];
  assert.deepEqual(verdicts(build(claims, { audience: "developer" }, "curated", [rejected])), ["self_service", "self_service"]);
  assert.deepEqual(verdicts(build(claims, { audience: "public" }, "curated", [rejected])), ["unknown", "unknown"]);
  assert.deepEqual(verdicts(build(claims, {}, "curated", [rejected])), ["unknown", "unknown"], "unanswered: it may apply");
  assert.deepEqual(verdicts(build(claims, { audience: "developer" }, "live", [rejected])), ["unknown", "unknown"], "a model-proposed condition is not trusted live");
});

test("a condition needing the provider's approval is the named blocker, and a shared condition is said once", () => {
  const commercial = gateClaim("mandatory_approval", "own_production", { requirement: "commercial", approver: "provider", trigger: "you sell the app" }, { text: "Selling needs the provider's authorization.", evidence: quoted("selling needs our authorization") });
  const g = build([credential(), testAccess(), openUse(), ownerApproval(), commercial]);
  assert.match(g.verdict.biggestBlocker!.text, /^If you sell the app/);
  assert.equal(g.verdict.sentence.match(/If the organization restricts apps/g)!.length, 1, g.verdict.sentence);
  assert.match(g.verdict.sentence, /If you sell the app: Selling needs the provider's authorization\./);
});

test("with Composio switched off the managed section says Not assessed, even when a scope is already identified", () => {
  const scope = gateClaim("scope_mapping", "any", { capabilityId: "send", scopes: ["mail.send"] }, { text: "Scope mail.send: Send mail.", evidence: quoted("mail.send sends mail") });
  const summary = managedSummary(build([credential(), testAccess(), scope], { capability: "send" }));
  assert.match(summary.headline, /^Not assessed\. Managed OAuth assessment is not enabled in the current release\./);
});

test("the named blocker lists only the answers it depends on", () => {
  const cap = (id: string) => gateClaim("scope_mapping", "any", { capabilityId: id, scopes: [`mail.${id}`] }, { text: `Scope mail.${id}: ${id} mail.`, evidence: quoted(`mail.${id}`) });
  const approval = gateClaim("mandatory_approval", "own_production", { requirement: "v", approver: "provider" }, { text: "Public apps must be verified.", evidence: quoted("public apps must be verified"), ...when({ audience: ["public"] }) });
  const g = build([credential(), testAccess(), cap("send"), cap("read"), approval]);
  assert.equal(g.verdict.biggestBlocker!.text, "For The public: Public apps must be verified.");
});

test("a condition that lies beside one answer's route is stated there without changing that verdict", () => {
  const claims = [credential(), testAccess(), openUse(), ownerApproval({ asideFor: ["developer"] }), gateClaim("scope_mapping", "any", { capabilityId: "read", scopes: ["r"] }, { text: "Scope r: read.", evidence: quoted("r reads") })];
  const own = build(claims, { audience: "developer" });
  assert.deepEqual(verdicts(own), ["self_service", "self_service"]);
  assert.match(own.verdict.sentence, /That assumes the following does not apply to your app\. If the organization restricts apps/, "the Self-service result says what it assumes");
  assert.equal(own.verdict.sentence.match(/If the organization restricts apps/g)!.length, 1, own.verdict.sentence);
  assert.match(own.verdict.nextAction.text, /If the organization restricts apps/);
  assert.match(own.verdict.biggestBlocker!.text, /^If the organization restricts apps/);
  assert.equal(whoHasToSayYes(own)[0]!.who, "Your customer's administrator");
  assert.deepEqual(verdicts(build(claims, { audience: "organization" })), ["conditional", "conditional"]);
  assert.deepEqual(verdicts(build(claims)), ["conditional", "conditional"], "with no audience chosen the condition stays open");
});

test("a claim identical to one already judged keeps that judgement; only changed claims are checked again", async () => {
  const passAll = () => new FakeLlm((c) => reply({ text: JSON.stringify({ results: [...c.user.matchAll(/^CLAIM (C-[0-9a-f]{8})/gm)].map((m) => ({ claimId: m[1]!, textSupported: "yes", structureSupported: "yes", applicability: "ok", dates: "ok" })), pairs: [] }) }));
  const authored = (second: string): Candidate[] => [
    { key: "reg", field: "registration", topic: "registration_path", text: "Developers create an application in the console.", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.register }], origin: "authored" },
    { key: "free", field: "cost", topic: "descriptive", text: second, evidence: [{ kind: "source", sourceId: SRC.official, quote: T.free }], origin: "authored" },
  ];
  const first = await buildLedger(makePacket(), { llm: passAll(), evaluationDate: "2026-12-08", authored: authored("Registration is free.") });
  const again = passAll();
  const second = await buildLedger(makePacket(), { llm: again, evaluationDate: "2026-12-08", authored: authored("Registration and API use are free."), previous: first });
  assert.equal(again.calls.length, 1);
  assert.equal([...again.calls[0]!.user.matchAll(/^CLAIM /gm)].length, 1, "only the changed claim is sent");
  const reg = second.claims.find((c) => c.key === "reg")!;
  assert.equal(reg.validation.outcome, "validated");
  assert.ok(reg.validation.reasons.includes("semantic:judged_in_earlier_check"));
  const none = passAll();
  await buildLedger(makePacket(), { llm: none, evaluationDate: "2026-12-08", authored: authored("Registration and API use are free."), previous: second });
  assert.equal(none.calls.length, 0, "nothing changed, nothing is checked");
  const changedPage = await buildLedger(makePacket({ sources: [mkSource(SRC.official, `${T.register} ${T.free} The page changed.`)] }), { llm: passAll(), evaluationDate: "2026-12-08", authored: authored("Registration and API use are free."), previous: second });
  assert.ok(!changedPage.claims.find((c) => c.key === "reg")!.validation.reasons.includes("semantic:judged_in_earlier_check"), "a changed page is judged afresh");
});
