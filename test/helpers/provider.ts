// A fixture "provider" (Lichessish) served by the loopback site, plus a scripted model that behaves like a
// careful assessor: it only cites text that really exists on the fixture pages.
import type { LlmCall, LlmReply } from "../../src/lib/claude/port.ts";
import { page, type Site } from "./site.ts";
import { cite, reply, fence } from "./llm.ts";

export const HOST = "lichessish.test";

export const TEXT = {
  review: "Production apps require a mandatory review by the Lichessish team before launch.",
  eligibility: "There are no eligibility restrictions for public apps.",
  free: "Registration is free and the API has no usage fees.",
  tokens: "Access tokens are issued with the authorization code flow with PKCE.",
  scopes: "Scopes include challenge:read and board:play.",
  registration: "No registration is needed: PKCE clients identify themselves with any client id.",
  console: "Manage tokens in your account settings after you sign in.",
};

export function buildProvider(site: Site, opts: { delayMs?: number; extraPages?: boolean } = {}) {
  const d = opts.delayMs ?? 0;
  const origin = site.url(HOST, "").replace(/\/$/, "");
  const link = (p: string, t: string) => `<a href="${p}">${t}</a>`;
  site.set(HOST, "/", { delayMs: d, body: page("Lichessish • Free Online Chess", `<p>Play chess. Lichessish API and OAuth for developers.</p>${link("/docs/oauth", "OAuth docs")} ${link("/docs/review", "App review policy")} ${link("/docs/api", "API")}`, `<meta property="og:site_name" content="Lichessish">`) });
  site.set(HOST, "/docs/oauth", { delayMs: d, body: page("Lichessish OAuth", `<p>${TEXT.tokens}</p><p>${TEXT.registration}</p><p>The authorization endpoint is ${origin}/oauth/authorize.</p><p>Token endpoint: ${origin}/oauth/token.</p><p>${TEXT.scopes}</p><p>To create an app, register an application at ${origin}/account/oauth/app.</p>`) });
  site.set(HOST, "/docs/api", { delayMs: d, body: page("Lichessish API", `<p>Use the Lichessish API to read games. ${TEXT.free}</p>`) });
  site.set(HOST, "/docs/review", { delayMs: d, body: page("App review", `<p>${TEXT.review}</p><p>${TEXT.eligibility}</p>`) });
  site.set(HOST, "/docs/pricing", { delayMs: d, body: page("Pricing", `<p>${TEXT.free}</p>`) });
  site.set(HOST, "/oauth/authorize", { delayMs: d, body: page("Error", "<p>invalid_client: unknown client</p>") });
  site.set(HOST, "/account/oauth/app", { delayMs: d, body: page("Sign in", "<p>Please sign in to continue.</p>") });
  site.set(HOST, "/.well-known/oauth-authorization-server", { delayMs: d, headers: { "content-type": "application/json" }, body: JSON.stringify({ issuer: origin, authorization_endpoint: `${origin}/oauth/authorize`, token_endpoint: `${origin}/oauth/token`, code_challenge_methods_supported: ["S256"] }) });
  site.set(HOST, "/llms.txt", { delayMs: d, headers: { "content-type": "text/plain" }, body: "# Lichessish\n> Docs for developers.\n- [OAuth](/docs/oauth)\n" });
  return { origin, home: site.url(HOST, "/") };
}

const idOf = (user: string, urlSuffix: string): string | null => {
  const m = user.match(new RegExp(`### SOURCE (src_[0-9a-f]+) \\| [^\\s|]*${urlSuffix.replace(/[/.]/g, "\\$&")} \\|`));
  return m ? m[1]! : null;
};

