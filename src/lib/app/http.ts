// HTTP boundary of the two endpoints: bounded same-origin JSON only, then an NDJSON stream with heartbeat and
// cancellation on disconnect. No cookies or sessions exist; the origin and content-type checks stop other sites from
// triggering paid research through a visitor's browser.
import { z } from "zod";
import type { CuratedRegistry } from "../curated/registry.ts";
import { assertPublishable, buildSnapshot, contentSha, newShareId } from "../persist/snapshot.ts";
import type { SnapshotStore } from "../persist/store.ts";
import { generate, type GenerateDeps } from "./generate.ts";
import type { StreamLine } from "./protocol.ts";

const MAX_BODY = 2048;
const HEARTBEAT_MS = 10_000;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<{ ok: true; value: T } | { ok: false; response: Response }> {
  const reject = (status: number, error: string) => ({ ok: false as const, response: json(status, { error }) });
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return reject(415, "send application/json");
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return reject(403, "cross-site requests are not accepted");
  const origin = request.headers.get("origin");
  if (origin) {
    let host = "";
    try { host = new URL(origin).host; } catch { host = ""; }
    if (!host || host !== (request.headers.get("host") ?? new URL(request.url).host)) return reject(403, "cross-origin requests are not accepted");
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY) return reject(413, "request too large");
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return reject(400, "invalid JSON"); }
  const parsed = schema.safeParse(raw);
  return parsed.success ? { ok: true, value: parsed.data } : reject(400, "invalid request");
}

export async function handleGenerate(request: Request, compose: () => { deps: GenerateDeps; visitor: string }): Promise<Response> {
  const body = await readBody(request, z.object({ query: z.string().min(1).max(200), who: z.enum(["own", "client", "product"]).optional() }).strict());
  if (!body.ok) return body.response;
  const { deps, visitor } = compose();
  const ac = new AbortController();
  request.signal.addEventListener("abort", () => ac.abort(), { once: true });
  const encoder = new TextEncoder();
  const t0 = performance.now();
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (l: StreamLine) => { try { controller.enqueue(encoder.encode(JSON.stringify(l) + "\n")); } catch { /* the client went away */ } };
      heartbeat = setInterval(() => send({ type: "heartbeat", atMs: Math.round(performance.now() - t0) }), HEARTBEAT_MS);
      try {
        // a run that stops at identity reports its decision here (server-only; never streamed, never stored)
        let identity: Record<string, unknown> | undefined;
        const t = await generate({ query: body.value.query, visitor, ...(body.value.who ? { who: body.value.who } : {}) }, { ...deps, onDiagnostics: (r) => { identity = r; } }, send, ac.signal);
        // factual operational log: outcome and measurements only (no input text, no ids of the visitor)
        console.log(JSON.stringify({ generation: t.type, ms: Math.round(performance.now() - t0), ...(t.type === "complete" ? { metrics: t.metrics } : {}), ...(t.type === "error" ? { code: t.code } : {}), ...(identity ?? {}) }));
      } finally {
        clearInterval(heartbeat);
        try { controller.close(); } catch { /* already closed */ }
      }
    },
    cancel() { clearInterval(heartbeat); ac.abort(); },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}

export interface ShareDeps { curated: CuratedRegistry; store: SnapshotStore; provenance: "production" | "test" }

/** Save the exact evaluated result of a reviewed guide (idempotent by content, so repeated requests add nothing). */
export async function handleShareCurated(request: Request, compose: () => ShareDeps): Promise<Response> {
  const body = await readBody(request, z.object({ slug: z.string().regex(/^[a-z0-9-]{2,60}$/) }).strict());
  if (!body.ok) return body.response;
  const deps = compose();
  const guide = deps.curated.latest(body.value.slug);
  if (!guide) return json(404, { error: "no reviewed guide with that name" });
  const built = buildSnapshot(guide.ledger, { reviewStatus: "reviewed", evaluationDate: guide.evaluationDate, now: new Date(), pipeline: {}, curated: { slug: guide.slug, version: guide.version }, review: guide.review });
  if (built.kind !== "snapshot") return json(409, { error: "this guide cannot be shared" });
  try {
    assertPublishable(built.snapshot, deps.provenance, deps.store.kind);
    const id = await deps.store.save(newShareId(), built.snapshot, contentSha(built.snapshot));
    return json(200, { path: `/g/${id}` });
  } catch { return json(503, { error: "the share copy could not be saved" }); }
}
