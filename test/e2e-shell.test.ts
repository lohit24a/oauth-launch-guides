// End-to-end (offline): a provider whose developer pages are JavaScript shells, run through the REAL pipeline:
// generate() -> research (stage-1 search and crawl, shell recovery through a loopback reader, targeted search,
// assessment) -> normalization -> validation layers 1-5 -> deterministic verdicts -> stored snapshot.
// Independently authored fixture: self-service registration, own-account testing, open external authorization, an
// upload capability reviewed only on the Free plan, a token lifetime, a rate limit and an API-terms restriction.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generate } from "../src/lib/app/generate.ts";
import type { StreamLine, TerminalLine } from "../src/lib/app/protocol.ts";
import type { LlmCall, LlmReply } from "../src/lib/claude/port.ts";
import { guideFromSnapshot } from "../src/lib/persist/snapshot.ts";
import { documentedLimits } from "../src/lib/guide/present.ts";
import { evidenceView } from "../src/lib/guide/view.ts";
import { startSite, page, serviceRoutesFor, type Site } from "./helpers/site.ts";
import { FakeLlm, reply, fence, cite } from "./helpers/llm.ts";
import { gate, ids, mc } from "./helpers/model.ts";
import { testDeps } from "./helpers/pipeline.ts";

const HOST = "shellish.test";
const SHELL = `<html><head><title>Shellish Developers</title><script src="/_next/static/app.js"></script>${"<meta name=x content=y>".repeat(150)}</head><body><div id="__next"></div></body></html>`;
const TXT = {
  create: "Create an app in the developer console to receive a client identifier and a client secret.",
  oauth: "Shellish uses the OAuth 2.0 authorization code flow for all third-party apps.",
  test: "You can test your app with your own Shellish account before any review.",
  open: "Any developer may build apps and offer them to other Shellish members without a review.",
  token: "Access tokens expire after 60 minutes.",
  upload: "Upload access is approved automatically on paid plans. On the Free plan, Developer Support reviews upload access requests within 5 business days.",
  rate: "Free members can make 25 API requests per minute.",
  terms: "Apps must not sell or share member data with advertisers.",
};

function provider(site: Site) {
  const o = site.url(HOST, "").replace(/\/$/, "");
  const link = (p: string, t: string) => `<a href="${p}">${t}</a>`;
  site.set(HOST, "/", { body: page("Shellish | Video for teams", `<p>Shellish developers can build apps with the Shellish API.</p>${link("/developers/create-an-app", "Create an app")} ${link("/api/authentication", "Authentication")} ${link("/legal/privacy", "Privacy")} ${link("/legal/cookies", "Cookies")}`, `<meta property="og:site_name" content="Shellish">`) });
  site.set(HOST, "/developers/create-an-app", { body: page("Create an app", `<p>${TXT.create}</p>`) });
  site.set(HOST, "/api/authentication", { body: SHELL });
  site.set(HOST, "/help/request-api-upload-access", { body: page("How to request API upload access", `<p>${TXT.upload}</p>`) });
  site.set(HOST, "/help/rate-limits", { body: page("Rate limits", `<p>${TXT.rate}</p>`) });
  site.set(HOST, "/legal/api-terms", { body: page("API terms", `<p>${TXT.terms}</p>`) });
  site.set(HOST, "/legal/privacy", { body: page("Privacy", "<p>We respect your privacy.</p>") });
  // the reader renders exactly the official shell URL it is sent
  const auth = `${o}/api/authentication`;
  site.set("reader.test", `/${auth}`, { headers: { "content-type": "text/plain" }, body: `Title: Working with Authentication\n\nURL Source: ${auth}\n\nMarkdown Content:\n## Authentication\n\n${TXT.oauth} ${TXT.test}\n\n${TXT.open}\n\n## Tokens\n\n${TXT.token} Refresh tokens can be exchanged for new access tokens.` });
  return { o, home: site.url(HOST, "/"), auth };
}

