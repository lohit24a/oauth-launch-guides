// End to end: facts planted in a fictional provider's documentation reach the saved guide, through search, retrieval
// (a frame, a PDF), assessment, validation and presentation. No network, no paid call. The scripted model only cites
// passages it was actually shown, so a fact lost anywhere shows up as missing here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generate } from "../src/lib/app/generate.ts";
import { quickAnswers, checklists, providerQuestions } from "../src/lib/guide/answers.ts";
import { authorizationFacts, documentedLimits } from "../src/lib/guide/present.ts";
import { variantOf } from "../src/lib/persist/snapshot.ts";
import type { LlmCall } from "../src/lib/claude/port.ts";
import { FakeLlm, reply, fence, cite } from "./helpers/llm.ts";
import { testDeps } from "./helpers/pipeline.ts";
import { mc, gate, ids } from "./helpers/model.ts";
import { startSite, page, type Site } from "./helpers/site.ts";
import { makePdf } from "./helpers/pdf.ts";

const HOST = "brickly.test";
type Fact = { id: string; field: string; component?: string; status?: "not_applicable"; slug: string; text: string; claim: Record<string, unknown>; requirement?: { stage: string; kind: string } };
const fact = (id: string, field: string, slug: string, text: string, claim: Record<string, unknown>, over: Partial<Fact> = {}): Fact => ({ id, field, slug, text, claim, ...over });

// each fact is one sentence on one documentation page; the claim is how a careful model would type it
const BASE: Fact[] = [
  fact("reg", "registration", "register-an-app", "Create an app in the Brickly developer portal to receive a client id.", { topic: "gate", component: "registration_path", gate: gate({ kind: "route_available", route: "any", mechanism: "oauth_app" }) }, { component: "registration_path" }),
  fact("box", "testing", "sandbox", "Every new app gets a sandbox for testing right away.", { topic: "test_access", component: "test_access" }, { component: "test_access" }),
  fact("grant", "authentication", "oauth-grants", "Brickly supports the authorization code grant and the client credentials grant.", { topic: "auth_method", component: "supported_methods" }, { component: "supported_methods" }),
  fact("life", "authentication", "tokens", "Access tokens expire after 90 minutes.", { topic: "operational_limit", limit: { metric: "access_token_lifetime", value: 90, unit: "minutes", per: "none", scope: "", tier: "" } }),
  fact("backoff", "production", "rate-limits", "When you receive HTTP 429, wait for the time given in the Retry-After header.", { topic: "operational_limit" }),
];
const OPEN = fact("open", "production", "distribution", "Anyone may publish an app for customers without any review.", { topic: "descriptive", component: "eligibility_gates", componentStatus: "not_applicable" }, { component: "eligibility_gates", status: "not_applicable" });
const REVIEW = fact("review", "production", "app-review", "Every app must pass the Brickly review before customers can install it.", { topic: "gate", component: "mandatory_approval", gate: gate({ kind: "mandatory_approval", route: "own_production", approver: "provider" }) }, { component: "mandatory_approval" });
const PARTNER = fact("partner", "production", "partner-program", "API access is available only to companies approved as Brickly partners.", { topic: "gate", gate: gate({ kind: "restricted_access", route: "any" }) });
const OPTIONAL = fact("market", "production", "marketplace", "Listing in the marketplace is optional, and listed apps are reviewed first.", { topic: "gate", gate: gate({ kind: "mandatory_approval", route: "own_production", optional: true, requirement: "marketplace_listing" }) });

interface Case { facts: Fact[]; framed?: string; pdf?: string; brokenRequirement?: boolean; delayMs?: number }
const MARKETING = ["/pricing", "/customers", "/events/registration", "/trust-and-security"];

