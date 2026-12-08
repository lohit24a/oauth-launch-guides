// One decision contract shared by normalization and the support check (fixes the Phase 3C finding that the check judged
// claims without knowing what they were used for: Mercury's restriction passed as open use, ADP's advice as test access,
// Raindrop's registration sentence was rejected as "not a route being available").
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { applySemantic, semanticCheck } from "../src/lib/evidence/semantic.ts";
import { buildNormalizationInput } from "../src/lib/evidence/normalize.ts";
import { contextFromPacket } from "../src/lib/evidence/validate.ts";
import { GATE_ROLES, ACCESS_ROLES } from "../src/lib/evidence/ledger.ts";
import type { Claim } from "../src/lib/evidence/ledger.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { SRC, makePacket, mkSource } from "./helpers/packet.ts";

beforeEach(() => resetClaimIds());

const PAGE = [
  "Who can build",
  "This flow is for companies building integrations for our customers.",
  "Partners must apply before they receive credentials.",
  "Applications are reviewed in the order received.",
  "Rate limits",
  "Each app may send 100 requests per minute.",
].join("\n");
const packet = makePacket({ sources: [mkSource(SRC.official, PAGE, "official", "https://acme.test/docs/oauth")] });
const ctx = contextFromPacket(packet, [], "2026-12-08");
const at = (quote: string) => [{ kind: "source" as const, sourceId: SRC.official, quote, retrievedAt: "2026-12-08T10:00:00.000Z" }];
const unchecked = (c: Claim): Claim => ({ ...c, validation: { ...c.validation, layers: { ...c.validation.layers, semantic: "not_run" }, outcome: c.critical ? "unvalidated" : "validated" } });
const ids = (user: string) => [...user.matchAll(/^CLAIM (C-[0-9a-f]{8})/gm)].map((m) => m[1]!);
const check = (claims: Claim[], judge: (id: string) => Record<string, string> = () => ({})) => {
  const llm = new FakeLlm((c) => reply({ text: JSON.stringify({ results: ids(c.user).map((id) => ({ claimId: id, textSupported: "yes", structureSupported: "yes", applicability: "ok", dates: "not_applicable", note: "ok", ...judge(id) })), pairs: [] }) }));
  return { llm, run: () => semanticCheck({ claims, pairs: [], ctx, llm, timeoutMs: 1000, onlyCritical: false, maxClaims: 40, maxChars: 90_000, application: "Acme" }) };
};

const access = () => unchecked(mkClaim({ field: "production", topic: "descriptive", text: "The flow is open to companies.", component: "eligibility_gates", componentStatus: "not_applicable", evidence: at("This flow is for companies building integrations for our customers.") }));

test("each claim tells the checker what it is used for, with its credit status, page and section", async () => {
  const route = unchecked(gateClaim("route_available", "any", { mechanism: "oauth_app" }, { field: "registration", text: "Partners receive credentials after applying.", evidence: at("Partners must apply before they receive credentials.") }));
  const { llm, run } = check([access(), route]);
  await run();
  const user = llm.calls[0]!.user;
  assert.match(user, /component=eligibility_gates \(status not_applicable\)/);
  assert.ok(user.includes(`used as: ${ACCESS_ROLES.open_use}`));
  assert.ok(user.includes(`used as: ${GATE_ROLES.route_available}`));
  assert.match(user, /page https:\/\/acme\.test\/docs\/oauth, section "Who can build"/);
});

test("the quote is shown inside labelled neighbouring sentences of its section, never a character window that cuts sentences", async () => {
  const { llm, run } = check([access()]);
  await run();
  const user = llm.calls[0]!.user;
  assert.match(user, /QUOTE: "This flow is for companies building integrations for our customers\."/);
  assert.match(user, /after: "Partners must apply before they receive credentials\. Applications are reviewed in the order received\."/);
  assert.doesNotMatch(user, /100 requests per minute/, "context never crosses into the next section");
});

test("an access statement must pass every judgement: unclear applicability rejects it, while a plain description may pass", async () => {
  const desc = unchecked(mkClaim({ field: "authentication", topic: "descriptive", critical: false, text: "Applications are reviewed in order.", evidence: at("Applications are reviewed in the order received.") }));
  const a = access();
  const { run } = check([a, desc], () => ({ applicability: "unclear" }));
  const { claims, rejected } = applySemantic([a, desc], await run());
  assert.deepEqual(rejected.map((r) => r.key), [a.key]);
  assert.deepEqual(claims.map((c) => c.id), [desc.id]);
});

test("normalization and the support check read the same definitions", () => {
  const system = buildNormalizationInput(packet, ctx).system;
  for (const role of [GATE_ROLES.route_available, GATE_ROLES.restricted_access, GATE_ROLES.no_approval_required, ACCESS_ROLES.open_use, ACCESS_ROLES.test_access]) assert.ok(system.includes(role), role.slice(0, 50));
});

test("restricted access is about which developers may use a route; a user list the developer manages is a prerequisite (Spotify allowlist, 2026-12-08 replay)", () => {
  // the role text both calls read must say so, or a self-managed allowlist becomes "request restricted or partner access"
  assert.match(GATE_ROLES.restricted_access, /developers?|organi[sz]ations?/i);
  assert.match(GATE_ROLES.restricted_access, /allowlist|testers/i);
  assert.match(GATE_ROLES.prerequisite, /allowlist|testers/i);
  const system = buildNormalizationInput(packet, ctx).system;
  assert.ok(system.includes(GATE_ROLES.restricted_access) && system.includes(GATE_ROLES.prerequisite));
});