/** The model, scripted: it cites only passages it was shown and reports what each page says. */
function model(site: Site) {
  const { o, home } = provider(site);
  const idOf = (user: string, suffix: string) => user.match(new RegExp(`### SOURCE (src_[0-9a-f]+) \\| [^\\s|]*${suffix.replace(/[/.]/g, "\\$&")} \\|`))?.[1] ?? null;
  const f = (user: string, id: string, suffix: string, text: string) => { const s = idOf(user, suffix); return s ? [{ id, text, evidence: { kind: "source", passages: cite(user, s, text) }, publishedAt: null, effectiveAt: null, appliesTo: null }] : []; };
  return new FakeLlm(async (c: LlmCall): Promise<LlmReply> => {
    if (c.purpose === "identity_candidates") return reply({ text: fence({ candidates: [{ name: "Shellish", provider: "Shellish", homepageUrl: home, matchStrength: "exact", likelihood: "primary" }] }), searchResultUrls: [home] });
    if (c.purpose === "official_discovery") return reply({ text: "found", searchResultUrls: [`${o}/api/authentication`, `${o}/help/request-api-upload-access`, `${o}/help/rate-limits`, `${o}/legal/api-terms`], usage: { inputTokens: 3000, outputTokens: 100, searches: 1, fetches: 0 }, usd: 0.02 });
    if (c.purpose === "probe_selection") return reply({ text: JSON.stringify({ selections: [] }) });
    if (c.purpose === "native_fetch_lead") return reply({ text: "lead" });
    if (c.purpose === "field_assessment") {
      const u = c.user;
      const sat = (id: string, fs: string[], status = "satisfied") => ({ id, status, findingIds: fs });
      const fields = [
        { field: "registration", components: [sat("registration_path", ["reg"])], findings: f(u, "reg", "/developers/create-an-app", TXT.create) },
        { field: "authentication", components: [sat("supported_methods", ["oauth"])], findings: [...f(u, "oauth", "/api/authentication", TXT.oauth), ...f(u, "token", "/api/authentication", TXT.token)] },
        { field: "testing", components: [sat("test_access", ["test"])], findings: f(u, "test", "/api/authentication", TXT.test) },
        { field: "production", components: [sat("eligibility_gates", ["open"], "not_applicable")], findings: [...f(u, "open", "/api/authentication", TXT.open), ...f(u, "upload", "/help/request-api-upload-access", TXT.upload), ...f(u, "rate", "/help/rate-limits", TXT.rate), ...f(u, "terms", "/legal/api-terms", TXT.terms)] },
      ].filter((x) => u.includes(`FIELD ${x.field} `));
      return reply({ text: JSON.stringify({ requirements: [], fields }), usage: { inputTokens: 9000, outputTokens: 800, searches: 0, fetches: 0 }, usd: 0.03 });
    }
    if (c.purpose === "normalization") {
      const found = [...c.user.matchAll(/^FINDING (\S+) field=(\w+) [^\n]*\n  assessed text: ([^\n]*)\n  cites: ([^\n]*)$/gm)];
      const typed: Record<string, Record<string, unknown>> = {
        reg: { field: "registration", topic: "gate", gate: gate({ kind: "route_available", route: "any", mechanism: "oauth_app", trigger: "", approver: "none" }), component: "registration_path" },
        oauth: { field: "authentication", topic: "auth_method", component: "supported_methods" },
        test: { field: "testing", topic: "test_access", component: "test_access" },
        open: { field: "production", topic: "descriptive", component: "eligibility_gates", componentStatus: "not_applicable" },
        upload: { field: "production", topic: "gate", gate: gate({ kind: "mandatory_approval", route: "own_production", requirement: "upload access review", capabilityId: "upload", trigger: "on the Free plan", approver: "provider", mechanism: "none" }) },
        token: { field: "authentication", topic: "operational_limit", limit: { metric: "access_token_lifetime", value: 60, unit: "minutes", per: "none", scope: "", tier: "" } },
        rate: { field: "production", topic: "operational_limit", limit: { metric: "rate_limit", value: 25, unit: "requests", per: "minute", scope: "", tier: "Free members" } },
        terms: { field: "production", topic: "descriptive" },
      };
      const claims = found.flatMap((m) => { const id = m[1]!.split(/[^a-z]/i).filter(Boolean).pop()!; const t = typed[id]; return t ? [mc({ key: id, text: m[3], evidence: [{ passages: m[4]!.split(/,\s*/) }], findingId: m[1], ...t })] : []; });
      return reply({ text: JSON.stringify({ claims }), usage: { inputTokens: 5000, outputTokens: 900, searches: 0, fetches: 0 }, usd: 0.004 });
    }
    if (c.purpose === "semantic_check") return reply({ text: JSON.stringify({ results: ids(c.user).map((id) => ({ claimId: id, textSupported: "yes", structureSupported: "yes", applicability: "ok", dates: "not_applicable", note: "" })), pairs: [] }) });
    return reply({ ok: false, text: "", error: `unexpected ${c.purpose}` });
  });
}

