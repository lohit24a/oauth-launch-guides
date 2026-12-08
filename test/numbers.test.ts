// Material numbers (KB-NUM-01): code reads numbers and dates; a number in a claim must be supported by its own quote.
import { test } from "node:test";
import assert from "node:assert/strict";
import { extractMaterialNumbers, quoteKeySet } from "../src/lib/evidence/numbers.ts";
import { effectiveDate } from "../src/lib/evidence/policy.ts";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import { SRC, makePacket, mkSource } from "./helpers/packet.ts";

test("ordinal dates are read as dates (Spotify: 'as of May 15th 2025')", () => {
  assert.deepEqual(extractMaterialNumbers("Please note that as of May 15th 2025, only organizations are accepted."), ["date:2025-05-15"]);
  assert.deepEqual(extractMaterialNumbers("Starting 15th May 2025 and from May 1st, 2025").sort(), ["date:2025-05-01", "date:2025-05-15"]);
  assert.deepEqual(effectiveDate("May 15th 2025"), { iso: "2025-05-15", precision: "day" });
});

test("thousands written with k are numbers, so they are checked against the quote", () => {
  assert.deepEqual(extractMaterialNumbers("at least 250k MAUs and 1.5K installs"), ["250000", "1500"]);
  assert.ok(quoteKeySet("Maintaining a minimum of active users (at least 250,000 MAUs)").has("250000"));
});

const QUOTE = "Implementation requirements: Maintaining a minimum of active users (at least 250k MAUs). Please note that as of May 15th 2025, only organizations are accepted.";
const ctx = contextFromPacket(makePacket({ sources: [mkSource(SRC.official, QUOTE)] }), [], "2026-12-08");
const claim = (text: string, quote: string, policy?: Record<string, string>) => ({ key: "k", field: "production", topic: "descriptive", text, evidence: [{ kind: "source", sourceId: SRC.official, quote }], ...(policy ? { policy } : {}), origin: "normalization" });

test("layer 3: a supported 250k passes, an invented figure does not, and an ordinal effective date parses", () => {
  assert.equal(validateCandidates([claim("Partners need at least 250k monthly active users.", QUOTE)], ctx).claims.length, 1);
  assert.match(validateCandidates([claim("Partners need at least 500k monthly active users.", QUOTE)], ctx).rejected[0]?.reasons[0] ?? "", /number_not_supported/);
  const dated = validateCandidates([claim("Only organizations are accepted.", "as of May 15th 2025, only organizations are accepted.", { status: "current", effectiveAt: "May 15th 2025" })], ctx);
  assert.equal(dated.claims.length, 1, JSON.stringify(dated.rejected));
});

test("a duration written in words supports the same figure (Spotify: 'up to six weeks', 2026-12-08 replay)", () => {
  assert.ok(quoteKeySet("This review process can take up to six weeks.").has("6"));
  assert.ok(quoteKeySet("It usually takes two to three business days.").has("2"));
  assert.ok(quoteKeySet("It usually takes two to three business days.").has("3"));
  // a number word that is not a duration supports nothing
  assert.ok(!quoteKeySet("must exactly match one of the values you entered").has("1"));
});

test("layer 3: a stated wait in words passes with its own figure and rejects an invented one", () => {
  const WAIT = "The app review team will review the information that you have provided. This review process can take up to six weeks.";
  const c2 = contextFromPacket(makePacket({ sources: [mkSource(SRC.official, WAIT)] }), [], "2026-12-08");
  const wait = (max: number) => ({ key: "w", field: "time", topic: "timeline", text: "The app review process can take up to six weeks.", component: "waiting_range", evidence: [{ kind: "source", sourceId: SRC.official, quote: WAIT }], gate: { route: "own_production", kind: "wait_time", stage: "production_ready", total: false, range: { max, unit: "weeks" } }, origin: "normalization" });
  const ok = validateCandidates([wait(6)], c2);
  assert.equal(ok.claims.length, 1, JSON.stringify(ok.rejected));
  assert.match(validateCandidates([wait(8)], c2).rejected[0]?.reasons.join(";") ?? "", /range_not_in_quote/);
});
