// Phase 3C: evidence is not lost between research rounds, at the output limit or at the claim limit.
// Scripted model replies and synthetic pages: these prove the code's handling, not how accurately a live model judges.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MODEL } from "../src/lib/claude/model.ts";
import { assessFields, evaluateField, mergeField, type ModelFieldOut } from "../src/lib/research/assess.ts";
import { roundTargets } from "../src/lib/research/run.ts";
import { buildLedger } from "../src/lib/evidence/build.ts";
import { buildNormalizationInput, normalizePacket } from "../src/lib/evidence/normalize.ts";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import type { Claim } from "../src/lib/evidence/ledger.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { RUN_PLAN, STAGE_DEFAULTS, continuationLimits, defaultLimits } from "../src/lib/research/limits.ts";
import { rankLinks } from "../src/lib/research/discovery.ts";
import { BudgetGuard } from "../src/lib/claude/budgetGuard.ts";
import { PaidClient } from "../src/lib/claude/client.ts";
import { GovernedLlm } from "../src/lib/claude/port.ts";
import { RunGovernor } from "../src/lib/net/governor.ts";
import { FIELD_IDS, type FieldAssessment, type FieldId, type Identity, type PacketSource } from "../src/lib/research/types.ts";
import { FakeLlm, cite, reply } from "./helpers/llm.ts";
import { asCited, gate, ledgerModel, mc, standardClaims } from "./helpers/model.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { SRC, T, makePacket, mkSource, unresolvedField } from "./helpers/packet.ts";

beforeEach(() => resetClaimIds());

const TEXT = "You must configure a redirect URL before the first request. Apps are limited to 100 users until approved.";
const ctx = { sources: new Map([["src_a", TEXT]]), observationIds: new Set<string>() };
const finding = (id: string, quote: string, over: Record<string, unknown> = {}) => ({ id, text: `Statement ${id}.`, evidence: { kind: "source" as const, sourceId: "src_a", quote }, ...over });
const assessed = (findings: ModelFieldOut["findings"], components: ModelFieldOut["components"] = []) => evaluateField("production", { field: "production", components, findings }, ctx);
const REDIRECT = "You must configure a redirect URL";
const CAP = "Apps are limited to 100 users until approved.";
const cutOff = (): FieldAssessment => ({ ...unresolvedField("production", "assessment_unavailable:truncated_output"), checked: false });

// ---- findings from every round ----
test("a later round never discards an earlier finding, and its own findings are kept", () => {
  const first = assessed([finding("f1", REDIRECT)], [{ id: "mandatory_approval", status: "satisfied", findingIds: ["f1"] }]);
  const later = assessed([finding("f1", CAP)], [{ id: "connection_user_caps", status: "satisfied", findingIds: ["f1"] }, { id: "paid_tiers", status: "missing", findingIds: [] }]);
  const m = mergeField(first, later);
  assert.deepEqual(m.findings.map((f) => (f.evidence as { quote: string }).quote), [REDIRECT, CAP]);
  assert.equal(new Set(m.findings.map((f) => f.id)).size, 2, "ids stay unique");
  const caps = m.components.find((c) => c.id === "connection_user_caps")!;
  assert.equal(caps.status, "satisfied");
  assert.equal(m.findings.find((f) => f.id === caps.findingIds[0])!.text, "Statement f1.");
  assert.equal((m.findings.find((f) => f.id === caps.findingIds[0])!.evidence as { quote: string }).quote, CAP, "the component points at its own finding");
  assert.equal(m.components.find((c) => c.id === "mandatory_approval")!.status, "satisfied");
});

test("only equivalent findings are merged: different conditions or statements on one passage both stay", () => {
  const a = assessed([finding("f1", CAP, { appliesTo: "public apps" })]);
  assert.equal(mergeField(a, assessed([{ ...finding("x", CAP, { appliesTo: "public apps" }), text: "Statement f1." }])).findings.length, 1);
  assert.equal(mergeField(a, assessed([{ ...finding("x", CAP, { appliesTo: "internal apps" }), text: "Statement f1." }])).findings.length, 2);
  assert.equal(mergeField(a, assessed([{ ...finding("f1", CAP, { appliesTo: "public apps" }), text: "Approval lifts no cap." }])).findings.length, 2);
});