function serve(site: Site, c: Case) {
  const home = site.url(HOST, "/");
  const slugs = [...new Set(c.facts.map((f) => f.slug))];
  const d = c.delayMs ?? 0;
  site.set(HOST, "/", { delayMs: d, body: page("Brickly", `<p>Brickly API with OAuth for developers.</p>${MARKETING.map((p) => `<a href="${p}">${p.slice(1)}</a>`).join(" ")}<a href="/documentation/register-an-app">Developer docs</a>`, `<meta property="og:site_name" content="Brickly">`) });
  for (const p of MARKETING) site.set(HOST, p, { delayMs: d, body: page("Brickly for teams", "<p>Plans for every team. Register for our annual event. Customers love us.</p>") });
  const links = slugs.map((s) => `<a href="/documentation/${s}">${s.replace(/-/g, " ")}</a>`).join(" ");
  for (const slug of slugs) {
    const body = c.facts.filter((f) => f.slug === slug).map((f) => `<p>${f.text}</p>`).join("");
    const doc = page(slug.replace(/-/g, " "), `<h2>${slug.replace(/-/g, " ")}</h2>${body}<nav>${links}</nav>`);
    if (slug === c.framed) {
      site.set(HOST, `/documentation/${slug}`, { delayMs: d, body: `<html><head><title>Docs</title>${"<meta name=x content=y>".repeat(150)}</head><body><iframe src="/documentation/content/${slug}"></iframe></body></html>` });
      site.set(HOST, `/documentation/content/${slug}`, { delayMs: d, body: doc });
    } else if (slug === c.pdf) {
      site.set(HOST, `/documentation/${slug}`, { delayMs: d, headers: { "content-type": "application/pdf" }, body: makePdf([c.facts.filter((f) => f.slug === slug).map((f) => f.text)]) });
    } else site.set(HOST, `/documentation/${slug}`, { delayMs: d, body: doc });
  }
  // as a search engine returns them: marketing first, the pages that decide the launch after position six
  return { home, results: [home, ...MARKETING.map((p) => site.url(HOST, p)), site.url(HOST, "/documentation/overview"), ...slugs.map((s) => site.url(HOST, `/documentation/${s}`))] };
}

