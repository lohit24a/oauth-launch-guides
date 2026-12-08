// Deterministic derivation of probe CANDIDATES. Nothing is guessed: every candidate is (a) a standards URL derived
// by RFC rules from a verified origin or a documented issuer, (b) a URL that appears literally in retained
// OFFICIAL text, or (c) an endpoint advertised by metadata whose issuer is documented/confirmed.
import { DISCOVERY_RULES, validateUrl, type LaneRules } from "../net/policy.ts";
import { isPlaceholderHost } from "../sources/classify.ts";
import type { ProbeCandidate, ProbeObservation } from "../research/types.ts";
import { buildDummyAuthorizeUrl, wellKnownFor } from "./urls.ts";

export interface OfficialText { id: string; text: string }

export function standardOriginCandidates(origins: string[]): ProbeCandidate[] {
  const out: ProbeCandidate[] = [];
  for (const origin of origins) {
    let host = "";
    try { host = new URL(origin).host; } catch { continue; }
    for (const kind of ["rfc8414", "oidc"] as const) {
      out.push({ id: `S:${kind}:${host}`, kind, url: wellKnownFor(origin, kind), purpose: `look for ${kind === "oidc" ? "OpenID Connect" : "RFC 8414"} metadata at the verified official origin ${host} (a candidate origin, not an assumed issuer)`, basis: "derived-from-candidate-origin", issuer: new URL(origin).origin, issuerStatus: "candidate-origin" });
    }
  }
  return out;
}