test("a later attempt that was cut off stays visible despite earlier findings; a later success clears it", () => {
  const first = assessed([finding("f1", REDIRECT)]);
  const m = mergeField(first, cutOff());
  assert.equal(m.findings.length, 1);
  assert.equal(m.gap?.reason, "assessment_unavailable:truncated_output");
  assert.notEqual(m.status, "supported");
  const again = mergeField(m, assessed([finding("f2", CAP)]));
  assert.equal(again.findings.length, 2);
  assert.doesNotMatch(again.gap?.reason ?? "", /assessment_unavailable/);
});

test("an incompletely assessed registration field blocks a positive verdict even when its components are covered", async () => {
  const q = (quote: string) => [{ kind: "source", sourceId: SRC.official, quote }];
  const claims = [
    mc({ key: "reg", field: "registration", topic: "gate", text: "Create an application in the developer console.", evidence: q(T.register), gate: gate({ kind: "route_available", route: "any", mechanism: "oauth_app" }), component: "registration_path" }),
    mc({ key: "alt", field: "registration", topic: "descriptive", text: "Public clients use PKCE.", evidence: q(T.pkce), component: "alternative_mechanisms" }),
    mc({ key: "ex", field: "production", topic: "gate", text: "Test mode needs no review.", evidence: q(T.noReview), gate: gate({ kind: "no_approval_required", route: "any" }) }),
  ];
  const verdicts = async (reason?: string) => {
    const packet = makePacket();
    if (reason) packet.fields = packet.fields.map((f) => (f.field === "registration" ? { ...f, gap: { reason, detail: "A later attempt did not complete." } } : f));
    const g = buildGuide(await buildLedger(packet, { llm: ledgerModel({ claims }), evaluationDate: "2026-12-08" }), {}, "2026-12-08");
    if (g.kind !== "guide") throw new Error("no guide");
    return g.guide.routes.slice(0, 2).map((r) => r.verdict);
  };
  assert.deepEqual(await verdicts(), ["self_service", "self_service"]);
  assert.deepEqual(await verdicts("assessment_unavailable:truncated_output"), ["unknown", "unknown"]);
});

// ---- cut-off replies ----
test("assessment asks for no empty date fields and has room for its reply", async () => {
  const identity = { status: "resolved", input: { raw: "X", kind: "name" }, officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;
  const official = [{ id: "src_a", finalUrl: "https://x.test/a", httpStatus: 200, text: TEXT, classification: { class: "official", basis: "verified_apex" } } as unknown as PacketSource];
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({ fields: [] }) }));
  await assessFields({ identity, sources: official, observations: [], fields: ["production"] }, llm);
  const call = llm.calls[0]!;
  const required = (call.jsonSchema as { properties: { fields: { items: { properties: { findings: { items: { required: string[] } } } } } } }).properties.fields.items.properties.findings.items.required;
  // strict structured output needs every key listed; the date fields stay optional in meaning: null, never an invented date
  assert.deepEqual(required, ["id", "text", "evidence", "publishedAt", "effectiveAt", "appliesTo"]);
  const props = (call.jsonSchema as { properties: { fields: { items: { properties: { findings: { items: { properties: Record<string, { type: unknown }> } } } } } } }).properties.fields.items.properties.findings.items.properties;
  for (const k of ["publishedAt", "effectiveAt", "appliesTo"]) assert.deepEqual(props[k]!.type, ["string", "null"], k);
  assert.doesNotMatch(call.user, /empty string/);
  assert.equal(call.maxTokens, 4500);
  assert.equal(defaultLimits().claude.maxTokens, 10_000, "the reply ceiling, reasoning included: above what any assessment asks plus 4,000");
});

