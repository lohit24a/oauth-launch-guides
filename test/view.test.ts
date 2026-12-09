// Phase 4A presentation view-models: every display decision is derived from the existing guide data and checked here,
// because the components are thin and cannot be imported by the Node test runner. Negative controls first: nothing is
// invented (no gate, no duration, no completed step), unknown stays unknown, and unanswered stays unanswered.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildGuide } from "../src/lib/guide/build.ts";
import { productionCurated } from "../src/lib/curated/registry.ts";
import { scenarioUrl, scenarioUrlFor } from "../src/lib/guide/scenarioUrl.ts";
import { approvalRows, audienceWording, displayText, evidenceView, glance, initials, launchPath, managedView, observationOverview, observationRows, officialLink, scenarioSummary, stageTrack, upcomingView, verdictParts } from "../src/lib/guide/view.ts";
import type { Guide } from "../src/lib/guide/types.ts";
import type { Claim } from "../src/lib/evidence/ledger.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { SRC } from "./helpers/packet.ts";

beforeEach(() => resetClaimIds());
const D = "2026-12-09";
const guide = (claims: Claim[], scenario = {}): Guide => { const r = buildGuide(mkLedger(claims), scenario, D); if (r.kind !== "guide") throw new Error("no guide"); return r.guide; };
const at = (quote: string) => [{ kind: "source" as const, sourceId: SRC.official, quote, retrievedAt: "2026-12-08T10:00:00.000Z" }];
const credential = (mechanism: "oauth_app" | "public_client" = "oauth_app") => gateClaim("route_available", "any", { mechanism }, { field: "registration", component: "registration_path", text: mechanism === "oauth_app" ? "Create an app in the console." : "Public clients choose their own client id.", evidence: at("Create an app in the console to receive a client id.") });
const openUse = () => mkClaim({ field: "production", topic: "descriptive", text: "Anyone may build and share apps.", component: "eligibility_gates", componentStatus: "not_applicable", evidence: at("Anyone may build and share applications that use the API.") });
const testAccess = () => mkClaim({ field: "testing", topic: "test_access", text: "You can test with your own account.", component: "test_access", evidence: at("You can test with your own account before any review.") });
const ids = (g: Guide) => launchPath(g).nodes.map((n) => n.id);

// ---------- small helpers ----------
test("initials: a deterministic fallback mark, never a fetched logo", () => {
  assert.equal(initials("Gmail"), "G");
  assert.equal(initials("GitHub OAuth Apps"), "GO");
  assert.equal(initials("  "), "?");
  assert.equal(initials("1Password Connect"), "1C");
});

test("the verdict is split into stage statements and quieter qualifications; every sentence is kept", () => {
  const s = "Gmail (read compose and send): You can test once the documented prerequisites are met. Public launch requires approval.";
  const p = verdictParts(s, "Gmail");
  assert.equal(p.lead, "Gmail (read compose and send): ");
  assert.equal(p.plainLead, false, "a lead that names a capability is shown; a bare application name repeats the title");
  assert.equal(p.lead + p.headline + (p.more.length ? ` ${p.more.join(" ")}` : ""), s);
  const todoist = "Todoist: You can start testing with your own app. The documented route is open for public launch. Documented: Certification isn't required to develop with the Todoist APIs or share the integration with users.";
  const t = verdictParts(todoist, "Todoist");
  assert.equal(t.plainLead, true);
  assert.equal(t.headline, "You can start testing with your own app. The documented route is open for public launch.");
  assert.deepEqual(t.more, ["Documented: Certification isn't required to develop with the Todoist APIs or share the integration with users."]);
  assert.equal(t.lead + t.headline + ` ${t.more.join(" ")}`, todoist);
  // a condition that comes before the launch statement moves after it; no sentence is dropped
  const c = verdictParts("Acme: Testing is possible once the documented prerequisites are met. If a user's admin restricts apps: Access is limited. Public launch requires approval.", "Acme");
  assert.equal(c.headline, "Testing is possible once the documented prerequisites are met. Public launch requires approval.");
  assert.deepEqual(c.more, ["If a user's admin restricts apps: Access is limited."]);
  // text that does not match is never altered
  const other = verdictParts("Something else entirely.", "Gmail");
  assert.deepEqual([other.lead, other.headline, other.more], ["", "Something else entirely.", []]);
  assert.equal(verdictParts("x".repeat(40), "Gmail").size, "md");
  assert.equal(verdictParts("x".repeat(220), "Gmail").size, "sm");
  assert.equal(verdictParts("x".repeat(400), "Gmail").size, "xs");
});