const URL_RE = /https?:\/\/[^\s"'<>)\]]+/g;
const trim = (u: string) => u.replace(/[`.,;:!?*]+$/, "");
const CONSOLE_CONTEXT = /(create|register|new)\s+(an?\s+|your\s+|their\s+|the\s+)?(new\s+)?(app|application|oauth\s+(app|client)|client)s?\b/i;
const CONSOLE_PATH = /(apps?|applications?|developer|console|dashboard|clients?|integrations?)/i;

// What counts as official content DECLARING a URL, looked for in the text immediately before it: a structured key of an
// API description or metadata document, or a sentence naming it as the authorization endpoint or server.
const DECLARED_KEY = /(?:authorizationUrl|tokenUrl|openIdConnectUrl|authorization_endpoint|authorization_servers|issuer)["'`]?\s*[:=]\s*\[?\s*["'`<]?$/i;
const DECLARED_PROSE = /(?:authori[sz]ation (?:endpoint|url|server)|authorize (?:endpoint|url)|redirect (?:the |your )?users? to|discovery (?:document|url|endpoint))[^.\n]{0,60}?[`"'(<\[]?$/i;
const declared = (before: string) => DECLARED_KEY.test(before) || DECLARED_PROSE.test(before);
const SPEC_URL = /(authorizationUrl|openIdConnectUrl)["'`]?\s*[:=]\s*["'`]?(https?:\/\/[^\s"'<>)\]`]+)/g;

/**
 * `ownHost` marks the application's verified hosts. A URL on ANOTHER host is probed only with affiliation evidence: the
 * official content declares it as the authorization server or endpoint (a separate or shared identity provider). An
 * OAuth-looking path is not enough, and another vendor's console or a reference page is never probed.
 */
export function documentedCandidates(texts: OfficialText[], opts: { cap?: number; rules?: LaneRules; ownHost?: (u: URL) => boolean } = {}): ProbeCandidate[] {
  const cap = opts.cap ?? 12;
  const rules = opts.rules ?? DISCOVERY_RULES;
  const out: ProbeCandidate[] = [];
  const seen = new Set<string>();
  const add = (c: ProbeCandidate, before = "") => {
    const key = `${c.kind}|${c.url}`;
    if (seen.has(key) || out.length >= cap) return;
    const v = validateUrl(c.url, rules);
    if (!v.ok) return;
    // a documentation placeholder (example, invalid) is never a real destination (Mastodon docs: social.example)
    if (isPlaceholderHost(v.url.hostname)) return;
    if (opts.ownHost && !opts.ownHost(v.url) && (c.kind === "console" || !declared(before))) return;
    seen.add(key);
    out.push(c);
  };
  let n = 0;
  for (const t of texts) {
    // endpoints an API description declares in its security scheme, whatever their path
    for (const m of t.text.matchAll(SPEC_URL)) {
      const url = trim(m[2]!);
      let u: URL;
      try { u = new URL(url); } catch { continue; }
      const base = { documentedIn: t.id, id: `D${++n}` };
      if (m[1] === "openIdConnectUrl") add({ ...base, kind: "oidc", url, purpose: "fetch the OpenID Connect discovery document the API description declares", basis: "documented-in-source", issuer: url.replace(/\/\.well-known\/openid-configuration$/, ""), issuerStatus: "documented" }, `${m[1]}: `);
      else add({ ...base, kind: "authorize-dummy", url: buildDummyAuthorizeUrl(`${u.origin}${u.pathname}`), purpose: "send one authorization request with a clearly dummy client id to the endpoint the API description declares", basis: "documented-in-source", issuerStatus: "not_applicable" }, `${m[1]}: `);
    }
    for (const m of t.text.matchAll(URL_RE)) {
      const url = trim(m[0]);
      let u: URL;
      try { u = new URL(url); } catch { continue; }
      const window = t.text.slice(Math.max(0, m.index - 120), m.index + m[0].length + 60);
      const before = t.text.slice(Math.max(0, m.index - 100), m.index);
      const base = { documentedIn: t.id, id: "" };
      if (u.pathname.endsWith("/.well-known/openid-configuration")) {
        add({ ...base, id: `D${++n}`, kind: "oidc", url, purpose: "fetch the documented OpenID Connect discovery document", basis: "documented-in-source", issuer: url.replace(/\/\.well-known\/openid-configuration$/, ""), issuerStatus: "documented" }, before);
      } else if (u.pathname.includes("/.well-known/oauth-authorization-server")) {
        add({ ...base, id: `D${++n}`, kind: "rfc8414", url, purpose: "fetch the documented RFC 8414 authorization server metadata", basis: "documented-in-source", issuer: u.origin, issuerStatus: "documented" }, before);
      } else if (u.pathname.includes("/.well-known/oauth-protected-resource")) {
        add({ ...base, id: `D${++n}`, kind: "rfc9728", url, purpose: "fetch the documented RFC 9728 protected resource metadata", basis: "documented-in-source", issuerStatus: "documented" }, before);
      } else if (/\/(?:oauth2?\/(?:v\d+(?:\.\d+)?\/)?)?(?:authorize|authorization)(?:\/|$)/i.test(u.pathname) && /authori[sz]ation|authorize/i.test(window)) {
        add({ ...base, id: `D${++n}`, kind: "authorize-dummy", url: buildDummyAuthorizeUrl(`${u.origin}${u.pathname}`), purpose: "send one authorization request with a clearly dummy client id to the documented endpoint", basis: "documented-in-source", issuerStatus: "not_applicable" }, before);
      } else if (CONSOLE_CONTEXT.test(window) && CONSOLE_PATH.test(u.pathname)) {
        if (out.filter((x) => x.kind === "console").length < 2) add({ ...base, id: `D${++n}`, kind: "console", url, purpose: "check where the documented developer console stops for an unauthenticated visitor", basis: "documented-in-source", issuerStatus: "not_applicable" });
      }
    }
    for (const m of t.text.matchAll(/issuer["'`:\s=]+(https?:\/\/[^\s"'<>)\]]+)/gi)) {
      const issuer = trim(m[1]!);
      let ok = true;
      try { new URL(issuer); } catch { ok = false; }
      if (!ok) continue;
      for (const kind of ["rfc8414", "oidc"] as const) add({ id: `D${++n}`, kind, url: wellKnownFor(issuer, kind), purpose: `fetch ${kind === "oidc" ? "OpenID Connect" : "RFC 8414"} metadata at the documented issuer`, basis: "derived-from-documented-issuer", documentedIn: t.id, issuer, issuerStatus: "documented" }, "issuer: ");
    }
  }
  return out;
}

export function advertisedCandidates(observations: ProbeObservation[]): { candidates: ProbeCandidate[]; skipped: Array<{ operation: string; reason: string }> } {
  const candidates: ProbeCandidate[] = [];
  const skipped: Array<{ operation: string; reason: string }> = [];
  let n = 0;
  for (const o of observations) {
    // RFC 9728: the protected resource itself names its authorization servers
    const servers = o.metadata?.["authorization_servers"];
    if (o.kind === "rfc9728" && Array.isArray(servers) && (o.issuerStatus === "confirmed" || o.issuerStatus === "documented")) {
      for (const s of servers.slice(0, 2)) {
        if (typeof s !== "string" || !/^https?:\/\//i.test(s)) continue;
        try { candidates.push({ id: `A${++n}`, kind: "rfc8414", url: wellKnownFor(s, "rfc8414"), purpose: "fetch metadata of the authorization server the protected resource names", basis: "advertised-by-confirmed-metadata", issuer: s, issuerStatus: "documented" }); } catch { /* not a usable issuer */ }
      }
    }
    const ep = o.metadata?.["authorization_endpoint"];
    if (typeof ep !== "string") continue;
    if (o.issuerStatus !== "confirmed" && o.issuerStatus !== "documented") {
      skipped.push({ operation: `authorize-dummy via ${o.target}`, reason: "issuer_unconfirmed" });
      continue;
    }
    let base: URL;
    try { base = new URL(ep); } catch { continue; }
    if (isPlaceholderHost(base.hostname)) { skipped.push({ operation: `authorize-dummy via ${o.target}`, reason: "placeholder_host" }); continue; }
    candidates.push({ id: `A${++n}`, kind: "authorize-dummy", url: buildDummyAuthorizeUrl(`${base.origin}${base.pathname}`), purpose: "send one authorization request with a dummy client id to the endpoint advertised by confirmed metadata", basis: "advertised-by-confirmed-metadata", issuer: typeof o.metadata?.["issuer"] === "string" ? String(o.metadata["issuer"]) : undefined, issuerStatus: "not_applicable" });
  }
  return { candidates, skipped };
}
