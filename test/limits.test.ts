// Operational limits (R5, owner decision 2026-12-10): token lifetimes, rate limits and quotas are optional claims
// inside the ten fields. Each figure, unit, window, scope and tier must be in the quote; none credits a component.
import { test } from "node:test";
import assert from "node:assert/strict";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import { ClaimSchema } from "../src/lib/evidence/ledger.ts";
import { makePacket, mkSource, SRC, OFFICIAL_TEXT } from "./helpers/packet.ts";

const LIMITS = "Access tokens expire after 60 minutes. Refresh tokens remain valid for 60 days. Free members can make 25 API requests per minute. The upload endpoint allows 200 requests per hour.";
const LSRC = "src_eeeeeeeeeeee";
const packet = makePacket({ sources: [mkSource(SRC.official, OFFICIAL_TEXT), mkSource(LSRC, LIMITS)] });
const ctx = contextFromPacket(packet, [], "2026-12-06");
const q = (quote: string) => [{ kind: "source" as const, sourceId: LSRC, quote }];
const lim = (over: Record<string, unknown>, quote: string, text: string, field = "authentication") => ({ key: `l-${Math.random()}`, field, topic: "operational_limit", text, evidence: q(quote), limit: over });
const one = (c: unknown) => validateCandidates([c], ctx);

test("an operational limit passes only when its figure, unit, window, scope and tier are all in the quote", () => {
  const token = one(lim({ metric: "access_token_lifetime", value: 60, unit: "minutes" }, "Access tokens expire after 60 minutes.", "Access tokens expire after 60 minutes."));
  assert.equal(token.rejected.length, 0, JSON.stringify(token.rejected));
  const c = token.claims[0]!;
  assert.equal(c.limit?.value, 60);
  assert.equal(c.component, undefined, "a limit never credits a field component");
  assert.equal(c.critical, false, "not decision-bearing");
  assert.equal(ClaimSchema.safeParse(c).success, true);
  const rate = one(lim({ metric: "rate_limit", value: 25, unit: "requests", per: "minute", tier: "Free members" }, "Free members can make 25 API requests per minute.", "Free members can make 25 API requests per minute.", "production"));
  assert.equal(rate.rejected.length, 0, JSON.stringify(rate.rejected));
  const upload = one(lim({ metric: "rate_limit", value: 200, unit: "requests", per: "hour", scope: "upload endpoint" }, "The upload endpoint allows 200 requests per hour.", "The upload endpoint allows 200 requests per hour.", "production"));
  assert.equal(upload.rejected.length, 0, "an endpoint-specific limit keeps its scope");
  const reasons = (c: unknown) => one(c).rejected[0]?.reasons.join(",") ?? "";
  assert.match(reasons(lim({ metric: "access_token_lifetime", value: 90, unit: "minutes" }, "Access tokens expire after 60 minutes.", "Access tokens expire after 60 minutes.")), /limit_value_not_in_quote/);
  assert.match(reasons(lim({ metric: "access_token_lifetime", value: 60, unit: "hours" }, "Access tokens expire after 60 minutes.", "Access tokens expire after 60 minutes.")), /limit_unit_not_in_quote/);
  assert.match(reasons(lim({ metric: "rate_limit", value: 25, unit: "requests", per: "hour" }, "Free members can make 25 API requests per minute.", "Free members can make 25 API requests per minute.")), /limit_window_not_in_quote/);
  assert.match(reasons(lim({ metric: "rate_limit", value: 200, unit: "requests", per: "hour", scope: "search endpoint" }, "The upload endpoint allows 200 requests per hour.", "The upload endpoint allows 200 requests per hour.")), /limit_scope_not_in_quote/, "an endpoint limit is never moved to another endpoint");
  assert.match(reasons(lim({ metric: "rate_limit", value: 25, unit: "requests", per: "minute", tier: "Enterprise" }, "Free members can make 25 API requests per minute.", "Free members can make 25 API requests per minute.")), /limit_tier_not_in_quote/);
  assert.match(reasons({ ...lim({ metric: "rate_limit", value: 25, unit: "requests", per: "minute" }, "Free members can make 25 API requests per minute.", "Free members can make 25 API requests per minute."), component: "connection_user_caps", componentStatus: "satisfied" }), /limit_cannot_credit_component/);
});

import { normalizePacket } from "../src/lib/evidence/normalize.ts";
import { unresolvedField } from "./helpers/packet.ts";
import { FakeLlm, reply } from "./helpers/llm.ts";
import { asCited } from "./helpers/model.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { documentedLimits } from "../src/lib/guide/present.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { mkClaim } from "./helpers/claims.ts";
import type { Guide } from "../src/lib/guide/types.ts";