test("scenario addresses keep one fixed parameter order and leave unanswered questions out", () => {
  assert.equal(scenarioUrl("/g/abc", "", "audience", "public"), "/g/abc?audience=public");
  assert.equal(scenarioUrl("/g/abc", "audience=public&capability=x", "data", "server"), "/g/abc?capability=x&audience=public&data=server");
  assert.equal(scenarioUrl("/g/abc", "capability=x", "capability", null), "/g/abc");
  assert.equal(scenarioUrlFor("/g/abc", { data: "server", capability: "x", audience: "" }), "/g/abc?capability=x&data=server");
});

// ---------- R3: audience-aware wording ----------
test("R3: organization and developer scenarios never read as public launch; public, unanswered and other text are untouched", () => {
  const reason = "no official statement about who may use your app publicly or whether review applies";
  const action = "Before public launch, confirm with Acme: whether a condition applies.";
  assert.match(audienceWording(reason, "organization"), /who may use your app within your organization or whether review applies/);
  assert.match(audienceWording(reason, "developer"), /who may use your app as you and your testers or whether review applies/);
  assert.equal(audienceWording(action, "organization"), "Before launch to your organization, confirm with Acme: whether a condition applies.");
  assert.equal(audienceWording(action, "developer"), "Before use by you and your testers, confirm with Acme: whether a condition applies.");
  for (const aud of ["public", undefined]) { assert.equal(audienceWording(reason, aud), reason); assert.equal(audienceWording(action, aud), action); }
  const untouched = "Public launch requires approval from the provider.";
  assert.equal(audienceWording(untouched, "organization"), untouched, "text outside the closed list is never rewritten");
  assert.doesNotMatch(audienceWording(`${reason}. ${action}`, "organization"), /public/i);
});

// ---------- timing ----------
test("stage timing: unknown stays unknown, known stays a range, a limit is an upper bound, nothing is zero or a total", () => {
  const none = stageTrack(guide([]).timelines.production_ready);
  assert.deepEqual([none.hands.state, none.wait.state], ["unknown", "unknown"]);
  assert.doesNotMatch(`${none.hands.text} ${none.wait.text}`, /\b(0|none|instant)\b/i);
  const known = stageTrack(guide([gateClaim("effort_time", "own_production", { stage: "production_ready", total: true, range: { min: 2, max: 2, unit: "hours" } }, { field: "time" }), gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { max: 6, unit: "weeks" } }, { field: "time" })]).timelines.production_ready);
  assert.deepEqual([known.hands.state, known.hands.text, known.wait.state, known.wait.text], ["known", "2 hours", "known", "up to 6 weeks"]);
  const na = stageTrack(guide([gateClaim("route_unavailable", "own_production")]).timelines.production_ready);
  assert.deepEqual([na.hands.state, na.wait.state], ["not_applicable", "not_applicable"]);
});

