import { test } from "node:test";
import assert from "node:assert/strict";
import { validateClaims, extractMaterialNumbers, normalizeQuoteText, type Context } from "../src/packet/validate.ts";

// SYNTHETIC fixtures: invented texts used only to test validators. They are not evidence.
const ctx: Context = {
  sources: new Map([
    ["src_aaaaaaaaaaaa", { id: "src_aaaaaaaaaaaa", sourceClass: "official", text:
      "Beginning August 11, 2025, the minimum number of active workspace installations required is 5. Starting July 2026 this threshold increases to 10 workspaces. The fee is $1,000 per year." }],
    ["src_bbbbbbbbbbbb", { id: "src_bbbbbbbbbbbb", sourceClass: "third-party", text:
      "A developer reported on a community forum that approval took 22 business days in total." }],
    ["src_cccccccccccc", { id: "src_cccccccccccc", sourceClass: "official", text:
      "Apps requesting restricted scopes must complete a security assessment before production use." }],
  ]),
  observations: new Map([["E-1-1", { id: "E-1-1", numberKeys: ["200", "2000"] }]]),
};

const Q_A = "minimum number of active workspace installations required is 5";
const Q_FEE = "The fee is $1,000 per year";
const Q_B = "approval took 22 business days in total";
const Q_C = "must complete a security assessment before production use";

function claim(over: Record<string, unknown>) {
  return { claimId: "c1", text: "placeholder", label: "Sourced", evidence: [], status: "current", ...over };
}
const src = (sourceId: string, quote: string) => ({ kind: "source", sourceId, quote });
const run = (c: unknown) => validateClaims({ claims: [c] }, ctx);
function layerOf(c: unknown): number | null {
  const r = run(c);
  return r.rejections[0]?.layer ?? null;
}

// ----- positives -----
test("positive: Sourced claim with an official quote bound to its own source passes", () => {
  const r = run(claim({ text: "The minimum number of active workspace installations required is 5.", evidence: [src("src_aaaaaaaaaaaa", Q_A)] }));
  assert.deepEqual(r.rejections, []);
  assert.equal(r.accepted.length, 1);
});
test("positive: quote matching survives NBSP and whitespace differences", () => {
  const r = run(claim({ text: "Starting July 2026 the threshold increases to 10 workspaces.", evidence: [src("src_aaaaaaaaaaaa", "Starting July 2026 this threshold  increases to 10 workspaces")] }));
  assert.deepEqual(r.rejections, []);
});
test("positive: number formatting 1,000 vs 1000 is normalised", () => {
  const r = run(claim({ text: "The fee is $1000 per year.", evidence: [src("src_aaaaaaaaaaaa", Q_FEE)] }));
  assert.deepEqual(r.rejections, []);
});
test("positive: Tested claim with an existing observation passes; numbers may be backed by the observation", () => {
  const r = run(claim({ label: "Tested", text: "The endpoint returned 200 for the toolkit request.", evidence: [{ kind: "observation", observationId: "E-1-1" }] }));
  assert.deepEqual(r.rejections, []);
});
test("positive: Reported claim with a third-party quote passes", () => {
  const r = run(claim({ label: "Reported", text: "A developer reported approval took 22 business days.", evidence: [src("src_bbbbbbbbbbbb", Q_B)] }));
  assert.deepEqual(r.rejections, []);
});
test("positive: legitimate Unknown with a gap and no evidence is accepted", () => {
  const r = run(claim({ label: "Unknown", text: "Approval wait for production is not established.", evidence: [], gap: "No retrieved source states a wait." }));
  assert.deepEqual(r.rejections, []);
  assert.equal(r.accepted.length, 1);
});

