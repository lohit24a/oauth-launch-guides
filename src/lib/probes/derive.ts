// Deterministic derivation of probe CANDIDATES. Nothing is guessed: every candidate is (a) a standards URL derived
// by RFC rules from a verified origin or a documented issuer, (b) a URL that appears literally in retained
// OFFICIAL text, or (c) an endpoint advertised by metadata whose issuer is documented/confirmed.
import { DISCOVERY_RULES, validateUrl, type LaneRules } from "../net/policy.ts";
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
const CONSOLE_CONTEXT = /(create|register|new)\s+(an?\s+|your\s+)?(new\s+)?(app|application|oauth\s+(app|client)|client)\b/i;
const CONSOLE_PATH = /(apps?|applications?|developer|console|dashboard|clients?|integrations?)/i;

/** An authorization endpoint by its path (an OAuth path segment), as opposed to a page that merely mentions authorization. */
const OAUTH_ENDPOINT_PATH = /\/(?:oauth2?|connect)\//i;

/**
 * `ownHost` marks the application's verified hosts. A documented URL on ANOTHER host is probed only when it is an
 * endpoint by construction: standard metadata, a documented issuer, or an authorization endpoint with an OAuth path
 * (a provider's separate sign-in domain). Reference pages and other vendors' consoles on other hosts are never probed.
 */
export function documentedCandidates(texts: OfficialText[], opts: { cap?: number; rules?: LaneRules; ownHost?: (u: URL) => boolean } = {}): ProbeCandidate[] {
  const cap = opts.cap ?? 12;
  const rules = opts.rules ?? DISCOVERY_RULES;
  const out: ProbeCandidate[] = [];
  const seen = new Set<string>();
  const add = (c: ProbeCandidate) => {
    const key = `${c.kind}|${c.url}`;
    if (seen.has(key) || out.length >= cap) return;
    const v = validateUrl(c.url, rules);
    if (!v.ok) return;
    if (opts.ownHost && !opts.ownHost(v.url)) {
      const endpoint = c.kind === "oidc" || c.kind === "rfc8414" || c.kind === "rfc9728" || (c.kind === "authorize-dummy" && OAUTH_ENDPOINT_PATH.test(v.url.pathname));
      if (!endpoint) return;
    }
    seen.add(key);
    out.push(c);
  };
  let n = 0;
  for (const t of texts) {
    for (const m of t.text.matchAll(URL_RE)) {
      const url = trim(m[0]);
      let u: URL;
      try { u = new URL(url); } catch { continue; }
      const window = t.text.slice(Math.max(0, m.index - 120), m.index + m[0].length + 60);
      const base = { documentedIn: t.id, id: "" };
      if (u.pathname.endsWith("/.well-known/openid-configuration")) {
        add({ ...base, id: `D${++n}`, kind: "oidc", url, purpose: "fetch the documented OpenID Connect discovery document", basis: "documented-in-source", issuer: url.replace(/\/\.well-known\/openid-configuration$/, ""), issuerStatus: "documented" });
      } else if (u.pathname.includes("/.well-known/oauth-authorization-server")) {
        add({ ...base, id: `D${++n}`, kind: "rfc8414", url, purpose: "fetch the documented RFC 8414 authorization server metadata", basis: "documented-in-source", issuer: u.origin, issuerStatus: "documented" });
      } else if (u.pathname.includes("/.well-known/oauth-protected-resource")) {
        add({ ...base, id: `D${++n}`, kind: "rfc9728", url, purpose: "fetch the documented RFC 9728 protected resource metadata", basis: "documented-in-source", issuerStatus: "documented" });
      } else if (/\/(?:oauth2?\/(?:v\d+(?:\.\d+)?\/)?)?(?:authorize|authorization)(?:\/|$)/i.test(u.pathname) && /authori[sz]ation|authorize/i.test(window)) {
        add({ ...base, id: `D${++n}`, kind: "authorize-dummy", url: buildDummyAuthorizeUrl(`${u.origin}${u.pathname}`), purpose: "send one authorization request with a clearly dummy client id to the documented endpoint", basis: "documented-in-source", issuerStatus: "not_applicable" });
      } else if (CONSOLE_CONTEXT.test(window) && CONSOLE_PATH.test(u.pathname)) {
        if (out.filter((x) => x.kind === "console").length < 2) add({ ...base, id: `D${++n}`, kind: "console", url, purpose: "check where the documented developer console stops for an unauthenticated visitor", basis: "documented-in-source", issuerStatus: "not_applicable" });
      }
    }
    for (const m of t.text.matchAll(/issuer["'`:\s=]+(https?:\/\/[^\s"'<>)\]]+)/gi)) {
      const issuer = trim(m[1]!);
      let ok = true;
      try { new URL(issuer); } catch { ok = false; }
      if (!ok) continue;
      for (const kind of ["rfc8414", "oidc"] as const) add({ id: `D${++n}`, kind, url: wellKnownFor(issuer, kind), purpose: `fetch ${kind === "oidc" ? "OpenID Connect" : "RFC 8414"} metadata at the documented issuer`, basis: "derived-from-documented-issuer", documentedIn: t.id, issuer, issuerStatus: "documented" });
    }
  }
  return out;
}

export function advertisedCandidates(observations: ProbeObservation[]): { candidates: ProbeCandidate[]; skipped: Array<{ operation: string; reason: string }> } {
  const candidates: ProbeCandidate[] = [];
  const skipped: Array<{ operation: string; reason: string }> = [];
  let n = 0;
  for (const o of observations) {
    const ep = o.metadata?.["authorization_endpoint"];
    if (typeof ep !== "string") continue;
    if (o.issuerStatus !== "confirmed" && o.issuerStatus !== "documented") {
      skipped.push({ operation: `authorize-dummy via ${o.target}`, reason: "issuer_unconfirmed" });
      continue;
    }
    let base: URL;
    try { base = new URL(ep); } catch { continue; }
    candidates.push({ id: `A${++n}`, kind: "authorize-dummy", url: buildDummyAuthorizeUrl(`${base.origin}${base.pathname}`), purpose: "send one authorization request with a dummy client id to the endpoint advertised by confirmed metadata", basis: "advertised-by-confirmed-metadata", issuer: typeof o.metadata?.["issuer"] === "string" ? String(o.metadata["issuer"]) : undefined, issuerStatus: "not_applicable" });
  }
  return { candidates, skipped };
}
