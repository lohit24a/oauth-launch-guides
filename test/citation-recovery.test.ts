// A requirement cited in a form that cannot be accepted (gaps, too many passages, two pages) used to lose every word of
// its evidence (six in one live run, 2026-12-11). One real, consecutive part may now be checked on its own: it never
// replaces the open item, never establishes access, and can only help.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PassageView, segment } from "../src/lib/evidence/passages.ts";
import { assessFields } from "../src/lib/research/assess.ts";
import { buildLedger } from "../src/lib/evidence/build.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { findingGroups, normalizePacket } from "../src/lib/evidence/normalize.ts";
import { contextFromPacket } from "../src/lib/evidence/validate.ts";
import type { Identity, PacketSource, ResearchPacket } from "../src/lib/research/types.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";
import { asCited, gate, ids, mc } from "./helpers/model.ts";
import { makePacket, mkSource, SRC } from "./helpers/packet.ts";

const A = [
  "The sandbox is free to use.",
  "Apps appear in the Marketplace.",
  "Every company must complete organization verification before production access.",
  "The platform team performs the organization verification.",
  "Release notes are published monthly.",
  "Support is available by email.",
  "The API returns JSON.",
  "Production access follows verification of the organization.",
].join("\n\n");
const B = "Billing is handled yearly by the finance team.";
const RULE = "Companies must complete organization verification before production access.";
function view(text = A, shown = segment(text)) {
  const v = new PassageView();
  v.add("src_a", text, shown);
  v.add("src_b", B, segment(B));
  return v;
}

test("a gapped citation yields the one consecutive part that matches the statement", () => {
  const r = view().bestRun(["P1.1", "P1.3", "P1.4"], RULE)!;
  assert.equal(r.quote, "Every company must complete organization verification before production access. The platform team performs the organization verification.".replace(". The", ".\n\nThe").replace(/\s+/g, " "));
});

test("an over-long citation yields at most six consecutive passages", () => {
  const r = view().bestRun(["P1.1", "P1.2", "P1.3", "P1.4", "P1.5", "P1.6", "P1.7", "P1.8"], RULE)!;
  assert.ok(r.segs.length <= 6);
  assert.match(r.quote, /must complete organization verification/);
});

test("passages of two pages are never joined into one quotation", () => {
  const r = view().bestRun(["P1.3", "P2.1"], RULE)!;
  assert.equal(r.sourceId, "src_a");
  assert.ok(!r.quote.includes("finance team"));
});

test("only passages the call was shown can be recovered, and only when they speak of the statement", () => {
  assert.equal(view(A, segment(A).slice(0, 2)).bestRun(["P1.3", "P1.4"], RULE), null);
  assert.equal(view().bestRun(["P1.5", "P1.7"], RULE), null);
});

test("nothing is recovered when a cited passage left behind states a condition", () => {
  const text = ["If you build for one client only, this does not apply.", "The API returns JSON.", "Every company must complete organization verification before production access."].join("\n\n");
  assert.equal(view(text).bestRun(["P1.1", "P1.3"], RULE), null);
});

const identity = { status: "resolved", input: { raw: "X", kind: "name" }, canonicalName: "X", officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;

test("the assessment keeps the open item and the citation issue, adds the recovered part for requirements only", async () => {
  const source = { id: "src_a", finalUrl: "https://x.test/docs/a", httpStatus: 200, text: A, textSha256: "a", pageMeta: {}, classification: { class: "official", basis: "verified_apex" } } as unknown as PacketSource;
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({
    requirements: [{ text: RULE, stage: "production", kind: "prerequisite", passages: ["P1.1", "P1.3", "P1.4"] }],
    fields: [{ field: "production", components: [{ id: "eligibility_gates", status: "satisfied", findingIds: ["open1"] }], findings: [{ id: "open1", text: "Anyone may use the sandbox in production.", evidence: { kind: "source", passages: ["P1.1", "P1.3"] }, publishedAt: null, effectiveAt: null, appliesTo: null }] }],
  }) }));
  const r = await assessFields({ identity, sources: [source], observations: [], fields: ["production"] }, llm);
  const prod = r.fields.find((f) => f.field === "production")!;
  assert.deepEqual(prod.findings.map((f) => f.id), ["req1r"], "the failed access finding is not recovered");
  assert.ok(prod.openItems!.some((o) => o.id === "req1" && o.statement === RULE));
  assert.equal(r.citationIssues!.length, 2);
});

