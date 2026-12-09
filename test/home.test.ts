// Homepage builders (Phase 4B): the demonstration and the library are computed from the reviewed guides with the existing
// buildGuide and launchPath, and add no rules of their own. Negative controls: no timing on cards, no truncated verdict, no
// approval placed at the wrong stage, nothing but the three reviewed guides.
import { test } from "node:test";
import assert from "node:assert/strict";
import { productionCurated } from "../src/lib/curated/registry.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { scenarioUrlFor } from "../src/lib/guide/scenarioUrl.ts";
import { CARD_VERDICT_MAX, cardVerdict, demoKey, demoModel, evidenceExample, libraryCard } from "../src/lib/guide/home.ts";
import { launchPath, verdictParts } from "../src/lib/guide/view.ts";

const curated = () => productionCurated().list();
const guideOf = (slug: string) => curated().find((c) => c.slug === slug)!;
const build = (slug: string, scenario: Record<string, string> = {}) => {
  const c = guideOf(slug);
  const r = buildGuide(c.ledger, scenario, c.evaluationDate, { mode: "curated", reviewed: true });
  if (r.kind !== "guide") throw new Error("no guide");
  return r.guide;
};
const TODAY = "2026-12-09";

test("the library is exactly the reviewed guides, each with a link, a status and no timing values", () => {
  const cards = curated().map((c) => libraryCard(c, TODAY)!);
  assert.deepEqual(cards.map((c) => c.slug).sort(), ["github-oauth-apps", "gmail", "slack"]);
  for (const c of cards) {
    assert.equal(c.href, `/guides/${c.slug}`);
    assert.match(c.reviewedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.doesNotMatch(JSON.stringify(c), /hands-on|external wait|business days|\bweeks?\b/i, `${c.slug}: durations belong to the guide`);
    assert.ok(c.stages.length === 2 && c.stages[0]!.title === "Testing");
    assert.match(c.statement, /change what you can test, what needs approval and what blocks launch/);
  }
});

test("a verdict appears on a card only in full; a long one is replaced by a descriptive preview, never cut", () => {
  const short = cardVerdict("Testing: possible with conditions. Public launch: depends on your answers.", "Acme", ["capability", "audience"]);
  assert.deepEqual(short.verdict, { headline: "Testing: possible with conditions. Public launch: depends on your answers.", more: [] });
  assert.equal(short.descriptive, null);
  const longText = `${"A very long statement about approval. ".repeat(12)}If a condition holds: ${"more detail ".repeat(20)}`;
  const long = cardVerdict(`Acme: ${longText}`, "Acme", ["capability", "audience"]);
  assert.equal(long.verdict, null);
  assert.match(long.descriptive ?? "", /depends on what your agent needs to do and who connects; open the guide for the decision and its conditions/i);
  for (const c of curated().map((x) => libraryCard(x, TODAY)!)) {
    if (c.verdict) {
      const full = [c.verdict.headline, ...c.verdict.more].join(" ");
      assert.ok(full.length <= CARD_VERDICT_MAX, c.slug);
      const base = build(c.slug);
      const p = verdictParts(base.verdict.sentence, base.identity.canonicalName);
      assert.equal(full, [p.headline, ...p.more].join(" "), `${c.slug}: nothing is dropped or reworded`);
    } else assert.ok(c.descriptive, `${c.slug}: a descriptive preview replaces the verdict`);
  }
});

test("approvals are named at the stage they apply to: testing is never described as launch", () => {
  const slack = libraryCard(guideOf("slack"), TODAY)!;
  const test = slack.stages.find((s) => s.title === "Testing")!;
  const launch = slack.stages.find((s) => s.title !== "Testing")!;
  assert.match(test.gate?.owners.join(" ") ?? "", /administrator/i);
  assert.doesNotMatch(test.gate?.owners.join(" ") ?? "", /provider/i, "the provider's commercial-distribution approval is not a testing approval");
  assert.match(launch.gate?.owners.join(" ") ?? "", /provider/i);
  const gmail = libraryCard(guideOf("gmail"), TODAY)!;
  assert.equal(gmail.stages.find((s) => s.title === "Testing")!.gate, undefined, "no testing gate is invented");
  assert.ok(gmail.stages.find((s) => s.title !== "Testing")!.gate, "the launch gate is shown");
  for (const c of curated().map((x) => libraryCard(x, TODAY)!)) for (const s of c.stages) if (s.gate) assert.ok(s.gate.title.length > 0 && Array.isArray(s.gate.owners));
});

test("the demonstration holds every supported Gmail capability and audience variant, each equal to the guide's own result", () => {
  const m = demoModel(guideOf("gmail"))!;
  assert.equal(m.slug, "gmail");
  assert.equal(m.capability.length, 3);
  assert.equal(m.audience.length, 3);
  assert.equal(Object.keys(m.variants).length, 16);
  assert.equal(m.defaultKey, "|");
  assert.ok(m.capability.every((o) => o.label.length > 0 && !o.label.endsWith("…") || o.label.length > 60), "labels are shown in full");
  for (const cap of [undefined, ...m.capability.map((o) => o.id)]) for (const aud of [undefined, ...m.audience.map((o) => o.id)]) {
    const v = m.variants[demoKey(cap, aud)]!;
    const scenario = { ...(cap ? { capability: cap } : {}), ...(aud ? { audience: aud } : {}) };
    const g = build("gmail", scenario);
    const p = verdictParts(g.verdict.sentence, g.identity.canonicalName);
    assert.equal([v.headline, ...v.more].join(" "), [p.headline, ...p.more].join(" "), "verdict text is the guide's, qualifications kept");
    assert.equal(v.href, scenarioUrlFor("/guides/gmail", scenario));
    const path = launchPath(g);
    assert.deepEqual(v.nodes.map((n) => [n.id, n.state, n.title, n.gate?.state ?? null]), path.nodes.map((n) => [n.id, n.state, n.title, n.gate?.state ?? null]), "the adaptive launch path, not a fixed one");
    assert.deepEqual(v.notes, path.notes.map((n) => n.text));
    assert.equal(v.blocker, g.verdict.biggestBlocker?.text ?? null);
    assert.ok(v.assumptions.some((a) => /Data handling not selected/.test(a)), "the guide's own data-handling condition is kept");
  }
});

test("some variants show no gate and some show an approval at launch; the payload carries no ledger", () => {
  const m = demoModel(guideOf("gmail"))!;
  const vs = Object.values(m.variants);
  assert.ok(vs.some((v) => v.nodes.every((n) => !n.gate)), "a variant without a gate shows none");
  assert.ok(vs.some((v) => v.nodes.some((n) => n.id === "launch" && n.gate && (n.gate.state === "gated" || n.gate.state === "conditions"))), "a launch approval appears at launch");
  const text = JSON.stringify(m);
  assert.doesNotMatch(text, /claimIds|"quote"|sha256|ledger/i);
  assert.ok(text.length < 60_000, `${text.length} bytes`);
});

test("the evidence example is a real quotation from a reviewed guide with an https source", () => {
  const ex = evidenceExample(guideOf("gmail"))!;
  assert.ok(ex);
  assert.equal(ex.href, "/guides/gmail#decision");
  const quote = ex.view.items.find((i) => i.kind === "quote");
  assert.ok(quote && quote.kind === "quote" && quote.quote.length > 20 && quote.url?.startsWith("https://"));
  assert.ok(["Sourced", "Tested", "Reported"].includes(ex.view.label));
});