test("a cut-off setup field is the first target of the next round", () => {
  const map = (over: Partial<Record<FieldId, FieldAssessment>>) => new Map<FieldId, FieldAssessment>(FIELD_IDS.map((f) => [f, over[f] ?? unresolvedField(f)]));
  assert.deepEqual(roundTargets(map({})), ["production", "capabilities", "cost"]);
  const cut = (f: FieldId): FieldAssessment => ({ ...unresolvedField(f, "assessment_unavailable:truncated_output"), checked: false });
  assert.deepEqual(roundTargets(map({ testing: cut("testing"), registration: cut("registration") })), ["testing", "registration", "production"]);
  assert.deepEqual(roundTargets(map({ production: { ...unresolvedField("production"), status: "supported" } })), ["capabilities", "cost", "time"]);
});

// ---- the claim limit ----
const QUOTES = [T.review, T.wait, T.eligibility, T.free, T.scopes, T.noReview, T.register, T.partner, T.pkce, T.prereq, T.paid];
const found = (id: string, quote: string) => ({ id, text: `Statement ${id}.`, evidence: { kind: "source" as const, sourceId: SRC.official, quote } });
const withFindings = (over: Partial<Record<FieldId, Array<ReturnType<typeof found>>>>) => {
  const p = makePacket();
  p.fields = p.fields.map((f) => (over[f.field] ? { ...f, findings: over[f.field]! } : f));
  return p;
};
const filler = (n: number) => Array.from({ length: n }, (_, i) => mc({ key: `d${i}`, field: "authentication", text: `Descriptive ${i}.`, evidence: [{ kind: "source", sourceId: SRC.official, quote: T.pkce }] }));
const normalize = async (claims: unknown[], packet = makePacket()) => normalizePacket(packet, contextFromPacket(packet, [], "2026-12-08"), new FakeLlm((c) => reply({ text: JSON.stringify({ claims: asCited(c.user, claims) }) })), { timeoutMs: 1000 });

test("every decision claim beyond the limit is recorded with what it asserted, not only requirements", async () => {
  const q = (quote: string) => [{ kind: "source", sourceId: SRC.official, quote }];
  const requirements = Array.from({ length: 14 }, (_, i) => mc({ key: `r${i}`, topic: "gate", text: `Requirement ${i}.`, evidence: q(T.prereq), gate: gate({ kind: "prerequisite", route: "any", requirement: `req_${i}` }) }));
  const r = await normalize([
    ...requirements,
    mc({ key: "free", topic: "gate", text: "No review in test mode.", evidence: q(T.noReview), gate: gate({ kind: "no_approval_required", route: "own_test" }) }),
    mc({ key: "wait", field: "time", topic: "timeline", text: "5 to 10 business days.", evidence: q(T.wait), gate: gate({ kind: "wait_time", route: "own_production", stage: "production_ready", total: true, rangeMin: 5, rangeMax: 10, rangeUnit: "business_days" }) }),
    mc({ key: "only", text: "Applies to partners.", evidence: q(T.partner), appliesTo: "partners" }),
    mc({ key: "plain" }),
  ]);
  assert.equal(r.candidates.length, 14);
  assert.deepEqual(r.modelRejections.map((x) => [x.key, x.critical, x.reasons[0], x.gate?.kind ?? x.conditions?.appliesTo]), [
    ["free", true, "claim_limit", "no_approval_required"], ["wait", true, "claim_limit", "wait_time"], ["only", true, "claim_limit", "partners"],
  ]);
});

test("access and credential statements are chosen before descriptive claims", async () => {
  const r = await normalize([...filler(14), mc({ key: "open", text: "Anyone may use it.", component: "eligibility_gates", componentStatus: "not_applicable", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.eligibility }] })]);
  assert.ok((r.candidates as Array<{ key: string }>).some((c) => c.key === "open"));
});

test("setup findings the model could not fit are recorded; below the limit its judgement stands", async () => {
  const packet = withFindings({ testing: [found("t1", T.noReview)], registration: [found("g1", T.register)], production: [found("p1", T.pkce)] });
  assert.deepEqual((await normalize(filler(14), packet)).unprocessed, ["testing", "registration"], "p1's passage did become a claim");
  assert.deepEqual((await normalize(filler(3), packet)).unprocessed, []);
});