test("R1 glance: timing for both stages and the approval owners, audience-aware, never bare", () => {
  const g = guide([credential(), gateClaim("mandatory_approval", "own_production", { approver: "provider" }), gateClaim("mandatory_approval", "own_production", { approver: "customer_admin", trigger: "the customer restricts third-party apps" })], { audience: "organization" });
  const a = glance(g);
  assert.deepEqual(a.stages.map((s) => s.label), ["Testing", "Launch to your organization"]);
  assert.ok(a.stages.every((s) => s.hands.state === "unknown" && s.wait.state === "unknown"));
  assert.deepEqual(a.owners.map((o) => o.who), ["The provider (review or approval)", "Your customer's administrator"]);
  assert.equal(a.owners[1]!.when, "only if the customer restricts third-party apps");
  const nothing = glance(guide([]));
  assert.equal(nothing.owners.length, 0);
  assert.match(nothing.ownersText, /No approval requirement has been established\. That is not proof that none exists\./);
  const consentOnly = glance(guide([gateClaim("mandatory_approval", "own_production", { approver: "end_user" })]));
  assert.equal(consentOnly.owners.length, 0, "ordinary consent is not a formal approval");
  assert.match(consentOnly.ownersText, /ordinary .*consent/i);
});

// ---------- approvals ----------
test("approval rows keep owners, kinds and strengths apart; consent and prerequisites are never formal approvals", () => {
  const g = guide([
    gateClaim("mandatory_approval", "own_production", { approver: "provider" }),
    gateClaim("security_assessment", "own_production", { approver: "provider", trigger: "you request restricted scopes" }),
    gateClaim("mandatory_approval", "own_production", { approver: "end_user" }),
    gateClaim("prerequisite", "own_production", { requirement: "privacy_policy" }, { text: "You need a privacy policy." }),
    gateClaim("mandatory_approval", "own_production", { approver: "provider", optional: true, requirement: "marketplace_listing" }, { text: "A marketplace listing is optional." }),
  ]);
  const r = approvalRows(g);
  assert.deepEqual(r.formal.map((x) => [x.kind, x.strength]), [["provider", "required"], ["security", "conditional"]]);
  assert.deepEqual(r.consent.map((x) => x.kind), ["consent"]);
  assert.deepEqual(r.prerequisites.map((x) => x.kind), ["prerequisite"]);
  assert.deepEqual(r.optional.map((x) => x.strength), ["optional"]);
  assert.ok([...r.formal, ...r.consent, ...r.prerequisites, ...r.optional].every((x) => x.claimIds.length > 0));
});

// ---------- R2: the adaptive launch path ----------
const gateAt = (g: Guide, id: "test" | "launch") => launchPath(g).nodes.find((n) => n.id === id)!.gate;

test("R2: no gate is invented when nothing is established or unresolved; a source's 'no approval needed' is a note, not a gate", () => {
  const g = guide([credential("public_client"), openUse(), testAccess(), gateClaim("no_approval_required", "any")]);
  assert.deepEqual(ids(g), ["credentials", "test", "launch"]);
  const p = launchPath(g);
  assert.equal(p.nodes[0]!.state, "established");
  assert.match(p.nodes[0]!.title, /No registration needed/);
  assert.ok(p.nodes.every((n) => !n.gate), "no gate on any stage");
  assert.ok(p.notes.some((n) => /No approval stated as needed/.test(n.text)) && p.notes.every((n) => n.claimIds.length > 0));
});

test("R2: no solid credentials tile without a validated credential; an empty guide keeps its gaps visibly uncertain", () => {
  const p = launchPath(guide([]));
  assert.deepEqual(p.nodes.map((n) => [n.id, n.state]), [["credentials", "not_established"], ["test", "not_established"], ["launch", "not_established"]]);
  assert.ok(p.nodes.filter((n) => n.id !== "credentials").every((n) => n.gate?.state === "not_established" && n.gate.owners.length === 0));
  assert.ok(p.nodes.every((n) => n.state !== "established"));
});

