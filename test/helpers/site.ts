// Loopback "internet" for deterministic research tests: virtual hosts served by one 127.0.0.1 server.
// Every *.test hostname resolves to 127.0.0.1 and only 127.0.0.1 passes the address check, so the real
// transport policy (pinning, redirect re-validation) runs unchanged; nothing leaves the machine.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { DISCOVERY_RULES, SERVICE_RULES, type LaneRules, type ServiceRoute } from "../../src/lib/net/policy.ts";
import type { TransportDeps } from "../../src/lib/net/transport.ts";

export interface Route { status?: number; headers?: Record<string, string>; body?: string | Buffer; delayMs?: number; hang?: boolean; location?: string }
export interface Site {
  port: number;
  rules: LaneRules;
  serviceRules: LaneRules;
  deps: TransportDeps;
  log: Array<{ host: string; path: string; method: string; headers: http.IncomingHttpHeaders }>;
  routes: Map<string, Route>;
  url: (host: string, path?: string) => string;
  set: (host: string, path: string, route: Route) => void;
  close: () => Promise<void>;
  inflight: () => { now: number; max: number };
}

export async function startSite(): Promise<Site> {
  const routes = new Map<string, Route>();
  const log: Site["log"] = [];
  let now = 0, max = 0;
  const server = http.createServer((req, res) => {
    const host = String(req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
    const p = req.url ?? "/";
    log.push({ host, path: p, method: req.method ?? "GET", headers: req.headers });
    now++; max = Math.max(max, now);
    res.on("close", () => { now--; });
    const route = routes.get(`${host}${p}`) ?? routes.get(`${host}${p.split("?")[0]}`) ?? null;
    if (!route) { res.statusCode = 404; res.setHeader("content-type", "text/html"); res.end("<html><title>Not found</title><body>not found</body></html>"); return; }
    if (route.hang) return;
    const send = () => {
      res.statusCode = route.location ? 302 : route.status ?? 200;
      if (route.location) res.setHeader("location", route.location);
      for (const [k, v] of Object.entries(route.headers ?? {})) res.setHeader(k, v);
      if (!route.headers?.["content-type"]) res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(route.body ?? "");
    };
    if (route.delayMs) setTimeout(send, route.delayMs); else send();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    rules: { ...DISCOVERY_RULES, schemes: ["http:"], ports: "any" },
    serviceRules: { ...SERVICE_RULES, schemes: ["http:"], ports: "any" },
    deps: { resolve: async () => ["127.0.0.1"], addressAllowed: (ip) => ip === "127.0.0.1" },
    log,
    routes,
    url: (host, path = "/") => `http://${host}:${port}${path}`,
    set: (host, path, route) => { routes.set(`${host}${path}`, route); },
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
    inflight: () => ({ now, max }),
  };
}

export function page(title: string, body = "", extraHead = ""): string {
  return `<html><head><title>${title}</title>${extraHead}</head><body><h1>${title}</h1>${body}</body></html>`;
}
export const serviceRoutesFor = (host: string, pathRe: RegExp): ServiceRoute[] => [{ host, method: "GET", path: pathRe }];