test("findings quoting the same text are sent once; setup and approval findings come first, identity is not sent, none is left unsent", async () => {
  const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => found(`${prefix}${i}`, QUOTES[i % QUOTES.length]!));
  const packet = withFindings({ application_identity: many("id", 2), authentication: many("a", 3), production: many("p", 20), testing: many("t", 8), registration: many("g", 3) });
  const input = buildNormalizationInput(packet, contextFromPacket(packet, [], "2026-12-08"));
  assert.doesNotMatch(input.user, /FINDING id0 /);
  assert.ok(input.user.indexOf("FINDING p0 ") < input.user.indexOf("FINDING t0 "));
  for (const id of ["a0", "a2", "p0", "p19", "t7", "g2"]) assert.ok(input.user.includes(`FINDING ${id} `), id);
  assert.ok(!/^FINDING t0 /m.test(input.user) && input.user.includes("(FINDING t0 field=testing"), "t0 quotes the same text as p0, so it is listed with p0, not sent twice");
  assert.deepEqual((await normalize([], packet)).unprocessed, []);
});

test("a finding that could not be processed blocks a positive verdict on its route", async () => {
  const q = (quote: string) => [{ kind: "source", sourceId: SRC.official, quote }];
  const claims = [
    mc({ key: "reg", field: "registration", topic: "gate", text: "Create an application in the developer console.", evidence: q(T.register), gate: gate({ kind: "route_available", route: "any", mechanism: "oauth_app" }), component: "registration_path" }),
    mc({ key: "ex", field: "production", topic: "gate", text: "Test mode needs no review.", evidence: q(T.noReview), gate: gate({ kind: "no_approval_required", route: "any" }) }),
    ...filler(12),
  ];
  const run = async (packet: ReturnType<typeof makePacket>) => {
    const g = buildGuide(await buildLedger(packet, { llm: ledgerModel({ claims }), evaluationDate: "2026-12-08" }), {}, "2026-12-08");
    if (g.kind !== "guide") throw new Error("no guide");
    return g.guide.routes.slice(0, 2).map((r) => r.verdict);
  };
  assert.deepEqual(await run(makePacket()), ["self_service", "self_service"]);
  assert.deepEqual(await run(withFindings({ production: [found("p1", T.prereq)] })), ["self_service", "unknown"]);
});

// ---- crawl: other products' listings do not use up the per-site limit ----
test("a catalog listing of another product's integration is not crawled; setup and documentation pages are", () => {
  const site = "https://www.acme.test";
  const listings = ["/integrations/apps/acme-chat-app", "/integrations/apps/google-calendar-integration", "/integrations/apps/acme-ai-connector", "/marketplace/some-vendor-app", "/de/integrations/apps/zapier"].map((p) => site + p);
  const wanted = ["/integrations/apps/oauth-review", "/integrations/developer", "/help/integrations/market-your-integration", "/terms-of-service"].map((p) => site + p);
  const docs = ["https://developers.acme.test/integrations/getting-started-with-apps", "https://www.acme.test/docs/integrations/apps"];
  const picked = rankLinks([...listings, ...wanted, ...docs], [], 20);
  assert.deepEqual(listings.filter((l) => picked.includes(l)), []);
  assert.deepEqual([...wanted, ...docs].filter((l) => !picked.includes(l)), []);
});

// ---- support check ----
test("the live support check states its reason before its verdict, with enough thinking and room", async () => {
  const llm = ledgerModel({ claims: standardClaims() });
  await buildLedger(makePacket(), { llm, evaluationDate: "2026-12-08" });
  const call = llm.calls.find((c) => c.purpose === "semantic_check")!;
  assert.equal(call.effort, "high");
  assert.equal(call.maxTokens, 8000);
  const item = (call.jsonSchema as { properties: { results: { items: { required: string[]; properties: Record<string, unknown> } } } }).properties.results.items;
  assert.deepEqual(Object.keys(item.properties).slice(0, 2), ["claimId", "note"]);
  assert.ok(item.required.includes("note"));
  assert.match(call.system, /first write `note`/);
});