test("R2: each gate sits at the stage it applies to, never as a step between stages", () => {
  const launchOnly = guide([credential(), gateClaim("mandatory_approval", "own_production", { approver: "provider" })]);
  assert.deepEqual(ids(launchOnly), ["credentials", "test", "launch"], "a gate is not a tile on the line");
  const l = gateAt(launchOnly, "launch")!;
  assert.equal(l.state, "gated");
  assert.match(l.owners.join(), /provider/i);
  assert.notEqual(gateAt(launchOnly, "test")?.state, "gated", "a launch approval is not drawn at testing");

  const testOnly = guide([credential(), gateClaim("mandatory_approval", "own_test", { approver: "provider" })]);
  assert.equal(gateAt(testOnly, "test")?.state, "gated");
  assert.notEqual(gateAt(testOnly, "launch")?.state, "gated", "a testing approval is not drawn at launch");

  const split = guide([credential(), gateClaim("mandatory_approval", "own_test", { approver: "customer_admin" }), gateClaim("mandatory_approval", "own_production", { approver: "provider" })]);
  assert.match(gateAt(split, "test")!.owners.join(), /administrator/i);
  assert.doesNotMatch(gateAt(split, "test")!.owners.join(), /provider/i);
  assert.match(gateAt(split, "launch")!.owners.join(), /provider/i);

  const everywhere = guide([credential(), gateClaim("mandatory_approval", "any", { approver: "provider" })]);
  assert.equal(gateAt(everywhere, "test")?.state, "gated");
  assert.equal(gateAt(everywhere, "launch")?.state, "gated");
});

test("R2: conditional approval and restriction are shown as themselves", () => {
  const cond = gateAt(guide([credential(), gateClaim("mandatory_approval", "own_production", { approver: "provider", trigger: "you exceed 50 users" })]), "launch")!;
  assert.equal(cond.state, "conditions");
  assert.match(cond.owners.join(), /only if you exceed 50 users/i);
  const restricted = gateAt(guide([credential(), gateClaim("restricted_access", "own_production", { requirement: "partners_only" }, { text: "Only partners may use this route." })]), "launch")!;
  assert.equal(restricted.state, "restricted");
});

test("R2: optional gates never sit on the path; a route that is not supported ends it", () => {
  const optional = launchPath(guide([credential(), openUse(), testAccess(), gateClaim("mandatory_approval", "own_production", { approver: "provider", optional: true, requirement: "marketplace_listing" }, { text: "A marketplace listing is optional." })]));
  assert.ok(!optional.nodes.some((n) => n.gate?.state === "gated"));
  assert.equal(optional.optional.length, 1);
  const unsupported = launchPath(guide([credential(), gateClaim("route_unavailable", "own_production")]));
  assert.equal(unsupported.nodes.find((n) => n.id === "launch")!.state, "not_supported");
  assert.equal(unsupported.ended, true);
});

test("R2: the launch tile uses the selected audience's words, never 'public' for an organization", () => {
  const org = launchPath(guide([credential()], { audience: "organization" })).nodes.find((n) => n.id === "launch")!;
  assert.equal(org.title, "Launch to your organization");
  const dev = launchPath(guide([credential()], { audience: "developer" })).nodes.find((n) => n.id === "launch")!;
  assert.equal(dev.title, "Use by you and your testers");
  assert.equal(launchPath(guide([credential()])).nodes.find((n) => n.id === "launch")!.title, "Public launch");
});

// ---------- the real reviewed guides ----------
const reviewed = () => productionCurated().list().map((c) => ({ slug: c.slug, ledger: c.ledger, date: c.evaluationDate }));

