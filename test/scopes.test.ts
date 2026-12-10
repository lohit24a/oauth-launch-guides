// Phase 3A scope coverage: code extracts documented scope definitions, ONE compact support check validates them, and
// uncertainty about a scope only affects the capability it concerns.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { scopeCandidates } from "../src/lib/evidence/scopes.ts";
import { semanticCheck, applySemantic } from "../src/lib/evidence/semantic.ts";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import { buildLedger } from "../src/lib/evidence/build.ts";
import { capabilityOptions } from "../src/lib/guide/scenario.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { buildSnapshot, variantOf } from "../src/lib/persist/snapshot.ts";
import type { Claim, Rejected } from "../src/lib/evidence/ledger.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { makePacket, mkSource } from "./helpers/packet.ts";
import { htmlToText } from "../src/lib/sources/store.ts";

beforeEach(() => resetClaimIds());

const SPEC = `openapi: 3.1.0
info:
  title: Acme
components:
  securitySchemes:
    OAuth2:
      type: oauth2
      flows:
        authorizationCode:
          authorizationUrl: https://acme.test/oauth
          scopes:
            games:read: Read your games
            "games:write": Create and change games
  schemas:
    Game:
      type: object`;

const MARKDOWN = `# Authorization
##### Required parameters
| Name | Description |
| ---- | ----------- |
| client_id | The unique client id of your application. |

##### Permission scopes
| Name | Description |
| ---- | ----------- |
| task:add | Grants permission to add new tasks. |
| data:read | Grants read-only access to application data. |

##### Legacy permission scopes
| Name | Description |
| ---- | ----------- |
| old:all | Grants everything to old applications. |`;

const packetWith = (...texts: string[]) => makePacket({ sources: texts.map((t, i) => mkSource(`src_${i}`, t)) });

test("scope definitions are read from an API description and from a Markdown permission table, with the exact row as evidence", () => {
  const c = scopeCandidates(packetWith(SPEC, MARKDOWN));
  assert.deepEqual(c.map((x) => x.gate!.scopes![0]), ["games:read", "games:write", "task:add", "data:read"], "parameter tables and legacy sections are ignored");
  const read = c[0]!;
  assert.equal(read.evidence[0]!.kind === "source" && read.evidence[0]!.quote, "games:read: Read your games");
  assert.equal(read.text, "Scope games:read: Read your games");
  assert.deepEqual([read.gate!.kind, read.gate!.capabilityId, read.component, read.origin], ["scope_mapping", "games_read", "scope_mappings", "code_rendered"]);
  const ctx = contextFromPacket(packetWith(SPEC, MARKDOWN), [], "2026-12-07");
  const v = validateCandidates(c, ctx);
  assert.equal(v.rejected.length, 0, JSON.stringify(v.rejected.map((r) => r.reasons)));
  assert.ok(v.claims.every((x) => x.critical && x.validation.outcome === "unvalidated"), "layers 1-4 pass; layer 5 is still required");
});

test("unofficial sources supply no scopes and the number extracted is bounded", () => {
  assert.equal(scopeCandidates(makePacket({ sources: [mkSource("src_x", SPEC, "unverified")] })).length, 0);
  const many = `##### Permission scopes\n| Name | Description |\n|---|---|\n${Array.from({ length: 40 }, (_, i) => `| s${i}:read | Read thing number ${i}. |`).join("\n")}`;
  assert.equal(scopeCandidates(packetWith(many)).length, 24);
});

test("one compact support check: decision claims first, scope rows without long context, cut-off replies keep what was judged", async () => {
  const packet = packetWith(SPEC);
  const ctx = contextFromPacket(packet, [], "2026-12-07");
  const scopes = validateCandidates(scopeCandidates(packet), ctx).claims;
  const gate = { ...gateClaim("mandatory_approval", "own_production"), validation: { ...scopes[0]!.validation } } as Claim;
  const llm = new FakeLlm((c) => {
    const id = [...c.user.matchAll(/^CLAIM (C-[0-9a-f]{8})/gm)].map((m) => m[1]!);
    const full = JSON.stringify({ results: id.map((claimId) => ({ claimId, textSupported: "yes", structureSupported: "yes", applicability: "ok", dates: "not_applicable" })), pairs: [] });
    return reply({ text: full.slice(0, full.lastIndexOf('{"claimId"') + 20) }); // the reply stops inside the last item
  });
  const r = await semanticCheck({ claims: [...scopes, gate], pairs: [], ctx, llm, timeoutMs: 25_000, onlyCritical: false, maxClaims: 48, maxChars: 90_000 });
  assert.equal(llm.calls.length, 1, "one batched check");
  const prompt = llm.calls[0]!.user;
  assert.ok(prompt.indexOf(gate.id) < prompt.indexOf(scopes[0]!.id), "decision claims come before scope rows");
  assert.ok(!prompt.slice(prompt.indexOf(scopes[0]!.id)).includes("context:"), "scope rows are sent compactly");
  assert.equal(llm.calls[0]!.maxTokens, 8000);
  assert.equal(r.status, "ok");
  assert.match(r.reason ?? "", /truncated_output_salvaged/);
  const applied = applySemantic([gate, ...scopes], r);
  assert.equal(applied.claims.find((c) => c.id === gate.id)!.validation.outcome, "validated");
  assert.ok(applied.claims.some((c) => c.validation.outcome === "unvalidated"), "the unjudged claim is never passed");
});