const D = "2026-12-11";
const SENTENCE = "Every company must complete organization verification before production access.";
function recoveredPacket(): ResearchPacket {
  const p = makePacket({ sources: [mkSource(SRC.official, A.replace(/\n\n/g, " "))] });
  p.fields = p.fields.map((f) => (f.field === "production" ? { ...f, findings: [{ id: "req1r", text: RULE, evidence: { kind: "source" as const, sourceId: SRC.official, quote: SENTENCE } }], openItems: [{ id: "req1", routes: ["own_production" as const], kind: "prerequisite" as const, statement: RULE }] } : f));
  return p;
}
const claim = (over: Record<string, unknown> = {}) => mc({ key: "ver", field: "production", topic: "gate", text: RULE, evidence: [{ kind: "source", sourceId: SRC.official, quote: SENTENCE }], gate: gate({ kind: "prerequisite", route: "own_production", requirement: "organization_verification" }), findingId: "req1r", ...over });
function model(claims: unknown[], o: { supported?: "yes" | "no"; same?: "yes" | "no" } = {}) {
  return new FakeLlm((c) => {
    if (c.purpose === "normalization") return reply({ text: JSON.stringify({ claims: asCited(c.user, claims) }) });
    const results = ids(c.user).map((claimId) => ({ claimId, textSupported: o.supported ?? "yes", structureSupported: "yes", applicability: "ok", dates: "ok", note: "" }));
    const pairs = [...c.user.matchAll(/^PAIR (gap\S+) /gm)].map((m) => ({ pairId: m[1]!, sameRequirement: o.same ?? "yes" }));
    return reply({ text: JSON.stringify({ results, pairs }) });
  });
}
const build = async (llm: FakeLlm) => {
  let gaps = "";
  const ledger = await buildLedger(recoveredPacket(), { llm, evaluationDate: D, onGaps: (s) => { gaps = s; } });
  return { ledger, gaps };
};

test("a recovered requirement the support check confirms as the same one closes the open item", async () => {
  const { gaps } = await build(model([claim()]));
  assert.match(gaps, /^req1\[own_production\]:closed/);
});

test("when it is not the same requirement the item stays open", async () => {
  const { gaps } = await build(model([claim()], { same: "no" }));
  assert.match(gaps, /^req1\[own_production\]:open:own_production/);
});

test("a recovered claim that fails the check drops out without adding a block of its own", async () => {
  const { ledger, gaps } = await build(model([claim()], { supported: "no" }));
  assert.match(gaps, /:open:own_production/);
  assert.ok(!ledger.claims.some((c) => c.key.endsWith("ver")));
  assert.ok(!ledger.rejected.some((r) => r.critical), JSON.stringify(ledger.rejected));
});

test("a recovered quotation never establishes access", async () => {
  const { ledger } = await build(model([claim({ key: "acc", gate: gate({ kind: "route_available", route: "own_production", mechanism: "oauth_app" }) }), claim({ key: "ex", gate: gate({ kind: "no_approval_required", route: "own_production" }) })]));
  assert.ok(!ledger.claims.some((c) => c.gate?.kind === "route_available" || c.gate?.kind === "no_approval_required"));
});

test("recovered findings go last and never push a properly cited one over the claim limit", async () => {
  const sentences = Array.from({ length: 10 }, (_, i) => `Rule ${i} says that apps in group ${i} must complete step ${i} before launch.`);
  const p = makePacket({ sources: [mkSource(SRC.official, [...sentences, SENTENCE].join(" "))] });
  const finding = (id: string, quote: string) => ({ id, text: `Statement ${id}.`, evidence: { kind: "source" as const, sourceId: SRC.official, quote } });
  p.fields = p.fields.map((f) => (f.field === "production" ? { ...f, findings: [finding("req1r", SENTENCE), ...sentences.map((s, i) => finding(`p${i}`, s))] } : f));
  const ctx = contextFromPacket(p, [], D);
  assert.equal(findingGroups(p, ctx).at(-1)!.members[0]!.id, "req1r");
  const all = [claim(), ...sentences.map((s, i) => mc({ key: `p${i}`, field: "production", topic: "gate", text: s, evidence: [{ kind: "source", sourceId: SRC.official, quote: s }], gate: gate({ kind: "prerequisite", route: "own_production", requirement: `r${i}` }), findingId: `p${i}` }))];
  const r = await normalizePacket(p, ctx, model(all), { timeoutMs: 1000, maxClaims: 10 });
  assert.equal(r.candidates.length, 11);
  assert.ok(!r.modelRejections.some((x) => x.reasons.includes("claim_limit")));
  assert.deepEqual(r.unprocessed, []);
});