test("every supported scenario of every reviewed guide builds every view model, with audience-correct wording", () => {
  const list = reviewed();
  assert.ok(list.length >= 3);
  let built = 0;
  for (const c of list) {
    const base = buildGuide(c.ledger, {}, c.date, { mode: "curated", reviewed: true });
    assert.equal(base.kind, "guide");
    if (base.kind !== "guide") continue;
    const caps = base.guide.questions.find((q) => q.id === "capability")?.options.map((o) => o.id) ?? [undefined];
    const auds = base.guide.questions.find((q) => q.id === "audience")?.options.map((o) => o.id) ?? [undefined];
    for (const capability of [undefined, ...caps]) for (const audience of [undefined, ...auds]) {
      const r = buildGuide(c.ledger, { ...(capability ? { capability } : {}), ...(audience ? { audience } : {}) }, c.date, { mode: "curated", reviewed: true });
      if (r.kind !== "guide") continue;
      built++;
      const g = r.guide;
      const p = launchPath(g);
      assert.ok(p.nodes.length >= 2 && p.nodes.length <= 3, `${c.slug} ${capability} ${audience}: ${ids(g).join()}`);
      glance(g); approvalRows(g); scenarioSummary(g); managedView(g); observationRows(g); observationOverview(g); upcomingView(g, D);
      const parts = verdictParts(g.verdict.sentence, g.identity.canonicalName);
      assert.equal([parts.lead, parts.headline, ...parts.more].join(" ").replace(/\s+/g, " ").length >= g.verdict.sentence.replace(/\s+/g, " ").length - 1, true, "no sentence is lost");
      if (audience === "organization" || audience === "developer") {
        const all = [glance(g).ownersText, ...p.nodes.flatMap((n) => [n.title, audienceWording(n.detail, audience), ...(n.gate ? [n.gate.title, audienceWording(n.gate.detail ?? "", audience), ...n.gate.owners] : [])]), audienceWording(g.verdict.nextAction.text, audience)].join(" ");
        assert.doesNotMatch(all, /public launch|use your app publicly/i, `${c.slug} ${capability} ${audience}`);
      }
    }
  }
  assert.ok(built >= 20, `${built} scenarios built`);
});

test("a reviewed guide whose answers decide the outcome shows the launch gate as depending on them, not as a decided one", () => {
  const gmail = reviewed().find((c) => c.slug === "gmail")!;
  const r = buildGuide(gmail.ledger, {}, gmail.date, { mode: "curated", reviewed: true });
  if (r.kind !== "guide") throw new Error("no guide");
  assert.ok(r.guide.byAnswer?.length);
  assert.equal(launchPath(r.guide).nodes.find((n) => n.id === "launch")!.gate?.state, "depends");
});

test("heads-up: ordered by the real date, formatted from the ISO value, with a note when the date has passed", () => {
  const base = guide([]);
  const g: Guide = { ...base, upcomingPolicy: [
    { claimId: "C-00000002", text: "Later change.", effectiveAt: "2027-03-03", nextAction: "Plan for it." },
    { claimId: "C-00000001", text: "Earlier change.", effectiveAt: "2026-12-01", nextAction: "Check it." },
    { claimId: "C-00000003", text: "Month only.", effectiveAt: "January 2027", appliesTo: "new apps", nextAction: "Review." },
  ] };
  const u = upcomingView(g, "2026-12-09");
  assert.deepEqual(u.map((x) => x.claimId), ["C-00000001", "C-00000003", "C-00000002"]);
  assert.deepEqual(u.map((x) => x.dateText), ["December 1, 2026", "January 2027", "March 3, 2027"]);
  assert.deepEqual(u.map((x) => x.passed), [true, false, false]);
  assert.deepEqual(upcomingView(base, D), [], "no section when none is established");
});

// ---------- scenario ----------
test("scenario summary: unanswered stays null, single choice, every option kept, long lists collapse without dropping any", () => {
  const gmail = reviewed().find((c) => c.slug === "gmail")!;
  const r = buildGuide(gmail.ledger, {}, gmail.date, { mode: "curated", reviewed: true });
  if (r.kind !== "guide") throw new Error("no guide");
  const s = scenarioSummary(r.guide);
  assert.ok(s.questions.length >= 2);
  assert.ok(s.questions.every((q) => q.selectedId === null && q.selectedLabel === null));
  const q0 = r.guide.questions[0]!;
  const answered = buildGuide(gmail.ledger, { [q0.id]: q0.options[0]!.id }, gmail.date, { mode: "curated", reviewed: true });
  if (answered.kind !== "guide") throw new Error("no guide");
  const s2 = scenarioSummary(answered.guide);
  const first = s2.questions.find((q) => q.id === q0.id)!;
  assert.equal(first.selectedId, q0.options[0]!.id);
  assert.equal(first.selectedLabel, q0.options[0]!.label);
  assert.equal(first.options.length, q0.options.length);
  assert.equal(first.collapsed, false);
  const many: Guide = { ...r.guide, questions: [{ id: "capability", prompt: "What does your agent need to do?", reason: "r", options: Array.from({ length: 24 }, (_, i) => ({ id: `c${i}`, label: `Capability ${i}`, claimIds: [] })) }] };
  const big = scenarioSummary(many).questions[0]!;
  assert.equal(big.collapsed, true);
  assert.equal(big.options.length, 24);
});

