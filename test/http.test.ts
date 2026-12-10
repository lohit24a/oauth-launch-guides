import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { handleGenerate, handleShareCurated } from "../src/lib/app/http.ts";
import { composeGeneration } from "../src/lib/app/compose.ts";
import { readEventStream, type StreamLine } from "../src/lib/app/protocol.ts";
import { loadCurated } from "../src/lib/curated/registry.ts";
import { MemoryStore } from "../src/lib/persist/store.ts";
import { buildProvider } from "./helpers/provider.ts";
import { pipelineModel, testDeps } from "./helpers/pipeline.ts";
import { startSite } from "./helpers/site.ts";
import { FakeLlm, reply, fence } from "./helpers/llm.ts";
import { gateClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";

const post = (body: string, headers: Record<string, string> = {}) => new Request("https://guides.example.com/api/generate", { method: "POST", headers: { "content-type": "application/json", host: "guides.example.com", origin: "https://guides.example.com", ...headers }, body });
const never = () => { throw new Error("composition must not run for a rejected request"); };

test("only bounded same-origin JSON requests are accepted, before any dependency is composed", async () => {
  assert.equal((await handleGenerate(post("q=x", { "content-type": "application/x-www-form-urlencoded" }), never)).status, 415);
  assert.equal((await handleGenerate(post('{"query":"x"}', { origin: "https://evil.example" }), never)).status, 403);
  assert.equal((await handleGenerate(post('{"query":"x"}', { "sec-fetch-site": "cross-site" }), never)).status, 403);
  assert.equal((await handleGenerate(post(JSON.stringify({ query: "x".repeat(3000) })), never)).status, 413);
  for (const bad of ["not json", "{}", '{"query":""}', '{"query":"Todoist","extra":1}', `{"query":"${"a".repeat(300)}"}`]) assert.equal((await handleGenerate(post(bad), never)).status, 400, bad.slice(0, 40));
});

test("the stream carries factual activity and ends with one terminal event", async () => {
  const site = await startSite();
  buildProvider(site);
  try {
    const { deps } = testDeps(site, pipelineModel(site));
    const res = await handleGenerate(post('{"query":"Lichessish"}'), () => ({ deps, visitor: "v" }));
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type")!, /x-ndjson/);
    assert.match(res.headers.get("cache-control")!, /no-store/);
    const lines: StreamLine[] = [];
    const out = await readEventStream(res.body!, (l) => lines.push(l));
    assert.equal(out.kind, "terminal");
    if (out.kind === "terminal") assert.equal(out.event.type, "complete");
    assert.ok(lines.filter((l) => l.type === "activity").length > 5);
  } finally { await site.close(); }
});

test("a stream that ends without a terminal event is interrupted, not successful, even with HTTP 200", async () => {
  const cut = (chunks: string[]) => new Response(new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(new TextEncoder().encode(x)); c.close(); } }), { status: 200 });
  const activity = JSON.stringify({ type: "activity", seq: 1, atMs: 5, stage: "research", kind: "k", message: "m" }) + "\n";
  assert.equal((await readEventStream(cut([activity]).body!, () => {})).kind, "interrupted");
  assert.equal((await readEventStream(cut([activity, '{"type":"complete","shareId":"abc"']).body!, () => {})).kind, "interrupted", "a cut-off completion line is not completion");
  const erroring = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode(activity)); c.error(new Error("network")); } });
  assert.equal((await readEventStream(erroring, () => {})).kind, "interrupted");
});