test("the larger check fits the validation money and call allowance held back from research", () => {
  assert.deepEqual([STAGE_DEFAULTS.maxTokens, STAGE_DEFAULTS.semanticTimeoutMs], [12_000, 30_000]);
  const guard = new BudgetGuard(RUN_PLAN.ledgerUsd, { maxRequests: RUN_PLAN.ledgerCalls, maxSearchUses: 0, maxFetchUses: 0, maxSonnet: 0, maxPerRequestSearch: 0, maxPerRequestFetch: 0, maxTokensPerRequest: STAGE_DEFAULTS.maxTokens, maxPromptTokens: 60_000 });
  // GPT-6.2 Sol: normalization (24,000 shown characters + prompt, about 14,000 tokens) and the support check (90,000
  // characters + prompt, about 38,000 tokens), each at the 12,000-token reply ceiling, fit the protected $0.40
  assert.ok(RUN_PLAN.ledgerCalls >= 2);
  for (const promptTokens of [14_000, 38_000]) assert.equal(guard.reserve({ model: MODEL, promptTokens, maxTokens: STAGE_DEFAULTS.maxTokens, searchUses: 0, fetchUses: 0, maxContentTokens: 0 }).ok, true, `${promptTokens}`);
});

test("a longer check timeout never moves the request cutoff: it is clipped to the time left", async () => {
  const stage = { ...STAGE_DEFAULTS, cutoffMs: RUN_PLAN.requestCutoffMs - RUN_PLAN.persistMs };
  const gov = new RunGovernor(continuationLimits(defaultLimits(), { elapsedMs: 150_000, claudeCalls: 8 }, stage));
  let given = 0;
  const guard = new BudgetGuard(RUN_PLAN.ledgerUsd, { maxRequests: RUN_PLAN.ledgerCalls, maxSearchUses: 0, maxFetchUses: 0, maxSonnet: 0, maxPerRequestSearch: 0, maxPerRequestFetch: 0, maxTokensPerRequest: STAGE_DEFAULTS.maxTokens, maxPromptTokens: 60_000 });
  const paid = new PaidClient("test-key", guard, undefined, { countTokens: async () => 2000, send: async (_p, ctl) => { given = ctl.timeoutMs ?? 0; return { content: [{ type: "text", text: "{}" }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: "end_turn" }; } });
  await new GovernedLlm(paid, gov).call({ purpose: "semantic_check", system: "s", user: "u", maxTokens: 8000, timeoutMs: STAGE_DEFAULTS.semanticTimeoutMs });
  gov.dispose();
  assert.ok(given > 0 && given <= 15_000, `timeout ${given}`);
});

// ---- found live (Todoist, 2026-12-08) ----
test("an unproven duration for a process shown to be optional or not required cannot hide the verdict", () => {
  const exempt = () => gateClaim("no_approval_required", "any", { requirement: "certification" }, { text: "Certification is not required to share.", evidence: [{ kind: "source", sourceId: SRC.official, quote: "certification is not required to share your integration" }] });
  const credential = () => gateClaim("route_available", "any", { mechanism: "oauth_app" }, { field: "registration", component: "registration_path", text: "Create an app in the console." });
  const rejected = (kind: "wait_time" | "mandatory_approval", requirement: string) => ({ key: "r", field: "time" as const, text: "Unproven.", critical: true, layer: 5, reasons: ["semantic:structure_partial"], gate: { route: "any" as const, kind, requirement } });
  const verdicts = (r: ReturnType<typeof rejected>) => {
    const g = buildGuide(mkLedger([credential(), exempt()], { rejected: [r] }), {}, "2026-12-08");
    if (g.kind !== "guide") throw new Error("no guide");
    return g.guide.routes.slice(0, 2).map((x) => x.verdict);
  };
  assert.deepEqual(verdicts(rejected("wait_time", "certification")), ["self_service", "self_service"]);
  assert.deepEqual(verdicts(rejected("wait_time", "app_review")), ["unknown", "unknown"], "a duration of an unaccounted review may mean one exists");
  assert.deepEqual(verdicts(rejected("mandatory_approval", "certification")), ["unknown", "unknown"], "an unproven requirement still counts");
});

// ---- found live (Lichess, 2026-12-08) ----
test("claims may not borrow wording from a neighbouring sentence, and every stated requirement is asked for", async () => {
  const packet = makePacket();
  assert.match(buildNormalizationInput(packet, contextFromPacket(packet, [], "2026-12-08")).system, /only what its own cited passages say/);
  const identity = { status: "resolved", input: { raw: "X", kind: "name" }, officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({ fields: [] }) }));
  await assessFields({ identity, sources: [{ id: "src_a", finalUrl: "https://x.test/a", httpStatus: 200, text: TEXT, classification: { class: "official", basis: "verified_apex" } } as unknown as PacketSource], observations: [], fields: ["testing"] }, llm);
  assert.match(llm.calls[0]!.user, /every condition the sources state with must or required/);
});