// ---------- managed OAuth ----------
test("managed: an unassessed lookup is never shown as covered or as not covered", () => {
  const m = managedView(guide([]));
  assert.match(m.headline, /not assessed/i);
  assert.equal(m.checks.length, 3);
  assert.ok(m.checks.every((c) => c.state === "not_assessed"));
  assert.equal(m.distinctions.length, 6);
  assert.ok(m.distinctions.every((d) => d.state === "not_assessed"));
});

// ---------- evidence ----------
test("evidence view: exact quote, https source link, label and validation state; nothing generated", () => {
  const c = mkClaim({ field: "production", text: "A review is required.", label: "Sourced", evidence: at("A mandatory review precedes launch.") });
  const g: Guide = { ...guide([c]) };
  const refs = [{ id: SRC.official, url: "https://docs.example.com/oauth", class: "official" as const }, { id: "x", url: "javascript:alert(1)", class: "official" as const }];
  const v = evidenceView(g, refs, c.id)!;
  assert.equal(v.label, "Sourced");
  assert.equal(v.validated, true);
  const q = v.items[0]!;
  assert.equal(q.kind, "quote");
  if (q.kind === "quote") { assert.equal(q.quote, "A mandatory review precedes launch."); assert.equal(q.url, "https://docs.example.com/oauth"); assert.equal(q.retrieved, "2026-12-08"); }
  assert.equal(evidenceView(g, refs, "C-ffffffff"), null);
  const link = officialLink(g, refs, [c.id]);
  assert.deepEqual(link, { href: "https://docs.example.com/oauth", label: "docs.example.com/oauth" });
  assert.equal(officialLink(g, [{ id: SRC.official, url: "https://third.example/x", class: "third-party" as const }], [c.id]), null, "only an official source is offered as the official link");
  assert.equal(officialLink(g, [{ id: SRC.official, url: "http://docs.example.com/oauth", class: "official" as const }], [c.id]), null, "never an http link");
});

test("reviewed Gmail: the path and the owners agree with the engine's own sentence, per answer", () => {
  const gmail = reviewed().find((c) => c.slug === "gmail")!;
  const build = (s: Record<string, string>) => { const r = buildGuide(gmail.ledger, s, gmail.date, { mode: "curated", reviewed: true }); if (r.kind !== "guide") throw new Error("no guide"); return r.guide; };
  const open = build({});
  assert.match(open.verdict.sentence, /Testing: possible with conditions/);
  assert.equal(launchPath(open).nodes.find((n) => n.id === "test")!.state, "conditions", "testing is not shown as unknown when the sentence says it is possible with conditions");
  const owners = glance(open).owners.map((o) => o.who);
  assert.ok(owners.includes("Your customer's administrator"), "a restriction set by a customer's administrator is the administrator's, not the provider's");
  const pub = build({ audience: "public" });
  assert.match(pub.verdict.sentence, /Public launch: approval required/);
  const launch = launchPath(pub).nodes.find((n) => n.id === "launch")!;
  assert.equal(launch.state, "gated");
  assert.equal(launch.gate?.state, "gated");
  assert.ok(launch.gate!.owners.some((o) => /provider/i.test(o)));
});

