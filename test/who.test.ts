// The optional "Who will connect?" choice (D10): three kinds of integration stay distinct, no choice keeps today's
// behaviour, and a rule whose tie to one kind is not confirmed stays visible as a condition.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildGuide } from "../src/lib/guide/build.ts";
import { otherIntegrationRules } from "../src/lib/guide/present.ts";
import { buildSnapshot, guideFromSnapshot } from "../src/lib/persist/snapshot.ts";
import { applySemantic, semanticCheck, type SemanticReport } from "../src/lib/evidence/semantic.ts";
import { contextFromPacket } from "../src/lib/evidence/validate.ts";
import { WHO_SCENARIO } from "../src/lib/guide/who.ts";
import type { Claim } from "../src/lib/evidence/ledger.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { makePacket, SRC } from "./helpers/packet.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";

beforeEach(() => resetClaimIds());
const D = "2026-12-08";
const at = (quote: string) => [{ kind: "source" as const, sourceId: SRC.official, quote, retrievedAt: "2026-12-06T10:00:00.000Z" }];
const base = (): Claim[] => [
  gateClaim("route_available", "any", { mechanism: "oauth_app" }, { field: "registration", component: "registration_path", text: "Create an app in the console.", evidence: at("Create an app in the console to receive a client id.") }),
  mkClaim({ field: "production", topic: "descriptive", text: "Anyone may build and share apps.", component: "eligibility_gates", componentStatus: "not_applicable", evidence: at("Anyone is welcome to build and share apps.") }),
  mkClaim({ field: "testing", topic: "test_access", text: "You can test with your own account before review.", component: "test_access", evidence: at("You can test with your own account before any review.") }),
];
const clientRule = () => gateClaim("prerequisite", "own_production", { requirement: "admin_install" }, { text: "The customer's administrator installs the custom app.", evidence: at("For a custom app, your client's administrator must install it."), conditions: { when: { integration: ["client"] } } });
const productRule = () => gateClaim("mandatory_approval", "own_production", { approver: "provider" }, { text: "Marketplace apps are reviewed before listing.", evidence: at("Apps sold to many customers are reviewed before listing."), conditions: { when: { integration: ["product"] } } });
const guide = (claims: Claim[], scenario: Record<string, string> = {}) => { const r = buildGuide(mkLedger(claims), scenario, D); if (r.kind !== "guide") throw new Error("no guide"); return r.guide; };
const launch = (claims: Claim[], who: keyof typeof WHO_SCENARIO) => guide(claims, WHO_SCENARIO[who]).routes[1]!;

test("the three kinds of integration give three different launch answers; rules tied to no kind apply to all", () => {
  const everyone = gateClaim("prerequisite", "own_production", { requirement: "privacy_policy" }, { text: "A privacy policy is required.", evidence: at("Every app must publish a privacy policy.") });
  const claims = [...base(), clientRule(), productRule(), everyone];
  const [own, client, product] = (["own", "client", "product"] as const).map((w) => launch(claims, w));
  assert.equal(own!.verdict, "conditional", "only the universal prerequisite");
  assert.deepEqual(own!.prerequisites.map((p) => p.text), ["A privacy policy is required."]);
  assert.equal(client!.verdict, "conditional");
  assert.deepEqual(client!.prerequisites.map((p) => p.text).sort(), ["A privacy policy is required.", "The customer's administrator installs the custom app."]);
  assert.equal(product!.verdict, "approval_required");
});

test("with no choice, a rule tied to one kind is shown as a condition, never applied to everyone", () => {
  const g = guide([...base(), clientRule(), productRule()]);
  const r = g.routes[1]!;
  assert.notEqual(r.verdict, "approval_required");
  const conditions = r.conditional.map((c) => c.trigger ?? "").join(" | ");
  assert.match(conditions, /custom work for one customer under contract/);
  assert.match(conditions, /offered to many customers as a product/);
  assert.ok(g.questions.some((q) => q.id === "integration"), "the page asks, because the answer changes the result");
});

test("rules for the other kinds are listed as 'If instead'", () => {
  const g = guide([...base(), clientRule(), productRule()], WHO_SCENARIO.own);
  const listed = otherIntegrationRules(g).map((x) => x.text);
  assert.equal(listed.length, 2);
  assert.ok(listed.every((t) => t.startsWith("If instead your app is ")), listed.join(" | "));
});

test("the chosen scenario is always saved, even when nothing in the evidence depends on it", () => {
  const built = buildSnapshot(mkLedger(base()), { reviewStatus: "ai_generated", evaluationDate: D, now: new Date(0), pipeline: {}, selected: WHO_SCENARIO.own });
  assert.equal(built.kind, "snapshot");
  if (built.kind !== "snapshot") return;
  const view = guideFromSnapshot(built.snapshot, { audience: "organization", integration: "own" });
  assert.equal(view.kind, "ok");
  if (view.kind === "ok") assert.equal(view.guide.scenario.integration, "own");
});

const unjudged = (c: Claim): Claim => ({ ...c, validation: { layers: { ...c.validation.layers, semantic: "not_run" }, outcome: "unvalidated", reasons: [] } });
const judged = (id: string, integrationTie: "yes" | "no"): SemanticReport => ({ status: "ok", checked: [id], items: new Map([[id, { text: "yes", structure: "yes", applicability: "ok", dates: "not_applicable", note: "", integrationTie }]]), pairs: new Map(), usage: { inputTokens: 0, outputTokens: 0, usd: 0 }, elapsedMs: 0 });

test("a tie the support check does not confirm keeps the rule, as a condition with its trigger", () => {
  const c = unjudged(clientRule());
  const kept = applySemantic([c], judged(c.id, "no")).claims[0]!;
  assert.equal(kept.validation.outcome, "validated");
  assert.equal(kept.conditions?.when?.integration, undefined);
  assert.match(kept.gate!.trigger!, /custom work for one customer under contract/);
  const confirmed = applySemantic([c], judged(c.id, "yes")).claims[0]!;
  assert.deepEqual(confirmed.conditions?.when?.integration, ["client"]);
});

test("the support check is asked about the tie only when some claim has one", async () => {
  const ctx = contextFromPacket(makePacket(), [], D);
  const schemas: string[] = [];
  const llm = new FakeLlm((c) => { schemas.push(JSON.stringify(c.jsonSchema)); return reply({ text: JSON.stringify({ results: [], pairs: [] }) }); });
  const ask = (claims: Claim[]) => semanticCheck({ claims, pairs: [], ctx, llm, timeoutMs: 1000, onlyCritical: false, maxClaims: 48, maxChars: 90_000 });
  await ask([unjudged(gateClaim("prerequisite", "own_production"))]);
  await ask([unjudged(clientRule())]);
  assert.doesNotMatch(schemas[0]!, /integrationTie/);
  assert.match(schemas[1]!, /integrationTie/);
});