test("a recovered exemption that is discarded leaves no conflict behind on the properly cited approval", async () => {
  const APPROVAL = "Every app must be approved by the platform team before launch.";
  const EXEMPT = "Apps do not need any approval before launch.";
  const p = makePacket({ sources: [mkSource(SRC.official, `${APPROVAL} ${EXEMPT}`)] });
  const finding = (id: string, quote: string) => ({ id, text: quote, evidence: { kind: "source" as const, sourceId: SRC.official, quote } });
  p.fields = p.fields.map((f) => (f.field === "production" ? { ...f, findings: [finding("p1", APPROVAL), finding("req1r", EXEMPT)] } : f));
  const q = (quote: string) => [{ kind: "source", sourceId: SRC.official, quote }];
  const llm = new FakeLlm((c) => {
    if (c.purpose === "normalization") return reply({ text: JSON.stringify({ claims: asCited(c.user, [
      mc({ key: "appr", field: "production", topic: "gate", text: APPROVAL, evidence: q(APPROVAL), gate: gate({ kind: "mandatory_approval", route: "own_production", requirement: "approval" }) }),
      mc({ key: "exempt", field: "production", topic: "gate", text: EXEMPT, evidence: q(EXEMPT), gate: gate({ kind: "no_approval_required", route: "own_production", requirement: "approval" }) }),
    ]) }) });
    const results = ids(c.user).map((claimId) => ({ claimId, textSupported: "yes", structureSupported: "yes", applicability: "ok", dates: "ok", note: "" }));
    return reply({ text: JSON.stringify({ results, pairs: [...c.user.matchAll(/^PAIR (P\d+)/gm)].map((m) => ({ pairId: m[1]!, sameRequirement: "yes" })) }) });
  });
  const ledger = await buildLedger(p, { llm, evaluationDate: D });
  assert.deepEqual(ledger.conflicts, []);
  assert.ok(!ledger.claims.some((c) => c.policy.status === "conflicted" || c.policy.conflictsWith?.length));
  const g = buildGuide(ledger, {}, D);
  assert.equal(g.kind === "guide" && g.guide.routes[1]!.verdict, "approval_required");
});

test("an approval or restriction is never demoted or dropped just because its sentence sits inside a recovered quote", async () => {
  const VERIFY = "Every company must complete organization verification before production access.";
  const APPROVE = "Acme staff must approve each app before it is published.";
  const p = makePacket({ sources: [mkSource(SRC.official, `${VERIFY} ${APPROVE}`)] });
  p.fields = p.fields.map((f) => (f.field === "production" ? { ...f, findings: [{ id: "req1r", text: RULE, evidence: { kind: "source" as const, sourceId: SRC.official, quote: `${VERIFY} ${APPROVE}` } }], openItems: [{ id: "req1", routes: ["own_production" as const], kind: "prerequisite" as const, statement: RULE }] } : f));
  const q = (quote: string) => [{ kind: "source", sourceId: SRC.official, quote }];
  const llm = new FakeLlm((c) => {
    if (c.purpose === "normalization") return reply({ text: JSON.stringify({ claims: asCited(c.user, [claim({ evidence: q(VERIFY) }), claim({ key: "appr", text: APPROVE, evidence: q(APPROVE), gate: gate({ kind: "mandatory_approval", route: "own_production", approver: "provider" }) })]) }) });
    const blocks = c.user.split(/\n\n(?=CLAIM )/);
    const results = ids(c.user).map((claimId, i) => ({ claimId, textSupported: blocks[i]!.includes("text: Acme staff") ? "partial" : "yes", structureSupported: "yes", applicability: "ok", dates: "ok", note: "" }));
    return reply({ text: JSON.stringify({ results, pairs: [...c.user.matchAll(/^PAIR (gap\S+) /gm)].map((m) => ({ pairId: m[1]!, sameRequirement: "yes" })) }) });
  });
  const ledger = await buildLedger(p, { llm, evaluationDate: D });
  const refused = ledger.rejected.find((r) => r.key.endsWith("appr"));
  assert.equal(refused?.critical, true, "the unverified approval still counts against the route");
});

test("a recovered quotation cannot declare a step optional", async () => {
  const { ledger } = await build(model([claim({ key: "opt", gate: gate({ kind: "mandatory_approval", route: "own_production", requirement: "review", optional: true }) })]));
  assert.ok(!ledger.claims.some((c) => c.gate?.optional));
});