test("heads-up: dates written as the sources write them (\"April 1, 2027\") sort by the real date, not by month name or arrival order", () => {
  const g: Guide = { ...guide([]), upcomingPolicy: [
    { claimId: "C-0000000a", text: "April change.", effectiveAt: "April 1, 2027", nextAction: "a" },
    { claimId: "C-0000000b", text: "February change.", effectiveAt: "February 1, 2027", nextAction: "b" },
    { claimId: "C-0000000c", text: "March change.", effectiveAt: "March 2027", nextAction: "c" },
    { claimId: "C-0000000d", text: "Undated.", effectiveAt: "when announced", nextAction: "d" },
  ] };
  const u = upcomingView(g, "2027-03-15");
  assert.deepEqual(u.map((x) => x.claimId), ["C-0000000b", "C-0000000c", "C-0000000a", "C-0000000d"]);
  assert.deepEqual(u.map((x) => x.dateText), ["February 1, 2027", "March 2027", "April 1, 2027", "when announced"]);
  assert.deepEqual(u.map((x) => x.passed), [true, false, false, false], "a month-only date has not passed until the month has");
});

test("an empty quotation in a stored 'Not verified' line is shown as what it is; a real quotation is never changed", () => {
  assert.equal(displayText('Register your app: X. Not verified: "." Check https://example.com/a or ask Acme.', "public"), "Register your app: X. A statement was found but is not in the saved record, so it could not be verified. Check https://example.com/a or ask Acme.");
  const real = 'Not verified: "The redirect_uri must match." Check https://example.com/a or ask Acme.';
  assert.equal(displayText(real, "public"), real);
  assert.equal(displayText('Before public launch, confirm with Acme: x.', "organization"), "Before launch to your organization, confirm with Acme: x.");
});

// ---------- refinement pass: full capability text, compact managed state, observation overview ----------
test("a long capability choice is read in full: a clamped label is replaced by the provider's description, every option kept", () => {
  const long = "Read, compose, send, delete and permanently remove every message, draft, label and thread in the mailbox of the signed-in user";
  const cap = (id: string, scope: string, text: string) => gateClaim("scope_mapping", "any", { capabilityId: id, scopes: [scope] }, { field: "capabilities", component: "scope_mappings", text: `Scope ${scope}: ${text}` });
  const g = guide([credential(), cap("full_access", "mail:full", long), cap("read_only", "mail:read", "Read mail")]);
  const q = scenarioSummary(g).questions.find((x) => x.id === "capability");
  assert.ok(q, "a capability question is offered");
  const o = q!.options.find((x) => x.id === "full_access")!;
  assert.ok(o.label.endsWith("…") && o.label.length <= 80, "the engine clamps the label");
  assert.equal(o.full, long, "the full description is available");
  assert.deepEqual(o.scopes, ["mail:full"]);
  assert.equal(q!.list, true, "long options are listed one per line, not squeezed into chips");
  assert.equal(q!.options.length, 2);
  const short = scenarioSummary(guide([credential(), cap("a", "a:read", "Read"), cap("b", "b:read", "Write")])).questions.find((x) => x.id === "capability")!;
  assert.equal(short.list, false);
});

test("managed: each check has a short name and keeps its full question", () => {
  const m = managedView(guide([]));
  assert.deepEqual(m.checks.map((c) => c.short), ["Actions and triggers", "Operational limits", "Who holds the tokens"]);
  assert.ok(m.checks.every((c) => c.question.length > c.short.length && c.question.endsWith("?")));
});

test("the observation overview counts attempts and keeps every observation", () => {
  const gmail = reviewed().find((c) => c.slug === "gmail")!;
  const r = buildGuide(gmail.ledger, {}, gmail.date, { mode: "curated", reviewed: true });
  if (r.kind !== "guide") throw new Error("no guide");
  const o = observationOverview(r.guide);
  const rows = observationRows(r.guide);
  assert.equal(o.code, r.guide.observations.code.length);
  assert.equal(o.human, r.guide.observations.human.length);
  assert.equal(rows.length, o.code + o.human, "one row per observation");
  assert.match(o.line, /safe request/);
  const human = rows.find((x) => x.who === "human");
  if (human && human.who === "human") assert.equal(human.confirmed + human.described, human.statements.length, "every statement is confirmed or described");
  assert.equal(observationOverview(guide([])).line, "No attempt was recorded for this application");
});