function model(c: Case, home: string, results: string[]) {
  return new FakeLlm(async (call: LlmCall) => {
    if (call.purpose === "identity_candidates") return reply({ text: fence({ candidates: [{ name: "Brickly", provider: "Brickly", homepageUrl: home, docsUrls: [], apiProduct: "Brickly API", matchStrength: "exact" }] }), searchResultUrls: [home] });
    if (call.purpose === "official_discovery") return reply({ text: "searched", searchResultUrls: results });
    if (call.purpose === "field_assessment") {
      const found = c.facts.flatMap((f) => {
        const source = [...call.user.matchAll(/^### SOURCE (src_[0-9a-f]+) \| \S+ \|/gm)].map((m) => m[1]!).find((id) => cite(call.user, id, f.text).length);
        return source && call.user.includes(`FIELD ${f.field} `) ? [{ f, passages: cite(call.user, source, f.text) }] : [];
      });
      const fields = [...new Set(found.map((x) => x.f.field))].map((field) => ({
        field,
        components: found.filter((x) => x.f.field === field && x.f.component).map((x) => ({ id: x.f.component!, status: x.f.status ?? "satisfied", findingIds: [x.f.id] })),
        findings: found.filter((x) => x.f.field === field).map((x) => ({ id: x.f.id, text: x.f.text, evidence: { kind: "source", passages: x.passages }, publishedAt: null, effectiveAt: null, appliesTo: null })),
      }));
      const requirements = c.brokenRequirement && call.user.includes("FIELD production ") ? [{ text: "Customer validation is needed before listing.", stage: "production", kind: "prerequisite", passages: ["P99.1"] }] : [];
      return reply({ text: JSON.stringify({ fields, requirements }) });
    }
    if (call.purpose === "normalization") {
      const claims = [...call.user.matchAll(/^FINDING (\S+) field=(\w+) [^\n]*\n  assessed text: ([^\n]*)\n  cites: ([^\n]*)$/gm)].map((m) =>
        mc({ key: m[1], field: m[2], text: m[3], evidence: [{ passages: m[4]!.split(/,\s*/) }], ...(c.facts.find((f) => f.text === m[3])?.claim ?? {}) }));
      // a statement the sources do not support, which the support check must stop
      const first = call.user.match(/^  cites: ([^\n]*)$/m)?.[1];
      if (first) claims.push(mc({ key: "invented", field: "production", text: "UNSUPPORTED: approval takes two days.", evidence: [{ passages: [first.split(/,\s*/)[0]!] }] }));
      return reply({ text: JSON.stringify({ claims }) });
    }
    if (call.purpose === "semantic_check") {
      const blocks = call.user.split(/\n\n(?=CLAIM )/);
      const results = ids(call.user).map((id, i) => ({ claimId: id, textSupported: blocks[i]?.includes("UNSUPPORTED") ? "no" : "yes", structureSupported: "yes", applicability: "ok", dates: "not_applicable", note: "" }));
      return reply({ text: JSON.stringify({ results, pairs: [...call.user.matchAll(/^PAIR (\S+) /gm)].map((m) => ({ pairId: m[1], sameRequirement: "no" })) }) });
    }
    return reply({ ok: false, text: "", error: `unexpected ${call.purpose}` });
  });
}

async function research(c: Case, o: { query?: (home: string) => string; who?: "own" | "client" | "product"; deps?: Record<string, unknown> } = {}) {
  const site = await startSite();
  try {
    const { home, results } = serve(site, c);
    const llm = model(c, home, results);
    const { deps, store } = testDeps(site, llm, o.deps ?? {});
    const end = await generate({ query: o.query?.(home) ?? "Brickly", visitor: "t", ...(o.who ? { who: o.who } : {}) }, deps, () => {}, new AbortController().signal);
    assert.equal(end.type, "complete", JSON.stringify(end).slice(0, 300));
    if (end.type !== "complete") throw new Error("no guide");
    // read back what was saved, as the share page does
    const snapshot = (await store.get(end.shareId))!;
    const key = [...new URL(end.path, "http://x").searchParams].map(([k, v]) => `${k}=${v}`).join("&");
    const guide = { ...variantOf(snapshot, key)!, evidence: snapshot.evidence };
    const refs = snapshot.ledger.sourceRefs.map((r) => ({ id: r.id, url: r.url, class: r.class }));
    const shown = [guide.verdict.sentence, ...quickAnswers(guide).map((a) => a.answer), ...authorizationFacts(guide).map((a) => a.text), ...documentedLimits(guide).map((a) => a.text), ...checklists(guide, refs).flatMap((l) => l.items.map((i) => i.text))].join(" | ");
    return { end, guide, snapshot, shown, llm, log: site.log };
  } finally { await site.close(); }
}
const verdicts = (g: { routes: Array<{ verdict: string }> }) => g.routes.slice(0, 2).map((r) => r.verdict);
const has = (shown: string, f: Fact) => assert.ok(shown.includes(f.text.replace(/\.$/, "")), `lost: ${f.id} "${f.text}"\n${shown}`);

test("every planted fact reaches the saved guide, through a frame and a PDF, past marketing results; nothing unsupported does", async () => {
  const c: Case = { facts: [...BASE, REVIEW], framed: "sandbox", pdf: "app-review", brokenRequirement: true };
  const r = await research(c);
  for (const f of c.facts) has(r.shown, f);
  assert.deepEqual(verdicts(r.guide), ["self_service", "approval_required"], r.guide.verdict.sentence);
  assert.ok(r.snapshot.ledger.sourceRefs.some((s) => s.retrieval === "frame"), "the framed page was read");
  assert.ok(r.snapshot.ledger.sourceRefs.some((s) => s.retrieval === "pdf"), "the PDF was read");
  assert.doesNotMatch(r.shown, /UNSUPPORTED|two days/, "a claim the support check rejects is never shown");
  assert.doesNotMatch(r.shown, /Customer validation is needed/, "a statement whose citation failed is never shown as fact");
  assert.match(quickAnswers(r.guide).find((a) => /how long/i.test(a.question))!.answer, /No review time found/, "no invented duration");
  assert.deepEqual(r.llm.calls.filter((x) => x.purpose === "probe_selection" || x.purpose === "native_fetch_lead"), []);
});

test("the same documentation gives the right answer for each kind of provider", async () => {
  const cases: Array<[string, Fact[], string[]]> = [
    ["open to anyone", [...BASE, OPEN], ["self_service", "self_service"]],
    ["mandatory review", [...BASE, REVIEW], ["self_service", "approval_required"]],
    ["partners only", [...BASE, PARTNER], ["restricted_access", "restricted_access"]],
    ["optional marketplace", [...BASE, OPEN, OPTIONAL], ["self_service", "self_service"]],
    ["nothing about public use", BASE, ["self_service", "unknown"]],
  ];
  for (const [name, facts, expected] of cases) {
    const r = await research({ facts });
    assert.deepEqual(verdicts(r.guide), expected, `${name}: ${r.guide.verdict.sentence}`);
    if (expected[1] === "unknown") assert.ok(providerQuestions(r.guide).length > 0, `${name}: an open question is offered to ask`);
  }
});

test("a website address and a scenario choice work the same way, and the link opens on that choice", async () => {
  const r = await research({ facts: [...BASE, REVIEW] }, { query: (home) => home, who: "product" });
  assert.match(r.end.type === "complete" ? r.end.path : "", /\?audience=public&integration=product$/);
  assert.equal(r.guide.scenario.integration, "product");
  assert.deepEqual(verdicts(r.guide), ["self_service", "approval_required"]);
});

test("under deadline pressure a partial guide is still saved, and says what is missing instead of guessing", async () => {
  const r = await research({ facts: [...BASE, REVIEW], delayMs: 150 }, { deps: { researchLimits: { deadlineHardMs: 1_200, deadlineTargetMs: 1_000 } } });
  for (const v of verdicts(r.guide)) assert.ok(["unknown", "self_service", "approval_required"].includes(v), v);
  assert.doesNotMatch(r.shown, /two days/);
});