test("a JS-rendered provider, end to end: recovered docs reach the guide, which answers testing and launch with the capability condition", async () => {
  const site = await startSite();
  try {
    const llm = model(site);
    const reader = { enabled: true, baseUrl: site.url("reader.test", "").replace(/\/$/, ""), rules: site.serviceRules, routes: serviceRoutesFor("reader.test", /^\/https?:\/\/.+$/) };
    const { deps, store } = testDeps(site, llm, { reader });
    const lines: StreamLine[] = [];
    const terminal = await generate({ query: "Shellish", visitor: "v" }, deps, (l) => lines.push(l), new AbortController().signal) as TerminalLine;
    assert.equal(terminal.type, "complete", JSON.stringify(terminal));
    const snap = (await store.get((terminal as { shareId: string }).shareId))!;
    // the shell was recovered under its own official identity and labelled
    const ref = snap.ledger.sourceRefs.find((r) => r.url.endsWith("/api/authentication"));
    assert.ok(ref, "the recovered developer page is a retained source");
    assert.equal(ref!.class, "official");
    assert.equal(ref!.retrieval, "rendered");
    assert.equal(site.log.filter((l) => l.host === "reader.test").length, 1);
    // quotes from the rendered page passed the evidence pipeline and drive the verdicts
    const r = guideFromSnapshot(snap, {});
    assert.equal(r.kind, "ok");
    const g = (r as { guide: Parameters<typeof documentedLimits>[0] }).guide;
    const [testing, launch] = g.routes;
    assert.equal(testing!.verdict, "self_service", JSON.stringify(testing!.reasons));
    assert.equal(launch!.verdict, "conditional", JSON.stringify(launch!.reasons));
    assert.ok(launch!.reasons.includes("capability_condition"));
    assert.ok(launch!.conditional.some((c) => /^your app needs upload \(on the Free plan\)$/.test(c.trigger ?? "") && c.approver === "provider"));
    assert.doesNotMatch(g.verdict.biggestBlocker?.text ?? "", /advertisers|privacy|cookie/i, "a generic legal clause never heads the page");
    // operational limits are shown with their tier; the API-terms restriction stays visible as a validated claim
    const limits = documentedLimits(g).map((x) => x.text);
    assert.ok(limits.some((t) => /Access tokens expire after 60 minutes/.test(t)), limits.join(" | "));
    assert.ok(limits.some((t) => /25 API requests per minute/.test(t)));
    assert.ok(g.evidence.claims.some((c) => c.validation.outcome === "validated" && /advertisers/.test(c.text)));
    // a claim quoted from the rendered page says where it came from
    const testClaim = g.evidence.claims.find((c) => c.component === "test_access")!;
    const view = evidenceView(g, snap.ledger.sourceRefs.map((s) => ({ id: s.id, url: s.url, class: s.class, ...(s.retrieval ? { retrieval: s.retrieval } : {}) })), testClaim.id)!;
    assert.ok(view.items.some((i) => i.kind === "quote" && i.rendered && i.official));
    // the stored diagnostics show the recovery and that the recovered page was assessed
    assert.match(String(snap.pipeline["discovery"]), /api\/authentication=[^|]*>recovered_rendered>retained\+assessed/);
    // every model request is the production model through the port under test: the fake records purposes only
    assert.ok(llm.calls.every((c) => typeof c.purpose === "string"));
  } finally { await site.close(); }
});
