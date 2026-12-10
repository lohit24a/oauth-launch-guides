import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generate, replyMetrics, type GenerateDeps } from "../src/lib/app/generate.ts";
import { isTerminal, type StreamLine, type TerminalLine } from "../src/lib/app/protocol.ts";
import { loadCurated } from "../src/lib/curated/registry.ts";
import { MemoryStore } from "../src/lib/persist/store.ts";
import { guideFromSnapshot } from "../src/lib/persist/snapshot.ts";
import { buildProvider, HOST } from "./helpers/provider.ts";
import { pipelineModel, testDeps } from "./helpers/pipeline.ts";
import { startSite, type Site } from "./helpers/site.ts";
import { FakeLlm, reply, fence } from "./helpers/llm.ts";
import { mkLedger } from "./helpers/ledger.ts";

async function withSite(fn: (site: Site) => Promise<void>, delayMs = 0) {
  const site = await startSite();
  buildProvider(site, { delayMs });
  try { await fn(site); } finally { await site.close(); }
}
async function run(query: string, deps: GenerateDeps, signal = new AbortController().signal, onLine?: (l: StreamLine) => void) {
  const lines: StreamLine[] = [];
  const terminal = await generate({ query, visitor: "v" }, deps, (l) => { lines.push(l); onLine?.(l); }, signal);
  assert.equal(lines.filter(isTerminal).length, 1, "exactly one terminal event");
  assert.equal(lines.at(-1), terminal);
  return { lines, terminal };
}
const is = <T extends TerminalLine["type"]>(t: TerminalLine, type: T): Extract<TerminalLine, { type: T }> => { assert.equal(t.type, type, JSON.stringify(t)); return t as never; };

test("search to share: real stage activity, one shared allowance, and completion only after the snapshot is stored", async () => {
  await withSite(async (site) => {
    const model = pipelineModel(site);
    const { deps, store, control } = testDeps(site, model);
    let storedWhenCompleted = false;
    const pending: Array<Promise<void>> = [];
    const { lines, terminal } = await run("Lichessish", deps, undefined, (l) => { if (l.type === "complete") pending.push(store.get(l.shareId).then((s) => { storedWhenCompleted = !!s; })); });
    await Promise.all(pending);
    const done = is(terminal, "complete");
    assert.ok(storedWhenCompleted);
    assert.equal(done.path, `/g/${done.shareId}`);
    const stages = new Set(lines.flatMap((l) => (l.type === "activity" ? [l.stage] : [])));
    assert.deepEqual([...stages].sort(), ["evidence", "persist", "research"]);
    assert.ok(lines.some((l) => l.type === "activity" && l.kind === "source_retrieved"));
    assert.ok(lines.some((l) => l.type === "activity" && l.kind === "semantic_check_finished"));
    const purposes = model.calls.map((c) => c.purpose);
    assert.deepEqual(purposes.slice(-2), ["normalization", "semantic_check"]);
    assert.ok(purposes.length <= 12);
    const snapshot = (await store.get(done.shareId))!;
    assert.equal(snapshot.reviewStatus, "ai_generated");
    assert.equal(guideFromSnapshot(snapshot, {}).kind, "ok");
    const calls = model.calls.length;
    guideFromSnapshot((await store.get(done.shareId))!, {});
    assert.equal(model.calls.length, calls, "opening a share makes no model call");
    assert.ok(control.spentUsd() < 0.5, "the reservation was finalized with actual spend");
    for (const k of ["researchMs", "evidenceMs", "persistMs", "totalMs", "claudeCalls", "inputTokens", "estimatedUsd", "httpRequests"]) assert.ok(k in done.metrics, k);
  });
});

test("research that keeps wanting more rounds cannot consume the validation allowance", async () => {
  await withSite(async (site) => {
    // one finding, so there is something for normalization to read
    const model = pipelineModel(site, { unresolvedForever: true, oneFinding: true });
    const { deps } = testDeps(site, model, { researchLimits: { claude: { maxCalls: 4 } } });
    const { terminal } = await run("Lichessish", deps);
    is(terminal, "complete");
    const purposes = model.calls.map((c) => c.purpose);
    assert.ok(purposes.filter((p) => p !== "normalization" && p !== "semantic_check").length <= 4);
    assert.ok(purposes.includes("normalization") || purposes.includes("semantic_check"), "validation still ran");
  });
});

test("a persistence failure is never reported as success and creates no share link", async () => {
  await withSite(async (site) => {
    class Broken extends MemoryStore { override async save(): Promise<string> { throw new Error("persist_http_500"); } }
    const { deps, control } = testDeps(site, pipelineModel(site), { store: new Broken() });
    const { lines, terminal } = await run("Lichessish", deps);
    const err = is(terminal, "error");
    assert.equal(err.code, "persistence_failed");
    assert.ok(err.summary?.sentence && err.summary.nextAction, "the supported result is still summarised");
    assert.ok(!lines.some((l) => l.type === "complete"));
    assert.ok(!JSON.stringify(lines).includes("/g/"), "no share path appears anywhere");
    assert.ok(control.spentUsd() < 0.5);
  });
});