test("stated setup requirements have their own list in the reply, kept even when no field claims them", async () => {
  const identity = { status: "resolved", input: { raw: "X", kind: "name" }, officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;
  const official = [{ id: "src_a", finalUrl: "https://x.test/a", httpStatus: 200, text: TEXT, classification: { class: "official", basis: "verified_apex" } } as unknown as PacketSource];
  // the model cites the passage; code fills the whole sentence, so the quote can no longer lose its qualifier
  const SENTENCE = "You must configure a redirect URL before the first request.";
  const ask = async (make: (user: string) => string, fields: FieldId[]) => assessFields({ identity, sources: official, observations: [], fields }, new FakeLlm((c) => {
    const schema = c.jsonSchema as { required: string[]; properties: Record<string, unknown> };
    assert.deepEqual([schema.required[0], Object.keys(schema.properties)[0]], ["requirements", "requirements"], "asked first, so a cut-off reply keeps them");
    return reply({ text: make(c.user) });
  }));
  const quoteIn = (r: Awaited<ReturnType<typeof ask>>, f: FieldId) => r.fields.find((x) => x.field === f)!.findings.map((x) => (x.evidence as { quote: string }).quote);
  const whole = (user: string) => JSON.stringify({ requirements: [{ text: "A redirect URL must be configured.", passages: cite(user, "src_a", REDIRECT) }], fields: [] });
  assert.deepEqual(quoteIn(await ask(whole, ["production", "testing"]), "testing"), [SENTENCE]);
  assert.deepEqual(quoteIn(await ask(whole, ["production", "cost"]), "production"), [SENTENCE]);
  const cut = await ask((u) => { const w = whole(u); return `${w.slice(0, w.indexOf('"fields"'))}"fields":[{"field":"test`; }, ["testing", "cost"]);
  assert.deepEqual(quoteIn(cut, "testing"), [SENTENCE]);
  assert.equal(cut.fields.find((f) => f.field === "testing")!.gap?.reason, "assessment_unavailable:truncated_output", "the field itself was still not assessed");
});

test("a scope row tells the checker where code read it, so it is not judged as a bare line", async () => {
  const packet = makePacket({ sources: [mkSource(SRC.official, "## Scopes\n\n| Scope | Description |\n|---|---|\n| mail.read | Read your mail |\n", "official", "https://acme.test/docs/permissions")] });
  const llm = ledgerModel({ claims: [] });
  await buildLedger(packet, { llm, evaluationDate: "2026-12-08" });
  const call = llm.calls.find((c) => c.purpose === "semantic_check")!;
  assert.match(call.user, /row read by code from the permission definitions on the official page https:\/\/acme\.test\/docs\/permissions: "/);
  assert.match(call.system, /need not restate the route/);
});

test("normalization has room for its thinking and claims, within the evidence stage ceiling", async () => {
  const llm = ledgerModel({ claims: standardClaims() });
  await buildLedger(makePacket(), { llm, evaluationDate: "2026-12-08" });
  const call = llm.calls.find((c) => c.purpose === "normalization")!;
  assert.deepEqual([call.maxTokens, call.timeoutMs, STAGE_DEFAULTS.maxTokens], [8000, 45_000, 12_000], "8,000 for the reply plus 4,000 for reasoning, within the stage ceiling");
});

// ---- found live (Dropbox, 2026-12-08) ----
test("sales pages, underscore translations and app listings do not take the setup pages' slots", () => {
  const site = "https://www.acme.test";
  const noise = ["/business/solutions/marketing", "/da_DK/business/solutions/marketing", "/app-integrations/open-ai"].map((p) => site + p);
  const wanted = ["/developers/reference/oauth-guide", "/es_ES/help/oauth", "/marketplace", "/help/market-your-integration"].map((p) => site + p);
  const picked = rankLinks([...noise, ...wanted], [], 20);
  assert.deepEqual(noise.filter((l) => picked.includes(l)), []);
  assert.deepEqual(wanted.filter((l) => !picked.includes(l)), []);
  assert.deepEqual(rankLinks([`${site}/pt_BR/help/oauth`], [`${site}/help/oauth`], 6), [], "an underscore translation is the same page");
});

// ---- found live (Spotify, 2026-12-08) ----
test("the cut-off end of a page about approval or quotas is still sent, and a repeated page only once", async () => {
  const identity = { status: "resolved", input: { raw: "X", kind: "name" }, officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;
  const mk = (id: string, text: string) => ({ id, finalUrl: `https://x.test/${id}`, httpStatus: 200, text, textSha256: text, classification: { class: "official", basis: "verified_apex" } }) as unknown as PacketSource;
  const filler = "oauth scope words ".repeat(600); // about 10,800 characters
  const quota = mk("src_quota", `${filler} Extended quota is restricted to approved organisations after review.`);
  const plain = mk("src_plain", `${filler} The end of this page says nothing special.`);
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({ fields: [] }) }));
  await assessFields({ identity, sources: [quota, { ...quota, id: "src_again" }, plain], observations: [], fields: ["production"] }, llm);
  const user = llm.calls[0]!.user;
  assert.match(user, /restricted to approved organisations after review/);
  assert.doesNotMatch(user, /says nothing special/, "other pages keep the same cut");
  assert.doesNotMatch(user, /SOURCE src_again /);
});

