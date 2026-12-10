// Shared network safety policy. Used by BOTH lanes (credentialed service lane and
// uncredentialed discovery lane). Pure functions only: no I/O.
import { isIP } from "node:net";

export interface LaneRules {
  readonly lane: "discovery" | "service";
  readonly schemes: readonly string[];
  readonly ports: readonly number[] | "any";
  readonly methods: readonly string[];
  readonly maxRedirects: number;
  readonly allowCredentialHeaders: boolean;
}

export const DISCOVERY_RULES: LaneRules = {
  lane: "discovery",
  schemes: ["https:", "http:"],
  ports: [80, 443],
  methods: ["GET", "HEAD"],
  maxRedirects: 3,
  allowCredentialHeaders: false,
};

export const SERVICE_RULES: LaneRules = {
  lane: "service",
  schemes: ["https:"],
  ports: [443],
  methods: ["GET", "POST"],
  maxRedirects: 0, // credentialed calls never follow redirects
  allowCredentialHeaders: true,
};

// ---------- IP classification ----------

function parseIPv4(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

function inV4(o: number[], a: number, b: number, c: number, d: number, bits: number): boolean {
  const ip = ((o[0]! << 24) | (o[1]! << 16) | (o[2]! << 8) | o[3]!) >>> 0;
  const net = ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ip & mask) === (net & mask);
}

const V4_BLOCKED: Array<[number, number, number, number, number]> = [
  [0, 0, 0, 0, 8],
  [10, 0, 0, 0, 8],
  [100, 64, 0, 0, 10],
  [127, 0, 0, 0, 8],
  [169, 254, 0, 0, 16],
  [172, 16, 0, 0, 12],
  [192, 0, 0, 0, 24],
  [192, 0, 2, 0, 24],
  [192, 88, 99, 0, 24],
  [192, 168, 0, 0, 16],
  [198, 18, 0, 0, 15],
  [198, 51, 100, 0, 24],
  [203, 0, 113, 0, 24],
  [224, 0, 0, 0, 4],
  [240, 0, 0, 0, 4],
];

function isPublicV4(o: number[]): boolean {
  return !V4_BLOCKED.some(([a, b, c, d, bits]) => inV4(o, a, b, c, d, bits));
}