test("a curated alias is served without research, reservation or model calls; broad names ask which product", async () => {
  await withSite(async (site) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "curated-"));
    fs.mkdirSync(path.join(dir, "gmail"));
    fs.writeFileSync(path.join(dir, "gmail", "v1.json"), JSON.stringify({ schemaVersion: 1, slug: "gmail", version: 1, fixture: true, review: { reviewer: "Fixture", reviewedAt: "2026-12-01", recheckAt: "2027-03-01" }, evaluationDate: "2026-12-01", ledger: mkLedger([]) }));
    const model = pipelineModel(site);
    let reserved = 0;
    const { deps } = testDeps(site, model, { curated: loadCurated(dir, { allowFixtures: true }), control: { reserve: async () => { reserved++; return { ok: true, id: "x" }; }, finish: async () => {} } });
    for (const q of ["Google Gmail", "https://mail.google.com/"]) assert.equal(is((await run(q, deps)).terminal, "curated").path, "/guides/gmail", q);
    const amb = is((await run("Google Workspace", deps)).terminal, "disambiguation");
    assert.ok(amb.choices.length >= 2);
    assert.equal(model.calls.length, 0);
    assert.equal(reserved, 0);
  });
});

test("limits refuse the run before any model call, and an unavailable limit check fails closed", async () => {
  await withSite(async (site) => {
    for (const [control, reason] of [
      [{ reserve: async () => ({ ok: false as const, reason: "visitor_hour_limit" }), finish: async () => {} }, "visitor_hour_limit"],
      [{ reserve: async () => { throw new Error("db down"); }, finish: async () => {} }, "limits_unavailable"],
    ] as const) {
      const model = pipelineModel(site);
      const { deps } = testDeps(site, model, { control });
      assert.equal(is((await run("Lichessish", deps)).terminal, "refused").reason, reason);
      assert.equal(model.calls.length, 0);
    }
  });
});

test("a made-up application yields no guide and nothing is persisted; unreachable sites are not called nonexistent", async () => {
  await withSite(async (site) => {
    const ghost = site.url("ghost.test", "/");
    const model = new FakeLlm(() => reply({ text: fence({ candidates: [{ name: "Zorblatt Quillfeather", homepageUrl: ghost, matchStrength: "exact" }] }), searchResultUrls: [] }));
    const { deps, store } = testDeps(site, model);
    const made = is((await run("Zorblatt Quillfeather", deps)).terminal, "no_guide");
    assert.equal(made.category, "not_verified");
    assert.match(made.message, /no guide was generated/i);
    site.set("down.test", "/", { status: 503, body: "unavailable" });
    const down = is((await run(site.url("down.test", "/"), deps)).terminal, "no_guide");
    assert.equal(down.category, "site_unreachable");
    assert.match(down.message, /not evidence that the application does not exist/);
    assert.equal(await store.get("AAAAAAAAAAAAAAAAAAAAAA"), null);
  });
});

test("security smoke: private destinations are rejected and a redirect to a private destination is never followed", async () => {
  await withSite(async (site) => {
    const model = pipelineModel(site);
    const { deps } = testDeps(site, model);
    for (const q of ["http://127.0.0.2/", "http://169.254.169.254/latest/meta-data/", "http://10.0.0.8/admin", "http://localhost:8080/", "http://intranet.internal/"]) {
      assert.equal(is((await run(q, deps)).terminal, "no_guide").category, "rejected_input", q);
    }
    assert.equal(site.log.length, 0, "no request was made for private inputs");
    site.set("hop.test", "/", { location: "http://169.254.169.254/latest/meta-data/" });
    const r = is((await run(site.url("hop.test", "/"), deps)).terminal, "no_guide");
    assert.equal(r.category, "site_unreachable");
    assert.deepEqual(site.log.map((l) => l.host), ["hop.test"], "only the first hop was requested");
    assert.equal(model.calls.length, 0);
  });
});

test("cancellation stops the run, saves nothing and finalizes the reservation", async () => {
  await withSite(async (site) => {
    const ac = new AbortController();
    const finished: string[] = [];
    const { deps, store } = testDeps(site, pipelineModel(site), { control: { reserve: async () => ({ ok: true, id: "r1" }), finish: async (_id, _usd, status) => { finished.push(status); } } });
    setTimeout(() => ac.abort(), 60);
    const { terminal } = await run("Lichessish", deps, ac.signal);
    is(terminal, "cancelled");
    assert.deepEqual(finished, ["cancelled"]);
    assert.equal(await store.get("AAAAAAAAAAAAAAAAAAAAAA"), null);
    void HOST;
  }, 150);
});

test("a test-composed run can never write to a production store", async () => {
  await withSite(async (site) => {
    let wrote = false;
    const prod = { kind: "production" as const, save: async () => { wrote = true; return "x"; }, get: async () => null };
    const { deps } = testDeps(site, pipelineModel(site), { store: prod });
    assert.equal(is((await run("Lichessish", deps)).terminal, "error").code, "unpublishable");
    assert.equal(wrote, false);
  });
});

test("stored pipeline metrics carry only what the provider reported: served models, cut-off replies, reasoning tokens", () => {
  assert.deepEqual(replyMetrics([undefined, undefined]), {}, "nothing reported, nothing stored");
  assert.deepEqual(replyMetrics([{ status: "completed", servedModel: "gpt-6.2-sol-a", reasoningTokens: 100 }, { status: "incomplete", servedModel: "gpt-6.2-sol-a", reasoningTokens: 900 }, undefined, { status: "completed", servedModel: "gpt-6.2-sol-b" }]),
    { servedModels: "gpt-6.2-sol-a,gpt-6.2-sol-b", incompleteReplies: 1, reasoningTokens: 1000 });
});