/** Model script: identity -> candidates; discovery -> result URLs; probe selection -> all; assessment -> grounded findings. */
export function scriptedModel(site: Site, o: { stingy?: boolean; failAssessment?: boolean; unresolvedForever?: boolean; oneFinding?: boolean; resultUrls?: string[] } = {}) {
  const { origin, home } = { origin: site.url(HOST, "").replace(/\/$/, ""), home: site.url(HOST, "/") };
  let round = 0;
  return async (c: LlmCall): Promise<LlmReply> => {
    if (c.purpose === "identity_candidates") {
      return reply({ text: fence({ candidates: [{ name: "Lichessish", provider: "Lichessish", homepageUrl: home, docsUrls: [`${origin}/docs/api`], apiProduct: "Lichessish API", matchStrength: "exact" }] }), searchResultUrls: [home], usage: { inputTokens: 1000, outputTokens: 100, searches: 1, fetches: 0 }, usd: 0.02 });
    }
    if (c.purpose === "official_discovery") {
      round++;
      const urls = o.resultUrls ?? [`${origin}/docs/oauth`, `${origin}/docs/review`, `${origin}/docs/pricing`, site.url("github.com", "/someone/unofficial-notes")];
      return reply({ text: "found official pages", searchResultUrls: urls, usage: { inputTokens: 5000, outputTokens: 100, searches: 2, fetches: 0 }, usd: 0.03 });
    }
    if (c.purpose === "native_fetch_lead") return reply({ text: "The page describes creating a personal access token.", usage: { inputTokens: 900, outputTokens: 40, searches: 0, fetches: 1 }, usd: 0.003 });
    if (c.purpose === "probe_selection") {
      const ids = [...c.user.matchAll(/^((?:S|D|A)[:\d][^\s|]*) \|/gm)].map((m) => m[1]!);
      return reply({ text: JSON.stringify({ selections: ids.map((id) => ({ id, purpose: `run ${id}` })) }), usd: 0.002 });
    }
    if (c.purpose === "field_assessment") {
      if (o.failAssessment) return reply({ ok: false, text: "", error: "model unavailable" });
      if (o.unresolvedForever) {
        const docs = o.oneFinding ? idOf(c.user, "/docs/oauth") : null;
        return reply({ text: JSON.stringify({ fields: docs ? [{ field: "registration", components: [], findings: [{ id: "r1", text: "No registration step is needed.", evidence: { kind: "source", passages: cite(c.user, docs, TEXT.registration) } }] }] : [] }), usd: 0.004 });
      }
      const oauth = idOf(c.user, "/docs/oauth");
      const review = idOf(c.user, "/docs/review");
      const pricing = idOf(c.user, "/docs/pricing");
      const sat = (id: string, f: string[]) => ({ id, status: "satisfied" as const, findingIds: f });
      const miss = (id: string) => ({ id, status: "missing" as const, findingIds: [] as string[] });
      const fields: unknown[] = [];
      const want = (f: string) => c.user.includes(`FIELD ${f} `);
      if (want("authentication") && oauth) fields.push({ field: "authentication", components: [sat("supported_methods", ["a1"])], findings: [{ id: "a1", text: "Tokens use the authorization code flow with PKCE.", evidence: { kind: "source", passages: cite(c.user, oauth, TEXT.tokens) }, publishedAt: "", effectiveAt: "", appliesTo: "" }] });
      if (want("capabilities") && oauth) fields.push({ field: "capabilities", components: [sat("scope_mappings", ["c1"])], findings: [{ id: "c1", text: "Scopes include challenge:read and board:play.", evidence: { kind: "source", passages: cite(c.user, oauth, TEXT.scopes) }, publishedAt: "", effectiveAt: "", appliesTo: "" }] });
      if (want("registration") && oauth) fields.push({ field: "registration", components: [sat("registration_path", ["r1"]), sat("alternative_mechanisms", ["r1"])], findings: [{ id: "r1", text: "No registration step is needed.", evidence: { kind: "source", passages: cite(c.user, oauth, TEXT.registration) }, publishedAt: "", effectiveAt: "", appliesTo: "" }] });
      if (want("production") && review) {
        const done = round >= 2 && pricing;
        fields.push({
          field: "production",
          components: [sat("mandatory_approval", ["p1"]), sat("eligibility_gates", ["p2"]), miss("connection_user_caps"), miss("certifications"), done ? sat("paid_tiers", ["p3"]) : miss("paid_tiers")],
          findings: [
            { id: "p1", text: "A mandatory review precedes launch.", evidence: { kind: "source", passages: cite(c.user, review, TEXT.review) }, publishedAt: "", effectiveAt: "", appliesTo: "" },
            { id: "p2", text: "No eligibility restrictions apply.", evidence: { kind: "source", passages: cite(c.user, review, TEXT.eligibility) }, publishedAt: "", effectiveAt: "", appliesTo: "" },
            ...(done ? [{ id: "p3", text: "No paid tier is required.", evidence: { kind: "source", passages: cite(c.user, pricing!, TEXT.free) }, publishedAt: "", effectiveAt: "", appliesTo: "" }] : []),
          ],
        });
      }
      if (want("cost") && pricing && round >= 2) fields.push({ field: "cost", components: [sat("registration_approval_costs", ["k1"]), sat("mandatory_fees", ["k1"])], findings: [{ id: "k1", text: "Registration is free and there are no usage fees.", evidence: { kind: "source", passages: cite(c.user, pricing, TEXT.free) }, publishedAt: "", effectiveAt: "", appliesTo: "" }] });
      if (want("human_handover")) {
        const obsId = [...c.user.matchAll(/^(O-\d+): console probe/gm)][0]?.[1];
        if (obsId) fields.push({ field: "human_handover", components: [sat("stopping_points", ["h1"]), sat("next_action", ["h1"])], findings: [{ id: "h1", text: "The console stops at sign-in.", evidence: { kind: "observation", observationId: obsId }, publishedAt: "", effectiveAt: "", appliesTo: "" }] });
      }
      void o.stingy;
      return reply({ text: JSON.stringify({ fields }), usd: 0.01, usage: { inputTokens: 8000, outputTokens: 600, searches: 0, fetches: 0 } });
    }
    return reply({ ok: false, text: "", error: `unexpected purpose ${c.purpose}` });
  };
}