function expandIPv6(ip: string): number[] | null {
  let s = ip;
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  // trailing dotted IPv4
  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIPv4(tail);
    if (!v4) return null;
    const hi = ((v4[0]! << 8) | v4[1]!).toString(16);
    const lo = ((v4[2]! << 8) | v4[3]!).toString(16);
    s = `${s.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 0) return null;
  const groups = halves.length === 1 ? head : [...head, ...Array<string>(missing).fill("0"), ...rest];
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out.length === 8 ? out : null;
}

export function isPublicIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const o = parseIPv4(ip);
    return o !== null && isPublicV4(o);
  }
  if (v === 6) {
    const g = expandIPv6(ip);
    if (!g) return false;
    // IPv4-mapped ::ffff:a.b.c.d  -> judge the embedded IPv4
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
      return isPublicV4([g[6]! >> 8, g[6]! & 255, g[7]! >> 8, g[7]! & 255]);
    }
    if (g.every((x) => x === 0)) return false; // ::
    if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return false; // ::1
    const first = g[0]!;
    if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 ULA
    if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
    if ((first & 0xff00) === 0xff00) return false; // multicast
    if ((first & 0xe000) !== 0x2000) return false; // only 2000::/3 global unicast is allowed
    if (first === 0x2001 && g[1] === 0x0db8) return false; // documentation
    if (first === 0x2001 && g[1] === 0) return false; // Teredo
    if (first === 0x2002) return false; // 6to4 (embeds IPv4; not trusted)
    return true;
  }
  return false;
}

// ---------- URL validation ----------

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".localdomain", ".home.arpa", ".lan", ".corp"];

export function validateUrl(input: string, rules: LaneRules): UrlCheck {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: "unparseable_url" };
  }
  if (!rules.schemes.includes(url.protocol)) return { ok: false, reason: `scheme_not_allowed:${url.protocol}` };
  if (url.username !== "" || url.password !== "") return { ok: false, reason: "userinfo_not_allowed" };
  const port = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);
  if (rules.ports !== "any" && !rules.ports.includes(port)) return { ok: false, reason: `port_not_allowed:${port}` };
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, ""); // "localhost." is localhost
  if (host === "") return { ok: false, reason: "empty_host" };
  if (isIP(host) !== 0) {
    if (!isPublicIp(host)) return { ok: false, reason: "non_public_ip_literal" };
    return { ok: true, url };
  }
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return { ok: false, reason: "internal_hostname" };
  if (!host.includes(".")) return { ok: false, reason: "single_label_hostname" };
  return { ok: true, url };
}

// ---------- service-lane allowlist ----------

export interface ServiceRoute {
  readonly host: string;
  readonly method: "GET" | "POST";
  readonly path: RegExp;
}

const SLUG = "[A-Za-z0-9_-]+";
export const SERVICE_ROUTES: readonly ServiceRoute[] = [
  // Composio: read-only catalog, listing and scope-computation endpoints only.
  { host: "backend.composio.dev", method: "GET", path: /^\/api\/v3\.1\/toolkits$/ },
  { host: "backend.composio.dev", method: "GET", path: new RegExp(`^/api/v3\\.1/toolkits/${SLUG}$`) },
  { host: "backend.composio.dev", method: "GET", path: new RegExp(`^/api/v3\\.1/toolkits/${SLUG}/scopes$`) },
  { host: "backend.composio.dev", method: "GET", path: new RegExp(`^/api/v3\\.1/toolkits/${SLUG}/scopes/grant_context$`) },
  { host: "backend.composio.dev", method: "POST", path: new RegExp(`^/api/v3\\.1/toolkits/${SLUG}/scopes/recommended$`) },
  { host: "backend.composio.dev", method: "POST", path: new RegExp(`^/api/v3\\.1/toolkits/${SLUG}/scopes/coverage$`) },
  { host: "backend.composio.dev", method: "GET", path: /^\/api\/v3\.1\/tools$/ },
  { host: "backend.composio.dev", method: "GET", path: /^\/api\/v3\.1\/triggers_types$/ },
  // Jina Reader: one rendered read of an already-verified official documentation URL (owner decision 2026-12-10).
  // GET only, the target URL in the path, no redirects (service lane); the reply is checked before any use.
  { host: "r.jina.ai", method: "GET", path: /^\/https:\/\/[A-Za-z0-9.-]+(?::443)?\/\S*$/ },
  // OpenAI: the Responses API only (the production model, 2026-12-10).
  { host: "api.openai.com", method: "POST", path: /^\/v1\/responses$/ },
  // Anthropic: messages, token counting, model listing (Phase 1 code and local tools only).
  { host: "api.anthropic.com", method: "POST", path: /^\/v1\/messages$/ },
  { host: "api.anthropic.com", method: "POST", path: /^\/v1\/messages\/count_tokens$/ },
  { host: "api.anthropic.com", method: "GET", path: /^\/v1\/models$/ },
  { host: "api.anthropic.com", method: "GET", path: new RegExp(`^/v1/models/${SLUG}$`) },
];

export function matchServiceRoute(method: string, url: URL, routes: readonly ServiceRoute[]): ServiceRoute | null {
  const m = method.toUpperCase();
  return routes.find((r) => r.host === url.hostname.toLowerCase() && r.method === m && r.path.test(url.pathname)) ?? null;
}

// ---------- header policy ----------

const CREDENTIAL_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "x-user-api-key",
  "api-key",
  "apikey", // Supabase publishable/secret keys travel in this header
  "cookie",
  "x-auth-token",
]);

export function findCredentialHeaders(headers: Record<string, string>): string[] {
  return Object.keys(headers)
    .map((k) => k.toLowerCase())
    .filter((k) => CREDENTIAL_HEADERS.has(k));
}