// ----- negatives: each must be rejected by the intended layer -----
test("negative L1: wrong type", () => assert.equal(layerOf(claim({ text: 42 })), 1));
test("negative L1: missing required field", () => {
  const c: Record<string, unknown> = claim({ evidence: [] });
  delete c["label"];
  assert.equal(layerOf(c), 1);
});
test("negative L1: unknown label value", () => assert.equal(layerOf(claim({ label: "Verified" })), 1));
test("negative L1: model-supplied numbers[] is not part of the schema (strict)", () => {
  assert.equal(layerOf(claim({ numbers: ["5"], evidence: [src("src_aaaaaaaaaaaa", Q_A)] })), 1);
});
test("negative L2: Tested without an observation (source-only evidence)", () => {
  assert.equal(layerOf(claim({ label: "Tested", text: "It worked.", evidence: [src("src_aaaaaaaaaaaa", Q_A)] })), 2);
});
test("negative L2: Tested with no evidence at all", () => assert.equal(layerOf(claim({ label: "Tested", text: "It worked.", evidence: [] })), 2));
test("negative L2: Sourced without any source quote", () => assert.equal(layerOf(claim({ label: "Sourced", text: "Something.", evidence: [] })), 2));
test("negative L2: Sourced resting only on a third-party source", () => {
  assert.equal(layerOf(claim({ label: "Sourced", text: "Approval took 22 business days.", evidence: [src("src_bbbbbbbbbbbb", Q_B)] })), 2);
});
test("negative L2: Reported resting on an official source only", () => {
  assert.equal(layerOf(claim({ label: "Reported", text: "Restricted scopes need an assessment.", evidence: [src("src_cccccccccccc", Q_C)] })), 2);
});
test("negative L2: Unknown without a gap explanation", () => assert.equal(layerOf(claim({ label: "Unknown", text: "Not known.", evidence: [] })), 2));
test("negative L3: invented source ID", () => {
  assert.equal(layerOf(claim({ text: "The minimum is 5.", evidence: [src("src_zzzzzzzzzzzz", Q_A)] })), 3);
});
test("negative L3: invented observation ID", () => {
  assert.equal(layerOf(claim({ label: "Tested", text: "It returned 200.", evidence: [{ kind: "observation", observationId: "E-9-9" }] })), 3);
});
test("negative L4: quote that exists only in another source is rejected when cited as the wrong source", () => {
  assert.equal(layerOf(claim({ text: "Approval took 22 business days.", label: "Sourced", evidence: [src("src_cccccccccccc", Q_B)] })), 4);
});
test("negative L4: quote absent from every source", () => {
  assert.equal(layerOf(claim({ text: "The threshold is 5.", evidence: [src("src_aaaaaaaaaaaa", "the threshold was never raised above five workspaces")] })), 4);
});
test("negative L4: trivially short quote is rejected", () => {
  assert.equal(layerOf(claim({ text: "Five.", evidence: [src("src_aaaaaaaaaaaa", "5")] })), 4);
});
test("negative L5: number in claim text missing from the cited quote", () => {
  assert.equal(layerOf(claim({ text: "The minimum number of active workspace installations required is 7.", evidence: [src("src_aaaaaaaaaaaa", Q_A)] })), 5);
});
test("negative L5: number the model 'forgot to list' is still caught because code extracts it from the text", () => {
  assert.equal(layerOf(claim({ text: "The fee is $20,000 per year.", evidence: [src("src_aaaaaaaaaaaa", Q_FEE)] })), 5);
});
test("negative L5: date in claim text not present in the quote", () => {
  assert.equal(layerOf(claim({ text: "The change took effect on 2025-09-01.", evidence: [src("src_aaaaaaaaaaaa", Q_A)] })), 5);
});

test("positive: a bare year in the claim is supported when the quote contains a full date in that year", () => {
  const r = run(claim({ text: "A 2025 change lowered the install minimum.", evidence: [src("src_aaaaaaaaaaaa", "Beginning August 11, 2025, the minimum number of active workspace installations required is 5")] }));
  assert.deepEqual(r.rejections, []);
});
test("positive: a month-year in the claim is supported by a full date in that month", () => {
  const r = run(claim({ text: "Remove fragments before February 2027.", evidence: [src("src_aaaaaaaaaaaa", "Beginning August 11, 2025, the minimum number of active workspace installations required is 5")] }));
  assert.equal(r.rejections[0]?.layer, 5); // wrong month: August 2025 is not February 2027
  const ok = run(claim({ text: "The minimum applies from August 2025.", evidence: [src("src_aaaaaaaaaaaa", "Beginning August 11, 2025, the minimum number of active workspace installations required is 5")] }));
  assert.deepEqual(ok.rejections, []);
});
test("negative L5: a bare year absent from the quote is still rejected", () => {
  assert.equal(layerOf(claim({ text: "A 2024 change lowered the install minimum.", evidence: [src("src_aaaaaaaaaaaa", "Beginning August 11, 2025, the minimum number of active workspace installations required is 5")] })), 5);
});

// ----- helpers -----
test("extractMaterialNumbers pulls currency, percentages, counts-with-units and dates from claim text", () => {
  const keys = extractMaterialNumbers("Fees of $1,000 apply; 25% of 12 workspaces within 30 days from August 11, 2025 (also 2026-07-01).");
  for (const k of ["1000", "25", "12", "30", "date:2025-08-11", "date:2026-07-01"]) assert.ok(keys.includes(k), `missing ${k} in ${keys.join(",")}`);
});
test("extractMaterialNumbers ignores version-like and ordinal noise", () => {
  const keys = extractMaterialNumbers("Use API v3.1 in step 2 of the guide.");
  assert.deepEqual(keys, []);
});
test("normalizeQuoteText folds curly quotes, dashes, NBSP and whitespace", () => {
  assert.equal(normalizeQuoteText("It’s  a “test” – ok"), "It's a \"test\" - ok");
});
test("multiple claims are validated independently", () => {
  const good = claim({ claimId: "g", text: "The minimum is 5.", evidence: [src("src_aaaaaaaaaaaa", Q_A)] });
  const bad = claim({ claimId: "b", text: "Fee 9.", label: "Tested", evidence: [] });
  const r = validateClaims({ claims: [good, bad] }, ctx);
  assert.equal(r.accepted.length, 1);
  assert.equal(r.rejections.length, 1);
  assert.equal(r.rejections[0]!.claimId, "b");
});