test("normalization maps a token-lifetime finding to an operational limit with no component; the prompt says how", async () => {
  const p = makePacket({ sources: [mkSource(SRC.official, OFFICIAL_TEXT), mkSource(LSRC, LIMITS)] });
  const auth = unresolvedField("authentication");
  auth.findings = [{ id: "A1", text: "Access tokens expire after 60 minutes.", evidence: { kind: "source", sourceId: LSRC, quote: "Access tokens expire after 60 minutes." } }];
  p.fields = p.fields.map((f) => (f.field === "authentication" ? auth : f));
  const none = { kind: "none", route: "any", requirement: "", optional: false, stage: "none", total: false, rangeMin: 0, rangeMax: 0, rangeUnit: "none", capabilityId: "", scopes: [], property: 0, value: "none" };
  const item = { key: "tok", field: "authentication", topic: "operational_limit", text: "Access tokens expire after 60 minutes.", evidence: [{ sourceId: LSRC, quote: "Access tokens expire after 60 minutes." }], gate: none, component: "supported_methods", componentStatus: "satisfied", appliesTo: "", when: { capability: [], audience: [], data: [] }, policy: { status: "current", publishedAt: "", effectiveAt: "", supersededByKey: "" }, findingId: "A1", limit: { metric: "access_token_lifetime", value: 60, unit: "minutes", per: "none", scope: "", tier: "" } };
  const llm = new FakeLlm((x) => reply({ text: JSON.stringify({ claims: asCited(x.user, [item]) }) }));
  const r = await normalizePacket(p, contextFromPacket(p, [], "2026-12-06"), llm, { timeoutMs: 1000 });
  const c = (r.candidates as Array<{ topic: string; limit?: unknown; component?: string }>)[0]!;
  assert.equal(c.topic, "operational_limit");
  assert.deepEqual(c.limit, { metric: "access_token_lifetime", value: 60, unit: "minutes" });
  assert.equal(c.component, undefined, "a limit never takes a component credit, even if the model offers one");
  const sys = llm.calls[0]!.system;
  assert.match(sys, /operational_limit/);
  assert.match(sys, /reserved right to review|reserves the right/i);
  const schema = llm.calls[0]!.jsonSchema as { properties: { claims: { items: { required: string[] } } } };
  assert.ok(schema.properties.claims.items.required.includes("limit"), "strict structured output: every key is required");
});

test("operational limits appear under Limits and caps with their scope and tier, and only when validated", () => {
  const limit = (text: string, l: Record<string, unknown>, over: Record<string, unknown> = {}) => mkClaim({ field: "production", topic: "operational_limit", text, critical: false, limit: l as never, evidence: [{ kind: "source", sourceId: LSRC, quote: text, retrievedAt: "2026-12-06T10:00:00.000Z" }], ...over });
  const ledger = mkLedger([
    limit("The upload endpoint allows 200 requests per hour.", { metric: "rate_limit", value: 200, unit: "requests", per: "hour", scope: "upload endpoint" }),
    limit("Free members can make 25 API requests per minute.", { metric: "rate_limit", value: 25, unit: "requests", per: "minute", tier: "Free members" }),
    limit("Refresh tokens remain valid for 60 days.", { metric: "refresh_token_lifetime", value: 60, unit: "days" }, { validation: { layers: { schema: "pass", source: "pass", quote_numeric: "pass", observation: "n/a", semantic: "fail" }, outcome: "rejected", reasons: [] } }),
  ]);
  const built = buildGuide(ledger, {}, "2026-12-06", { mode: "live" });
  assert.equal(built.kind, "guide");
  const g = (built as { guide: Guide }).guide;
  const shown = documentedLimits(g).map((x) => x.text);
  assert.ok(shown.some((t) => t.includes("200 requests per hour") && /upload endpoint/.test(t)), shown.join(" | "));
  assert.ok(shown.some((t) => t.includes("25 API requests per minute")));
  assert.ok(!shown.some((t) => t.includes("Refresh tokens")), "an unvalidated limit is not shown");
});

test("a requirement narrowed to one capability must name that capability in its quote (layer 3)", () => {
  const appr = (capabilityId: string, quote: string) => one({ key: `a-${capabilityId}`, field: "production", topic: "gate", text: quote, evidence: q(quote), gate: { kind: "mandatory_approval", route: "own_production", capabilityId } });
  assert.match(appr("upload", "Free members can make 25 API requests per minute.").rejected[0]?.reasons.join(",") ?? "", /capability_not_in_quote/);
  assert.equal(appr("upload_endpoint", "The upload endpoint allows 200 requests per hour.").rejected.filter((r) => r.layer === 3).length, 0);
});

test("the spend guard reports the money a new call could still reserve, net of the validation hold and the 50% search rule", async () => {
  const { BudgetGuard } = await import("../src/lib/claude/budgetGuard.ts");
  const g = new BudgetGuard(1.5);
  g.setHold({ usd: 0.4, requests: 3 });
  assert.equal(Number(g.remainingUsd().toFixed(4)), 1.1);
  g.injectSpend(0.8);
  assert.equal(Number(g.remainingUsd().toFixed(4)), 0.3);
  assert.equal(g.remainingUsd({ search: true }), 0, "past half the cap, searches are refused anyway");
});
