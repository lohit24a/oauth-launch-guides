import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { capabilityOptions, matchWhen, parseScenario, serializeScenario } from "../src/lib/guide/scenario.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import type { Guide } from "../src/lib/guide/types.ts";
import { gateClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";

beforeEach(() => resetClaimIds());
const D = "2026-12-06";
const cap = (id: string, scopes: string[], over: Parameters<typeof gateClaim>[3] = {}) => gateClaim("scope_mapping", "any", { capabilityId: id, scopes }, { field: "capabilities", text: `${id} needs ${scopes.join(", ")}`, ...over });
const guideOf = (claims: ReturnType<typeof gateClaim>[], scenario = {}, mode: "live" | "curated" = "live"): Guide => {
  const r = buildGuide(mkLedger(claims), scenario, D, { mode });
  if (r.kind !== "guide") throw new Error("no guide");
  return r.guide;
};

test("matchWhen: match, no_match and unresolved per answered dimension", () => {
  assert.equal(matchWhen(undefined, {}), "match");
  assert.equal(matchWhen({ audience: ["public"] }, {}), "unresolved");
  assert.equal(matchWhen({ audience: ["public"] }, { audience: "public" }), "match");
  assert.equal(matchWhen({ audience: ["public"] }, { audience: "developer" }), "no_match");
  assert.equal(matchWhen({ audience: ["public"], data: ["server"] }, { audience: "public" }), "unresolved");
  assert.equal(matchWhen({ audience: ["public"], data: ["server"] }, { audience: "developer" }), "no_match", "an excluded dimension wins over an unanswered one");
});

test("answers are strictly typed and serializable for share links (storage is Phase 2D)", () => {
  assert.deepEqual(parseScenario({ capability: "send", audience: "public" }), { capability: "send", audience: "public" });
  assert.throws(() => parseScenario({ audience: "everyone" }));
  assert.throws(() => parseScenario({ extra: 1 }));
  assert.equal(serializeScenario({ capability: "send mail", audience: "public", data: "server" }), "capability=send%20mail&audience=public&data=server");
  assert.equal(serializeScenario({}), "");
});

test("R5 the live capability question is offered when selections change scopes, even with identical verdicts and timelines", () => {
  const claims = [cap("send", ["mail.send"]), cap("read", ["mail.read"])];
  const g = guideOf(claims);
  assert.equal(g.questions.length, 1);
  assert.equal(g.questions[0]!.id, "capability");
  assert.deepEqual(g.questions[0]!.options.map((o) => o.id), ["read", "send"]);
  assert.deepEqual(g.capabilities.options.map((o) => o.scopes), [["mail.read"], ["mail.send"]], "unanswered => the supported range of capability mappings");
  assert.ok(g.assumptions.some((a) => a.id === "capability_unanswered"));
});

test("R5 options identical in scopes, prerequisites, approvals, steps, verdicts and timelines do not trigger a question; neither does a single option", () => {
  assert.equal(guideOf([cap("send", ["mail.send"]), cap("compose", ["mail.send"])]).questions.length, 0);
  assert.equal(guideOf([cap("send", ["mail.send"])]).questions.length, 0);
  assert.equal(guideOf([]).questions.length, 0);
});

test("R5 options that differ only in approvals or prerequisites still trigger the question", () => {
  const claims = [cap("send", ["mail.send"]), cap("read", ["mail.send"]), gateClaim("mandatory_approval", "own_production", {}, { conditions: { when: { capability: ["read"] } } })];
  assert.equal(guideOf(claims).questions.length, 1);
  const g = guideOf(claims, { capability: "read" });
  assert.equal(g.routes.find((r) => r.route === "own_production")!.verdict, "approval_required");
  const send = guideOf(claims, { capability: "send" });
  assert.equal(send.routes.find((r) => r.route === "own_production")!.verdict, "unknown", "the approval does not apply to this capability");
});

test("only validated, currently effective mappings count; live mode never asks audience or data", () => {
  const upcomingMap = cap("delete", ["mail.delete"], { policy: { status: "upcoming", effectiveAt: "2027-03-03" } });
  const unval = { ...cap("modify", ["mail.modify"]), validation: { layers: { schema: "pass", source: "pass", quote_numeric: "pass", observation: "n/a", semantic: "not_run" }, outcome: "unvalidated", reasons: ["semantic_failed"] } } as ReturnType<typeof cap>;
  assert.equal(capabilityOptions(mkLedger([cap("send", ["mail.send"]), upcomingMap, unval])).length, 1);
  const claims = [cap("send", ["mail.send"]), cap("read", ["mail.read"]),
    gateClaim("mandatory_approval", "own_production", {}, { conditions: { when: { audience: ["public"] } } }),
    gateClaim("route_available", "own_production", {}, { conditions: { when: { audience: ["developer"] } } })];
  assert.deepEqual(guideOf(claims, {}, "live").questions.map((q) => q.id), ["capability"]);
  assert.deepEqual(guideOf(claims, {}, "curated").questions.map((q) => q.id), ["capability", "audience"]);
  assert.ok(guideOf(claims, {}, "live").assumptions.some((a) => a.id === "audience_unanswered"), "audience is explained, not asked, in live guides");
});

test("scenario changes are pure re-evaluations of one ledger and are reproducible", () => {
  const claims = [cap("send", ["mail.send"]), cap("read", ["mail.read"]), gateClaim("mandatory_approval", "own_production", {}, { conditions: { when: { capability: ["read"] } } })];
  const ledger = mkLedger(claims);
  const frozen = JSON.stringify(ledger);
  const a = buildGuide(ledger, { capability: "read" }, D);
  const b = buildGuide(ledger, { capability: "send" }, D);
  assert.notDeepEqual(a, b);
  assert.equal(JSON.stringify(ledger), frozen, "the ledger is never mutated");
  assert.deepEqual(buildGuide(ledger, { capability: "read" }, D), a);
});