test("a condition the route already states is not an open trigger", () => {
  const packet = makePacket();
  assert.match(buildNormalizationInput(packet, contextFromPacket(packet, [], "2026-12-08")).system, /never repeat in `trigger` what the route already says/);
});

// ---- found live (Healthchecks, Raindrop, 2026-12-08) ----
test("a live guide never offers a line without a credential route as the way to register an OAuth app", () => {
  const marketing = mkClaim({ field: "registration", topic: "registration_path", component: "registration_path", text: "Monitor 20 cron jobs for free. No credit card required.", critical: false });
  const route = gateClaim("route_available", "any", { mechanism: "oauth_app" }, { field: "registration", component: "registration_path", text: "Create an app in the console." });
  const guide = (claims: Claim[]) => {
    const g = buildGuide(mkLedger(claims), {}, "2026-12-08");
    if (g.kind !== "guide") throw new Error("no guide");
    return g.guide;
  };
  const without = guide([marketing]);
  assert.doesNotMatch(without.verdict.nextAction.text, /Register your app/);
  assert.match(without.verdict.nextAction.text, /No way to create OAuth credentials was found in the pages read/);
  assert.ok(!without.steps.some((s) => s.text.startsWith("Register the application")));
  const withRoute = guide([marketing, route]);
  assert.match(withRoute.verdict.nextAction.text, /Register your app: Create an app in the console\./);
  assert.deepEqual(withRoute.steps.filter((s) => s.text.startsWith("Register the application")).map((s) => s.text), ["Register the application: Create an app in the console."]);
});

test("a component name from the wrong field loses the component, never the claim", async () => {
  const r = await normalize([mc({ key: "redir", field: "production", topic: "gate", text: "A redirect URL must be configured.", gate: gate({ kind: "prerequisite", route: "any", requirement: "redirect_url" }), component: "registration_path" })]);
  const packet = makePacket();
  const v = validateCandidates(r.candidates, contextFromPacket(packet, [], "2026-12-08"));
  assert.deepEqual([v.rejected.length, v.claims[0]?.gate?.requirement, v.claims[0]?.component], [0, "redirect_url", undefined]);
});

