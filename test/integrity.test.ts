// Phase 3A checkpoint: evidence about another product never establishes a route, and a supported material prerequisite
// is never silently lost in assessment, normalization or decision computation. Scripted model replies: these prove the
// code's handling, not how accurately a live model judges.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { evaluateField, type ModelFieldOut } from "../src/lib/research/assess.ts";
import { buildLedger } from "../src/lib/evidence/build.ts";
import { buildNormalizationInput, normalizePacket } from "../src/lib/evidence/normalize.ts";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import type { Claim } from "../src/lib/evidence/ledger.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { asCited, gate, mc } from "./helpers/model.ts";
import { SRC, makePacket, mkSource, unresolvedField } from "./helpers/packet.ts";

beforeEach(() => resetClaimIds());

const quoted = (quote: string) => [{ kind: "source" as const, sourceId: SRC.official, quote, retrievedAt: "2026-12-08T10:00:00.000Z" }];
const credential = () => gateClaim("route_available", "any", { mechanism: "oauth_app" }, { field: "registration", component: "registration_path", text: "Developers create an app in the console." });
const exemption = () => gateClaim("no_approval_required", "any", { requirement: "certification" }, { text: "Certification is not required to share your integration.", evidence: quoted("certification is not required to share your integration") });
const prerequisite = (n: number) => gateClaim("prerequisite", "any", { requirement: `req_${n}` }, { text: `Requirement number ${n} must be met.`, evidence: quoted(`requirement number ${n} must be met first`) });
const own = (claims: Claim[], over: Parameters<typeof mkLedger>[1] = {}) => {
  const r = buildGuide(mkLedger(claims, over), {}, "2026-12-08");
  if (r.kind !== "guide") throw new Error("no guide");
  return r.guide;
};

// ---- another product's evidence ----
const SIBLING = "Acme Chat uses Acme OAuth, so you register chat apps under Settings in Acme.";
const siblingPacket = () => {
  const p = makePacket({ sources: [mkSource(SRC.official, `${SIBLING} Certification is not required to share your integration with users.`)] });
  // normalization works from research findings
  const registration = unresolvedField("registration");
  registration.findings = [{ id: "F1", text: "Apps are registered under Settings.", evidence: { kind: "source", sourceId: SRC.official, quote: SIBLING } }];
  p.fields = p.fields.map((f) => (f.field === "registration" ? registration : f));
  return p;
};

test("registration evidence about another product cannot establish the route", async () => {
  const claims = [
    mc({ key: "reg", field: "registration", topic: "gate", text: "Apps are registered under Settings.", evidence: [{ kind: "source", sourceId: SRC.official, quote: SIBLING }], gate: gate({ kind: "route_available", route: "any", mechanism: "oauth_app" }), component: "registration_path" }),
    mc({ key: "ex", field: "production", topic: "gate", text: "Certification is not required to share.", evidence: [{ kind: "source", sourceId: SRC.official, quote: "Certification is not required to share your integration with users." }], gate: gate({ kind: "no_approval_required", route: "any", requirement: "certification" }) }),
  ];
  const prompts: string[] = [];
  const llm = new FakeLlm((c) => {
    if (c.purpose === "normalization") return reply({ text: JSON.stringify({ claims: asCited(c.user, claims) }) });
    prompts.push(`${c.system}\n${c.user}`);
    // a checker can only judge product applicability if it is told which product is being assessed
    const told = /APPLICATION UNDER ASSESSMENT: Acme\b/.test(c.user);
    const blocks = c.user.split(/\n\n(?=CLAIM )/);
    const results = blocks.flatMap((b) => { const id = b.match(/CLAIM (C-[0-9a-f]{8})/)?.[1]; return id ? [{ claimId: id, textSupported: "yes", structureSupported: "yes", applicability: told && b.includes("Acme Chat") ? "mismatch" : "ok", dates: "not_applicable" }] : []; });
    return reply({ text: JSON.stringify({ results, pairs: [] }) });
  });
  const packet = siblingPacket();
  const ledger = await buildLedger(packet, { llm, evaluationDate: "2026-12-08" });
  assert.match(prompts[0]!, /another product of the same provider/i, "the checker is told such evidence does not apply");
  const g = buildGuide(ledger, {}, "2026-12-08");
  if (g.kind !== "guide") throw new Error("no guide");
  assert.deepEqual(g.guide.routes.slice(0, 2).map((r) => r.verdict), ["unknown", "unknown"]);
  assert.equal(g.guide.routes[0]!.credential, undefined);
  assert.doesNotMatch(g.guide.verdict.nextAction.text, /Register your app/);
  assert.match(buildNormalizationInput(packet, contextFromPacket(packet, [], "2026-12-08")).system, /another product of the same provider/i);
});

