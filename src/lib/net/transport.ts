// Shared transport core for BOTH lanes. Every hop: validate URL -> check lane rules ->
// resolve DNS -> require EVERY answer to be public -> connect pinned to the validated address.
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import zlib from "node:zlib";
import {
  findCredentialHeaders,
  isPublicIp,
  matchServiceRoute,
  validateUrl,
  type LaneRules,
  type ServiceRoute,
  type UrlCheck,
} from "./policy.ts";

export class NetworkPolicyError extends Error {
  readonly reason: string;
  constructor(reason: string, detail?: string) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = "NetworkPolicyError";
    this.reason = reason;
  }
}

export interface TransportDeps {
  resolve: (host: string) => Promise<string[]>;
  addressAllowed: (ip: string) => boolean;
}

export const defaultDeps: TransportDeps = {
  resolve: async (host) => (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address),
  addressAllowed: isPublicIp,
};

export interface TransportInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** External cancellation: aborts DNS, connect and body streaming. */
  signal?: AbortSignal;
}

/** Race a promise against the shared deadline and an optional abort signal. */
function withDeadline<T>(p: Promise<T>, remainingMs: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) { reject(new NetworkPolicyError("cancelled")); return; }
    const timer = setTimeout(() => { cleanup(); reject(new NetworkPolicyError("timeout")); }, Math.max(1, Math.floor(remainingMs)));
    const onAbort = () => { cleanup(); reject(new NetworkPolicyError("cancelled")); };
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); };
    signal?.addEventListener("abort", onAbort, { once: true });
    p.then((v) => { cleanup(); resolve(v); }, (e) => { cleanup(); reject(e); });
  });
}

export interface TransportResult {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  truncated: boolean;
  finalUrl: string;
  redirectChain: string[];
  elapsedMs: number;
  remoteAddress: string;
}

const DEFAULT_UA = "oauth-launch-guides-spike/0 (research probe)";

export function checkRedirect(from: URL, location: string, rules: LaneRules): UrlCheck {
  let target: URL;
  try {
    target = new URL(location, from);
  } catch {
    return { ok: false, reason: "unparseable_redirect" };
  }
  if (from.protocol === "https:" && target.protocol === "http:") return { ok: false, reason: "scheme_downgrade" };
  return validateUrl(target.toString(), rules);
}

function fail(reason: string, detail?: string): never {
  throw new NetworkPolicyError(reason, detail);
}

export async function transportFetch(
  rawUrl: string,
  init: TransportInit,
  rules: LaneRules,
  deps: TransportDeps = defaultDeps,
  routes?: readonly ServiceRoute[],
): Promise<TransportResult> {
  const started = performance.now();
  const method = (init.method ?? "GET").toUpperCase();
  const headers = init.headers ?? {};
  const timeoutMs = init.timeoutMs ?? 10_000;
  const maxBytes = init.maxBytes ?? 1_048_576;
  const deadline = started + timeoutMs;

  if (init.signal?.aborted) fail("cancelled");
  if (!rules.methods.includes(method)) fail("method_not_allowed", method);
  if (!rules.allowCredentialHeaders && findCredentialHeaders(headers).length > 0) fail("credential_header_not_allowed");

  let current = rawUrl;
  const chain: string[] = [];
  for (let hop = 0; ; hop++) {
    const check = validateUrl(current, rules);
    if (!check.ok) fail(check.reason);
    const url = check.url;

    if (rules.lane === "service") {
      if (!routes || matchServiceRoute(method, url, routes) === null) fail("route_not_allowed", `${method} ${url.host}${url.pathname}`);
    }

    const host = url.hostname.replace(/^\[|\]$/g, "");
    const answers = isIP(host) !== 0 ? [host] : await withDeadline(deps.resolve(host), deadline - performance.now(), init.signal);
    if (answers.length === 0) fail("dns_failed", host);
    for (const a of answers) if (!deps.addressAllowed(a)) fail("address_not_allowed", `${host} -> ${a}`);
    const pinned = answers[0]!;

    const remaining = deadline - performance.now();
    if (remaining <= 0) fail("timeout");
    const res = await rawRequest(url, method, headers, init.body, pinned, remaining, maxBytes, rules.lane === "discovery", init.signal);

    if (res.status >= 300 && res.status < 400 && res.headers["location"]) {
      if (rules.maxRedirects === 0) fail("redirect_not_allowed", `${res.status}`);
      if (hop >= rules.maxRedirects) fail("too_many_redirects");
      const r = checkRedirect(url, res.headers["location"], rules);
      if (!r.ok) fail(r.reason);
      chain.push(r.url.toString());
      current = r.url.toString();
      continue;
    }
    return {
      status: res.status,
      headers: res.headers,
      body: res.body,
      truncated: res.truncated,
      finalUrl: url.toString(),
      redirectChain: chain,
      elapsedMs: Math.round(performance.now() - started),
      remoteAddress: pinned,
    };
  }
}