// ---- found live (Linear, 2026-12-08) ----
test("standard OAuth request mechanics are not asked for as launch requirements", async () => {
  const packet = makePacket();
  assert.match(buildNormalizationInput(packet, contextFromPacket(packet, [], "2026-12-08")).system, /Standard OAuth request mechanics .* are not prerequisites/);
  const identity = { status: "resolved", input: { raw: "X", kind: "name" }, officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({ fields: [] }) }));
  await assessFields({ identity, sources: [{ id: "src_a", finalUrl: "https://x.test/a", httpStatus: 200, text: TEXT, classification: { class: "official", basis: "verified_apex" } } as unknown as PacketSource], observations: [], fields: ["testing"] }, llm);
  assert.match(llm.calls[0]!.user, /standard OAuth request parameters/);
});

// ---- found live (Mercury, 2026-12-08) ----
test("the guide says how the application was identified when a choice was made", async () => {
  const chosen = 'The name matched several real applications; "Acme" was chosen as the only exact-name match. Other candidates: "Acme Global".';
  const build = async (assumptions: string[]) => {
    const g = buildGuide(await buildLedger(makePacket({ identity: { assumptions } }), { llm: ledgerModel(), evaluationDate: "2026-12-08" }), {}, "2026-12-08");
    if (g.kind !== "guide") throw new Error("no guide");
    return g.guide.assumptions.map((a) => a.text);
  };
  assert.ok((await build([chosen])).includes(chosen));
  assert.ok(!(await build([])).some((t) => /several real applications/.test(t)));
});

test("a requirement is never counted as the statement that access is open", () => {
  const credential = gateClaim("route_available", "any", { mechanism: "public_client" }, { field: "registration", component: "registration_path", text: "Choose any client id." });
  const header = (component: "test_blockers" | "test_access") => gateClaim("prerequisite", "any", { requirement: "user_agent" }, { field: "testing", component, text: "A header is required.", evidence: [{ kind: "source", sourceId: SRC.official, quote: "all requests must include a header" }] });
  const open = mkClaim({ field: "testing", topic: "test_access", component: "test_access", text: "You can test with your own account.", critical: true, evidence: [{ kind: "source", sourceId: SRC.official, quote: "you can test with your own account" }] });
  const testing = (claims: Claim[]) => { const g = buildGuide(mkLedger(claims), {}, "2026-12-08"); if (g.kind !== "guide") throw new Error("no guide"); return g.guide.routes[0]!; };
  for (const c of ["test_blockers", "test_access"] as const) {
    assert.deepEqual([testing([credential, header(c)]).verdict, testing([credential, header(c)]).reasons.includes("no_testing_access_statement")], ["unknown", true]);
    assert.equal(testing([credential, header(c), open]).verdict, "conditional");
  }
});

test("a missing registration path takes a first gap-round slot; later rounds keep the usual order", () => {
  const map = (over: Partial<Record<FieldId, FieldAssessment>>) => new Map<FieldId, FieldAssessment>(FIELD_IDS.map((f) => [f, over[f] ?? unresolvedField(f)]));
  assert.deepEqual(roundTargets(map({}), { round: 1 }), ["registration", "production", "capabilities"]);
  assert.deepEqual(roundTargets(map({}), { round: 2 }), ["production", "capabilities", "cost"]);
  const done = { ...unresolvedField("registration"), status: "partial" as const, components: unresolvedField("registration").components.map((c) => (c.id === "registration_path" ? { ...c, status: "satisfied" as const, findingIds: ["r1"] } : c)) };
  assert.deepEqual(roundTargets(map({ registration: done }), { round: 1 }), ["production", "capabilities", "cost"], "an established registration path is not researched again");
  const absent = map({}); absent.delete("registration");
  assert.deepEqual(roundTargets(absent, { round: 1 })[0], "registration");
  const cut = (f: FieldId): FieldAssessment => ({ ...unresolvedField(f, "assessment_unavailable:truncated_output"), checked: false });
  assert.deepEqual(roundTargets(map({ testing: cut("testing") }), { round: 1 }), ["testing", "registration", "production"], "a cut-off setup field still comes first");
});
