// The first screen answers the questions a person came with, and the checklists, provider questions and Markdown copy
// say nothing the stored guide does not.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildGuide } from "../src/lib/guide/build.ts";
import { checklists, guideMarkdown, providerQuestions, quickAnswers } from "../src/lib/guide/answers.ts";
import type { Claim } from "../src/lib/evidence/ledger.ts";
import { gateClaim, mkClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { SRC } from "./helpers/packet.ts";

beforeEach(() => resetClaimIds());
const D = "2026-12-08";
const at = (quote: string) => [{ kind: "source" as const, sourceId: SRC.official, quote, retrievedAt: "2026-12-06T10:00:00.000Z" }];
const REFS = [{ id: SRC.official, url: "https://developers.acme.test/docs/oauth", class: "official" as const }];
const credential = () => gateClaim("route_available", "any", { mechanism: "oauth_app" }, { field: "registration", component: "registration_path", text: "Create an app in the Developer Portal.", evidence: at("Create an app in the Developer Portal to receive a client id.") });
const sandbox = () => mkClaim({ field: "testing", topic: "test_access", text: "A sandbox is available for testing before review.", component: "test_access", evidence: at("Every app gets a sandbox for testing before review.") });
const review = (extra: Record<string, unknown> = {}) => gateClaim("mandatory_approval", "own_production", { approver: "provider", ...extra }, { text: "Marketplace apps must pass review.", evidence: at("Marketplace apps must pass our review before listing.") });
const guide = (claims: Claim[]) => { const r = buildGuide(mkLedger(claims), {}, D); if (r.kind !== "guide") throw new Error("no guide"); return r.guide; };
const answer = (claims: Claim[], question: RegExp) => quickAnswers(guide(claims)).find((a) => question.test(a.question))!;

test("the first screen says whether you can register, test and launch, and what approval stands in the way", () => {
  const claims = [credential(), sandbox(), review()];
  assert.match(answer(claims, /register/).answer, /^Yes\. Create an app in the Developer Portal\./);
  assert.equal(answer(claims, /test/).answer, "Yes. A sandbox is available for testing before review.", "the testing answer names how, as the sources do");
  assert.equal(answer(claims, /users connect/).tone, "conditions");
  assert.match(answer(claims, /users connect/).answer, /after approval: Marketplace apps must pass review\./i);
});

test("a wait is only ever stated from evidence: a figure, a documented absence, or that none was found", () => {
  assert.equal(answer([credential(), review()], /how long/i).answer, "No review time found in the official pages researched.");
  const absent = mkClaim({ field: "time", topic: "descriptive", text: "Review times are not published.", component: "waiting_range", componentStatus: "not_applicable" });
  assert.equal(answer([credential(), review(), absent], /how long/i).answer, "Review times are not published.");
  const figure = gateClaim("wait_time", "own_production", { stage: "production_ready", total: true, range: { min: 5, max: 10, unit: "business_days" } }, { field: "time" });
  assert.match(answer([credential(), review(), figure], /how long/i).answer, /5–10 business days of external waiting/);
  for (const a of quickAnswers(guide([credential(), review()]))) assert.doesNotMatch(a.answer, /\binstant|\bno wait|\b0 (days|hours|weeks)/i);
});

test("a condition is shown with 'only if', in the answers and on the checklist", () => {
  const claims = [credential(), sandbox(), review({ trigger: "you list the app in the Marketplace" })];
  assert.match(answer(claims, /change/).answer, /If you list the app in the Marketplace/);
  const launch = checklists(guide(claims), REFS)[1]!;
  const item = launch.items.find((i) => i.text === "Marketplace apps must pass review.")!;
  assert.equal(item.owner, "The provider");
  assert.equal(item.condition, "you list the app in the Marketplace");
  assert.equal(item.link?.href, "https://developers.acme.test/docs/oauth");
});

test("every open question becomes a question you can send the provider", () => {
  const g = guide([credential()]);
  assert.equal(g.routes[0]!.verdict, "unknown");
  const asked = providerQuestions(g).map((q) => q.question);
  assert.ok(asked.some((q) => /tested/i.test(q)), asked.join(" | "));
  assert.ok(asked.every((q) => q.endsWith("?")));
});

test("on the reviewed Gmail guide the answers say what the headline says", async () => {
  const { productionCurated } = await import("../src/lib/curated/registry.ts");
  const gmail = productionCurated().latest("gmail")!;
  const r = buildGuide(gmail.ledger, {}, gmail.evaluationDate, { mode: "curated", reviewed: true });
  assert.equal(r.kind, "guide");
  if (r.kind !== "guide") return;
  assert.match(r.guide.verdict.sentence, /Testing: possible with conditions/);
  const answers = quickAnswers(r.guide);
  assert.match(answers.find((a) => /test now/.test(a.question))!.answer, /^Possible with conditions/);
  assert.match(answers.find((a) => /users connect/.test(a.question))!.answer, /^Depends on your answers/);
  assert.ok(providerQuestions(r.guide).every((q) => !/tested|before other people/.test(q.question)), "answered by choosing, not by asking the provider");
});

test("an unverified requirement is asked about in the provider's terms, naming the page", () => {
  const gap = mkClaim({ field: "production", topic: "unknown_gap", label: "Unknown", critical: false, evidence: [], gap: "open_requirement:own_production — the statement's citation could not be matched to the page", text: "A security or certification review for launch is mentioned on https://developers.acme.test/docs/review but could not be verified." });
  const asked = providerQuestions(guide([credential(), sandbox(), gap])).map((q) => q.question);
  assert.ok(asked.includes("Your documentation (https://developers.acme.test/docs/review) mentions a security or certification review for launch. Does it apply to our app, and what does it involve?"), asked.join(" | "));
});

test("the Markdown copy carries the verdict, the checklists and only official https links", () => {
  const g = guide([credential(), sandbox(), review(), mkClaim({ field: "authentication", topic: "auth_method", text: "See [here](http://evil.test) for grants." })]);
  const md = guideMarkdown(g, REFS);
  assert.ok(md.startsWith("# Acme: OAuth launch guide"));
  assert.ok(md.includes(g.verdict.sentence.replace(/\[/g, "\\[").replace(/\]/g, "\\]")));
  assert.match(md, /AI-generated, not reviewed by a person/);
  assert.match(md, /- \[ \] Create an app in the Developer Portal\./);
  assert.ok(md.includes("https://developers.acme.test/docs/oauth"));
  assert.doesNotMatch(md, /\]\(http:\/\/evil/, "text from the sources never becomes a link");
});