test("production composition is disabled unless every safeguard is configured; research is refused, not attempted", async () => {
  const base = { OPENAI_API_KEY: "k", SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_x", VISITOR_HASH_SECRET: "0123456789abcdef0123456789abcdef", GENERATION_ENABLED: "true" };
  assert.equal(composeGeneration(base, new Headers()).enabled, true);
  for (const missing of ["GENERATION_ENABLED", "OPENAI_API_KEY", "SUPABASE_URL", "SUPABASE_SECRET_KEY", "VISITOR_HASH_SECRET"]) {
    const c = composeGeneration({ ...base, [missing]: undefined }, new Headers());
    assert.equal(c.enabled, false, missing);
    assert.deepEqual(await c.deps.control.reserve("v"), { ok: false, reason: "generation_disabled" });
  }
  assert.equal(composeGeneration({ ...base, SUPABASE_URL: "https://evil.example.com" }, new Headers()).enabled, false, "only a Supabase project host is accepted");
  const { OPENAI_API_KEY: _o, ...anthropicOnly } = base;
  assert.equal(composeGeneration({ ...anthropicOnly, ANTHROPIC_API_KEY: "k" }, new Headers()).enabled, false, "the old model key alone never enables generation");
  assert.equal(composeGeneration(base, new Headers()).deps.provenance, "production");
});

test("sharing a reviewed guide stores one frozen reviewed snapshot per content, with no paid call", async () => {
  resetClaimIds();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "curated-"));
  fs.mkdirSync(path.join(dir, "slack"));
  const ledger = mkLedger([gateClaim("mandatory_approval", "own_production", { approver: "provider" })], { identity: { canonicalName: "Slack", homepageUrl: "https://slack.com/", officialHosts: ["slack.com"] } });
  fs.writeFileSync(path.join(dir, "slack", "v1.json"), JSON.stringify({ schemaVersion: 1, slug: "slack", version: 1, fixture: true, review: { reviewer: "Fixture", reviewedAt: "2026-12-01", recheckAt: "2027-03-01" }, evaluationDate: "2026-12-01", ledger }));
  const store = new MemoryStore();
  const deps = { curated: loadCurated(dir, { allowFixtures: true }), store, provenance: "test" as const };
  const share = () => handleShareCurated(new Request("https://guides.example.com/api/share", { method: "POST", headers: { "content-type": "application/json", host: "guides.example.com", origin: "https://guides.example.com" }, body: '{"slug":"slack"}' }), () => deps);
  const a = (await (await share()).json()) as { path: string };
  const b = (await (await share()).json()) as { path: string };
  assert.match(a.path, /^\/g\/[A-Za-z0-9_-]{22}$/);
  assert.equal(a.path, b.path, "identical content is one snapshot");
  const snap = (await store.get(a.path.slice(3)))!;
  assert.equal(snap.reviewStatus, "reviewed");
  assert.deepEqual(snap.curated, { slug: "slack", version: 1 });
});

test("the task spend cap is wired into the web composition, and an unusable value refuses research", async () => {
  const env = { GENERATION_ENABLED: "true", OPENAI_API_KEY: "KEY-NOT-REAL", SUPABASE_URL: "https://abcdefgh.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_not_real", VISITOR_HASH_SECRET: "v".repeat(64) };
  const on = composeGeneration({ ...env, GENERATION_TASK_CAP_USD: "0.45" }, new Headers());
  assert.equal(on.enabled, true);
  assert.equal(on.deps.spend?.taskCapUsd, 0.45);
  assert.equal(composeGeneration(env, new Headers()).deps.spend, undefined, "unset in normal operation");
  for (const bad of ["O.45", "0", "-1", ""]) {
    const off = composeGeneration({ ...env, GENERATION_TASK_CAP_USD: bad }, new Headers());
    assert.equal(off.enabled, false, JSON.stringify(bad));
    assert.deepEqual(await off.deps.control.reserve("x"), { ok: false, reason: "generation_disabled" });
  }
});

test("the server log line of a run that stops at identity carries the identity decision, never the input text (F3C)", async () => {
  const site = await startSite();
  buildProvider(site);
  const logged: string[] = [];
  const orig = console.log;
  try {
    const other = site.url("lichessish-two.test", "/");
    site.set("lichessish-two.test", "/", { body: "<html><head><title>Lichessish Two</title></head><body><p>Lichessish clone.</p></body></html>" });
    const home = site.url("lichessish.test", "/");
    const model = new FakeLlm((c) => (c.purpose === "identity_candidates"
      ? reply({ text: fence({ candidates: [{ name: "Lichessish", homepageUrl: home, matchStrength: "exact", likelihood: "primary" }, { name: "Lichessish", homepageUrl: other, matchStrength: "exact", likelihood: "plausible" }] }), searchResultUrls: [home, other] })
      : reply({ ok: false, text: "", error: "unexpected" })));
    const { deps } = testDeps(site, model);
    console.log = (...a: unknown[]) => { logged.push(a.map(String).join(" ")); };
    const res = await handleGenerate(post('{"query":"Lichessish secret-input-marker"}'), () => ({ deps, visitor: "v" }));
    await readEventStream(res.body!, () => {});
  } finally { console.log = orig; await site.close(); }
  const line = logged.map((l) => { try { return JSON.parse(l) as Record<string, unknown>; } catch { return null; } }).find((l) => l?.["generation"] !== undefined);
  assert.ok(line, logged.join("\n"));
  assert.ok(["disambiguation", "no_guide"].includes(String(line!["generation"])), String(line!["generation"]));
  assert.ok(line!["identity"], "the identity decision is in the existing log line");
  assert.ok(!JSON.stringify(line).includes("secret-input-marker"), "never the visitor's input");
});