interface RawResult {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  truncated: boolean;
}

function rawRequest(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  pinnedAddress: string,
  timeoutMs: number,
  maxBytes: number,
  addDefaultUa: boolean,
  signal?: AbortSignal,
): Promise<RawResult> {
  return new Promise<RawResult>((resolve, reject) => {
    const family = isIP(pinnedAddress);
    const lookup = (_h: string, opts: { all?: boolean }, cb: (...a: unknown[]) => void) => {
      if (opts && opts.all) cb(null, [{ address: pinnedAddress, family }]);
      else cb(null, pinnedAddress, family);
    };
    const mod = url.protocol === "https:" ? https : http;
    const outHeaders: Record<string, string> = { "accept-encoding": "gzip, deflate, br", ...lowerKeys(headers) };
    if (addDefaultUa && !("user-agent" in outHeaders)) outHeaders["user-agent"] = DEFAULT_UA;
    if (body !== undefined) outHeaders["content-length"] = String(Buffer.byteLength(body));

    let settled = false;
    const onAbort = () => { req.destroy(); done(() => reject(new NetworkPolicyError("cancelled"))); };
    const done = (fn: () => void) => { if (!settled) { settled = true; clearTimeout(timer); signal?.removeEventListener("abort", onAbort); fn(); } };
    const req = mod.request(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method,
        headers: outHeaders,
        lookup: lookup as never,
        servername: isIP(url.hostname) ? undefined : url.hostname,
      },
      (res) => {
        const respHeaders: Record<string, string> = {};
        for (const [k, v] of Object.entries(res.headers)) respHeaders[k] = Array.isArray(v) ? v.join(", ") : String(v ?? "");
        const enc = (respHeaders["content-encoding"] ?? "").toLowerCase();
        let stream: NodeJS.ReadableStream = res;
        if (enc === "gzip") stream = res.pipe(zlib.createGunzip());
        else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
        else if (enc === "br") stream = res.pipe(zlib.createBrotliDecompress());
        const chunks: Buffer[] = [];
        let total = 0;
        let truncated = false;
        stream.on("data", (c: Buffer) => {
          if (truncated) return;
          if (total + c.length > maxBytes) {
            chunks.push(c.subarray(0, maxBytes - total));
            total = maxBytes;
            truncated = true;
            req.destroy();
            done(() => resolve({ status: res.statusCode ?? 0, headers: respHeaders, body: Buffer.concat(chunks), truncated }));
            return;
          }
          chunks.push(c);
          total += c.length;
        });
        stream.on("end", () => done(() => resolve({ status: res.statusCode ?? 0, headers: respHeaders, body: Buffer.concat(chunks), truncated })));
        stream.on("error", (e) => done(() => reject(new NetworkPolicyError("network_error", (e as Error).message))));
      },
    );
    const timer = setTimeout(() => {
      req.destroy();
      done(() => reject(new NetworkPolicyError("timeout")));
    }, Math.max(1, Math.floor(timeoutMs)));
    req.on("error", (e) => done(() => reject(new NetworkPolicyError("network_error", (e as Error).message))));
    if (signal) { if (signal.aborted) { onAbort(); return; } signal.addEventListener("abort", onAbort, { once: true }); }
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function lowerKeys(h: Record<string, string>): Record<string, string> {
  const o: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) o[k.toLowerCase()] = v;
  return o;
}