test("a registration sentence on its own never establishes that the app may be used", () => {
  assert.deepEqual(own([credential()]).routes.slice(0, 2).map((r) => r.verdict), ["unknown", "unknown"]);
});

// ---- prerequisites are not lost: assessment ----
test("a supported requirement is not dropped because the quote omits Markdown code marks", () => {
  const sources = new Map([["src_a", "All requests MUST include a `User-Agent` header with your application name."]]);
  const out: ModelFieldOut = { field: "testing", components: [{ id: "test_blockers", status: "satisfied", findingIds: ["f"] }], findings: [{ id: "f", text: "A User-Agent header is required.", evidence: { kind: "source", sourceId: "src_a", quote: "MUST include a User-Agent header" } }] };
  assert.equal(evaluateField("testing", out, { sources, observationIds: new Set() }).findings.length, 1);
});

test("requirement fields that were never assessed block a positive verdict instead of passing silently", () => {
  const cut = (field: Claim["field"], component: string) => mkClaim({ field, topic: "unknown_gap", label: "Unknown", component, critical: false, evidence: [], text: "Not established.", gap: "assessment_unavailable:truncated_output — The assessment reply was cut off before this field." });
  const verdicts = (extra: Claim[]) => own([credential(), exemption(), ...extra]).routes.slice(0, 2).map((r) => r.verdict);
  assert.deepEqual(verdicts([]), ["self_service", "self_service"]);
  assert.deepEqual(verdicts([cut("testing", "test_blockers")]), ["unknown", "self_service"]);
  assert.deepEqual(verdicts([cut("production", "paid_tiers")]), ["self_service", "unknown"]);
  assert.deepEqual(verdicts([cut("registration", "alternative_mechanisms")]), ["unknown", "unknown"]);
  assert.deepEqual(verdicts([cut("time", "effort_range")]), ["self_service", "self_service"], "a field that carries no requirement does not block");
  const g = own([credential(), exemption(), cut("testing", "test_blockers")]);
  assert.match(g.routes[0]!.nextAction.text, /setup requirements were not fully assessed/i);
});

// ---- prerequisites are not lost: normalization ----
test("a requirement beyond the claim limit is kept ahead of descriptive claims", async () => {
  const many = Array.from({ length: 16 }, (_, i) => mc({ key: `d${i}`, text: `Statement ${i}.` }));
  const llm = new FakeLlm((c) => reply({ text: JSON.stringify({ claims: asCited(c.user, [...many, mc({ key: "late", topic: "gate", gate: gate({ kind: "prerequisite", route: "any", requirement: "redirect_url" }) })]) }) }));
  const packet = makePacket();
  const r = await normalizePacket(packet, contextFromPacket(packet, [], "2026-12-08"), llm, { timeoutMs: 1000 });
  assert.equal(r.candidates.length, 14);
  assert.ok((r.candidates as Array<{ key: string }>).some((c) => c.key === "late"));
});

test("a malformed requirement claim stays visible as an unresolved requirement and blocks a positive verdict", async () => {
  const bad = mc({ key: "bad", topic: "not_a_topic", gate: gate({ kind: "prerequisite", route: "own_test", requirement: "redirect_url" }) });
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({ claims: [bad] }) }));
  const packet = makePacket();
  const ctx = contextFromPacket(packet, [], "2026-12-08");
  const r = await normalizePacket(packet, ctx, llm, { timeoutMs: 1000 });
  assert.deepEqual([r.modelRejections[0]!.critical, r.modelRejections[0]!.gate?.kind, r.modelRejections[0]!.gate?.route], [true, "prerequisite", "own_test"]);
  const v = validateCandidates([{ key: "long", field: "testing", topic: "gate", text: "x".repeat(700), evidence: [], gate: { kind: "prerequisite", route: "own_test" } }], ctx);
  assert.deepEqual([v.rejected[0]!.critical, v.rejected[0]!.gate?.kind], [true, "prerequisite"]);
  assert.equal(own([credential(), exemption()], { rejected: r.modelRejections }).routes[0]!.verdict, "unknown");
});

// ---- prerequisites are not lost: decision output ----
test("every documented prerequisite appears in the verdict, steps and next action", () => {
  const g = own([credential(), exemption(), prerequisite(1), prerequisite(2), prerequisite(3)]);
  assert.equal(g.routes[0]!.verdict, "conditional");
  assert.equal(g.routes[0]!.prerequisites.length, 3);
  for (const n of [1, 2, 3]) {
    assert.match(g.routes[0]!.nextAction.text, new RegExp(`Requirement number ${n} `));
    assert.ok(g.steps.some((s) => s.text.includes(`Requirement number ${n} `)));
  }
});
