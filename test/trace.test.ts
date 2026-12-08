// Phase 3C: the local diagnostic trace (off by default, never in production, bounded and redacted) and a simulated
// Composio outage. Loopback sites and a scripted model; no live service is contacted.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { composeGeneration } from "../src/lib/app/compose.ts";
import { generate } from "../src/lib/app/generate.ts";
import { fileTrace } from "../src/lib/app/trace.ts";
import { buildLedger } from "../src/lib/evidence/build.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { runResearch } from "../src/lib/research/run.ts";
import type { ServiceRoute } from "../src/lib/net/policy.ts";
import { pipelineModel, testDeps } from "./helpers/pipeline.ts";
import { buildProvider } from "./helpers/provider.ts";
import { startSite, type Site } from "./helpers/site.ts";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "trace-"));
async function withSite(fn: (site: Site) => Promise<void>) {
  const site = await startSite();
  buildProvider(site);
  try { await fn(site); } finally { await site.close(); }
}
const run = (deps: Parameters<typeof generate>[1]) => generate({ query: "Lichessish", visitor: "v" }, deps, () => {}, new AbortController().signal);

test("a traced run keeps the packet, every model reply and the ledger, with secrets removed", async () => {
  await withSite(async (site) => {
    const dir = tmp();
    // a value that sits inside page text next to quotes and braces: the files must stay readable after redaction
    const secret = "authorization code flow with PKCE";
    const { deps } = testDeps(site, pipelineModel(site), { trace: fileTrace(dir, [secret]) });
    assert.equal((await run(deps)).type, "complete");
    const [id] = fs.readdirSync(dir);
    const read = (f: string) => fs.readFileSync(path.join(dir, id!, f), "utf8");
    assert.ok(JSON.parse(read("packet.json")).sources.length > 0);
    assert.ok(JSON.parse(read("ledger.json")).claims.length > 0);
    const purposes = read("replies.jsonl").trim().split("\n").map((l) => JSON.parse(l).purpose);
    for (const p of ["field_assessment", "normalization", "semantic_check"]) assert.ok(purposes.includes(p), p);
    for (const f of fs.readdirSync(path.join(dir, id!))) assert.ok(!read(f).includes(secret), f);
  });
});

test("tracing is off by default, refused on Vercel, bounded, and never affects a run", async () => {
  assert.equal(composeGeneration({}, new Headers()).deps.trace, undefined);
  assert.equal(composeGeneration({ GENERATION_TRACE: "1" }, new Headers()).deps.trace, undefined);
  assert.equal(composeGeneration({ GENERATION_TRACE: "true", VERCEL: "1" }, new Headers()).deps.trace, undefined);
  assert.ok(composeGeneration({ GENERATION_TRACE: "true" }, new Headers()).deps.trace);
  const full = tmp();
  for (let i = 0; i < 40; i++) fs.mkdirSync(path.join(full, `old-${i}`));
  fileTrace(full, [])("web-new").save("packet", { a: 1 });
  assert.equal(fs.readdirSync(full).length, 40, "no new run is recorded once the folder is full");
  const big = tmp();
  fileTrace(big, [])("web-big").save("packet", { text: "x".repeat(4_000_000) });
  assert.ok(fs.statSync(path.join(big, "web-big", "packet.json")).size <= 3_000_000);
  await withSite(async (site) => {
    const blocked = path.join(tmp(), "a-file");
    fs.writeFileSync(blocked, "");
    const { deps } = testDeps(site, pipelineModel(site), { trace: fileTrace(blocked, []) });
    assert.equal((await run(deps)).type, "complete");
  });
});

test("a Composio outage costs nothing but the managed assessment, and never reads as absence", async () => {
  await withSite(async (site) => {
    const routes: ServiceRoute[] = [{ host: "composio.test", method: "GET", path: /^\/api\/v3\.1\/toolkits\/[A-Za-z0-9_-]+$/ }];
    site.set("composio.test", "/api/v3.1/toolkits/lichessish", { status: 503, body: "unavailable" });
    const llm = pipelineModel(site);
    const packet = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps }, composio: { enabled: true, apiKey: "KEY-NOT-A-REAL-SECRET", baseUrl: site.url("composio.test", "").replace(/\/$/, ""), rules: site.serviceRules, routes } });
    assert.deepEqual([packet.structured.composio.status, packet.structured.composio.reason], ["failed", "http_503"]);
    const ledger = await buildLedger(packet, { llm, evaluationDate: "2026-12-08" });
    const built = buildGuide(ledger, {}, "2026-12-08");
    assert.equal(built.kind, "guide");
    if (built.kind !== "guide") return;
    assert.equal(built.guide.routes.length, 3);
    assert.equal(built.guide.routes[2]!.verdict, "unknown");
    assert.ok(built.guide.managed.properties.every((p) => p.state !== "no"), "an outage is not evidence of absence");
    assert.match(JSON.stringify(built.guide.managed), /composio_lookup_failed:http_503/);
    assert.ok(!JSON.stringify([packet, ledger, built]).includes("KEY-NOT-A-REAL-SECRET"));
  });
});

test("redaction never breaks a trace file, whatever the page text looks like", () => {
  const dir = tmp();
  const page = { text: 'Send api_key="abcdef123456" or {"authorization": "Bearer abcdefghijklmnop"} with each call.', list: ['curl --header "X-Api-Key: zzzzzzzzzz" https://x.test/'] };
  fileTrace(dir, ["abcdef123456"])("web-x").save("packet", page);
  const raw = fs.readFileSync(path.join(dir, "web-x", "packet.json"), "utf8");
  assert.doesNotMatch(raw, /abcdef123456|abcdefghijklmnop|zzzzzzzzzz/);
  assert.equal((JSON.parse(raw) as typeof page).list.length, 1);
});