test("the ledger gains validated scopes, labelled with the provider's own description", async () => {
  const packet = packetWith(SPEC);
  const llm = new FakeLlm((c) => {
    if (c.purpose === "normalization") return reply({ text: JSON.stringify({ claims: [] }) });
    return reply({ text: JSON.stringify({ results: [...c.user.matchAll(/^CLAIM (C-[0-9a-f]{8})/gm)].map((m) => ({ claimId: m[1], textSupported: "yes", structureSupported: "yes", applicability: "ok", dates: "not_applicable" })), pairs: [] }) });
  });
  const ledger = await buildLedger(packet, { llm, evaluationDate: "2026-12-07" });
  assert.deepEqual(capabilityOptions(ledger).map((o) => [o.id, o.label]), [["games_read", "Read your games"], ["games_write", "Create and change games"]]);
  const g = buildGuide(ledger, {}, "2026-12-07");
  assert.equal(g.kind === "guide" && g.guide.questions[0]?.options.map((o) => o.label).join("|"), "Read your games|Create and change games");
});

const cap = (id: string) => gateClaim("scope_mapping", "any", { capabilityId: id, scopes: [`${id}.scope`] }, { field: "capabilities", text: `${id} needs ${id}.scope` });
const rejectedScope = (capabilityId?: string): Rejected => ({ key: "r1", text: "", critical: true, layer: 3, reasons: ["scope_not_in_quote"], gate: { route: "any", kind: "scope_mapping", ...(capabilityId ? { capabilityId } : {}) } });
const unresolvedOwn = (claims: Claim[], rejected: Rejected[], scenario: Record<string, string> = {}) => {
  const g = buildGuide(mkLedger(claims, { rejected }), scenario, "2026-12-07");
  if (g.kind !== "guide") throw new Error("no guide");
  return g.guide.routes.slice(0, 2).map((r) => r.unresolved.length);
};

test("a failed scope claim only affects the capability it concerns", () => {
  const claims = [cap("read"), cap("send")];
  assert.deepEqual(unresolvedOwn(claims, [rejectedScope("delete")]), [0, 0], "no capability selected");
  assert.deepEqual(unresolvedOwn(claims, [rejectedScope("delete")], { capability: "read" }), [0, 0], "another capability");
  assert.deepEqual(unresolvedOwn(claims, [rejectedScope("read")], { capability: "read" }), [1, 1], "the selected capability");
  assert.deepEqual(unresolvedOwn(claims, [rejectedScope()], { capability: "read" }), [1, 1], "cannot be attributed: it may concern the selection");
});

test("a failed managed-coverage claim does not affect the own-app routes", () => {
  const managed: Rejected = { key: "m", text: "", critical: true, layer: 5, reasons: ["x"], gate: { route: "any", kind: "managed_property" } };
  assert.deepEqual(unresolvedOwn([cap("read")], [managed]), [0, 0]);
});

test("many choices never make a snapshot too large to save: the question is dropped instead", () => {
  const claims = [mkClaim({ topic: "descriptive", critical: false, text: "x".repeat(400) }), ...Array.from({ length: 24 }, (_, i) => cap(`c${i}`))];
  const o = { reviewStatus: "ai_generated" as const, evaluationDate: "2026-12-07", now: new Date("2026-12-07T10:00:00Z"), pipeline: {} };
  const normal = buildSnapshot(mkLedger(claims), o);
  assert.equal(normal.kind === "snapshot" && Object.keys(normal.snapshot.variants).length, 25);
  // too small even with repeated content stored once
  const tight = buildSnapshot(mkLedger(claims), { ...o, maxBytes: 40_000 });
  assert.ok(tight.kind === "snapshot");
  if (tight.kind !== "snapshot") return;
  assert.deepEqual(Object.keys(tight.snapshot.variants), [""]);
  assert.deepEqual(variantOf(tight.snapshot, "")!.questions, []);
});

// ---- 2026-12-10, from the live Miro benchmark: scope tables published as HTML ----
test("scope tables from HTML pages are read: a Scope column, or a Name column under a plain Scopes title; other tables are not", () => {
  const page = htmlToText(`<h2>Scopes</h2><table><tr><th>Name</th><th>Description</th></tr><tr><td><code>boards:read</code></td><td>Read boards</td></tr><tr><td>boards:write</td><td>Modify boards</td></tr></table>`
    + `<h2>Request parameters</h2><table><tr><th>Name</th><th>Description</th></tr><tr><td>client_id</td><td>The client id of your app</td></tr></table>`
    + `<h3>Permissions</h3><table><tr><th>Scope</th><th>Description</th></tr><tr><td>identity:read</td><td>Read the user's identity</td></tr></table>`);
  const c = scopeCandidates(packetWith(page));
  assert.deepEqual(c.map((x) => x.gate!.scopes![0]), ["boards:read", "boards:write", "identity:read"], "the parameter table is not a scope table");
  assert.equal(c[0]!.evidence[0]!.kind === "source" && c[0]!.evidence[0]!.quote, "| boards:read | Read boards |");
  assert.deepEqual(validateCandidates(c, contextFromPacket(packetWith(page), [], "2026-12-10")).rejected, [], "the rows pass the code layers like any scope row");
});
