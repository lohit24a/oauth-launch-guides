import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { assertPublishable, buildSnapshot, contentSha, guideFromSnapshot, newShareId, type Snapshot } from "../src/lib/persist/snapshot.ts";
import { MemoryStore, SupabaseStore, supabaseRoutes, isShareId } from "../src/lib/persist/store.ts";
import { MemoryControl, SupabaseControl, visitorKey } from "../src/lib/persist/control.ts";
import { gateClaim, resetClaimIds } from "./helpers/claims.ts";
import { mkLedger } from "./helpers/ledger.ts";
import { startSite } from "./helpers/site.ts";
import type { Ledger } from "../src/lib/evidence/ledger.ts";

beforeEach(() => resetClaimIds());
const now = new Date("2026-12-07T10:00:00Z");
const caps = () => [
  gateClaim("scope_mapping", "any", { capabilityId: "read", scopes: ["data:read"] }, { field: "capabilities" }),
  gateClaim("scope_mapping", "any", { capabilityId: "write", scopes: ["data:write"] }, { field: "capabilities" }),
  gateClaim("mandatory_approval", "own_production", { approver: "provider" }, { conditions: { when: { capability: ["write"] } } }),
];
const ledger = (): Ledger => mkLedger(caps(), { identity: { homepageUrl: "https://todoist.com/", officialHosts: ["todoist.com"], canonicalName: "Todoist" }, rejected: [{ key: "r", text: "UNVALIDATED MODEL SENTENCE", critical: true, layer: 5, reasons: ["semantic:text_no"] }] });
const snap = (): Snapshot => {
  const r = buildSnapshot(ledger(), { reviewStatus: "ai_generated", evaluationDate: "2026-12-07", now, pipeline: {} });
  if (r.kind !== "snapshot") throw new Error(r.kind);
  return r.snapshot;
};

test("a snapshot freezes the default guide and one guide per supported option, with evidence stored once", () => {
  const s = snap();
  assert.deepEqual(Object.keys(s.variants).sort(), ["", "capability=read", "capability=write"]);
  assert.ok(!JSON.stringify(s).includes("UNVALIDATED MODEL SENTENCE"), "rejected claim text is not persisted");
  const read = guideFromSnapshot(s, { capability: "read" });
  const write = guideFromSnapshot(s, { capability: "write" });
  assert.equal(read.kind, "ok");
  assert.equal(write.kind, "ok");
  if (read.kind !== "ok" || write.kind !== "ok") return;
  assert.equal(write.guide.routes[1]!.verdict, "approval_required");
  assert.notEqual(read.guide.routes[1]!.verdict, "approval_required");
  assert.ok(read.guide.evidence.claims.length > 0, "evidence is reattached");
});

test("scenario parameters are validated explicitly: unsupported values never fall back to the default", () => {
  const s = snap();
  for (const bad of [{ capability: "delete" }, { audience: "public" }, { capability: "read", data: "server" }, { audience: "everyone" }]) {
    const r = guideFromSnapshot(s, bad);
    assert.equal(r.kind, "unsupported", JSON.stringify(bad));
    if (r.kind === "unsupported") assert.ok(r.supported.includes("capability=read"));
  }
  assert.equal(guideFromSnapshot(s, {}).kind, "ok");
});

test("publication needs a resolved identity with a public https site, and test data never reaches the real store", () => {
  const s = snap();
  assert.doesNotThrow(() => assertPublishable(s, "production", "production"));
  assert.throws(() => assertPublishable(s, "test", "production"), /test_data_cannot_be_published/);
  assert.doesNotThrow(() => assertPublishable(s, "test", "memory"));
  for (const homepageUrl of ["http://todoist.com/", "https://acme.test/", "https://127.0.0.1/", "https://localhost/"]) assert.throws(() => assertPublishable({ ...s, identity: { ...s.identity, homepageUrl, officialHosts: [new URL(homepageUrl).hostname] } }, "production", "production"), /unpublishable/, homepageUrl);
  assert.throws(() => assertPublishable({ ...s, identity: { ...s.identity, officialHosts: [] } }, "production", "production"), /unpublishable/);
});

test("share ids are unpredictable, well formed and unique", () => {
  const ids = new Set(Array.from({ length: 200 }, newShareId));
  assert.equal(ids.size, 200);
  assert.ok([...ids].every(isShareId));
  assert.ok(!isShareId("short") && !isShareId("../../etc/passwd/aaaaaaaaaaaa"));
});

test("memory store round trip returns exactly the frozen snapshot", async () => {
  const store = new MemoryStore();
  const s = snap();
  const id = await store.save(newShareId(), s, contentSha(s));
  assert.deepEqual(await store.get(id), s);
  assert.equal(await store.get(newShareId()), null);
});

test("the Supabase store sends the key only in the apikey header, confirms the inserted row and verifies the hash on read", async () => {
  const site = await startSite();
  try {
    const s = snap();
    const sha = contentSha(s);
    const id = newShareId();
    site.set("db.test", "/rest/v1/guide_snapshots", { status: 201, headers: { "content-type": "application/json" }, body: JSON.stringify([{ share_id: id }]) });
    const store = new SupabaseStore({ url: site.url("db.test", "").replace(/\/$/, ""), secretKey: "sb_secret_fixture", rules: site.serviceRules, routes: supabaseRoutes("db.test"), deps: site.deps });
    assert.equal(await store.save(id, s, sha), id);
    const post = site.log.at(-1)!;
    assert.equal(post.method, "POST");
    assert.equal(post.headers["apikey"], "sb_secret_fixture");
    assert.equal(post.headers["authorization"], undefined);
    // read: jsonb may reorder keys; the canonical hash must still match
    const reordered = Object.fromEntries(Object.entries(s).reverse());
    site.set("db.test", "/rest/v1/guide_snapshots", { headers: { "content-type": "application/json" }, body: JSON.stringify([{ snapshot: reordered, content_sha256: sha }]) });
    assert.deepEqual(await store.get(id), s);
    assert.match(site.log.at(-1)!.path, /share_id=eq\./);
    site.set("db.test", "/rest/v1/guide_snapshots", { headers: { "content-type": "application/json" }, body: JSON.stringify([{ snapshot: { ...s, evaluationDate: "2030-01-01" }, content_sha256: sha }]) });
    await assert.rejects(store.get(id), /integrity/);
    site.set("db.test", "/rest/v1/guide_snapshots", { status: 201, headers: { "content-type": "application/json" }, body: "[]" });
    await assert.rejects(store.save(newShareId(), s, sha), /not_confirmed/, "an unconfirmed insert is a failure");
    site.set("db.test", "/rest/v1/guide_snapshots", { status: 500, body: "boom sb_secret_fixture" });
    await assert.rejects(store.save(newShareId(), s, sha), (e: Error) => /persist_http_500/.test(e.message) && !e.message.includes("sb_secret_fixture"));
  } finally { await site.close(); }
});

test("rate/spend control: refusals are reported, and an unreachable or malformed control fails closed", async () => {
  const mem = new MemoryControl({ maxConcurrent: 1, totalUsd: 1, reserveUsd: 0.5 });
  const a = await mem.reserve("v1");
  assert.equal(a.ok, true);
  assert.deepEqual(await mem.reserve("v2"), { ok: false, reason: "concurrency_limit" });
  if (a.ok) await mem.finish(a.id, 0.1, "completed");
  const b = await mem.reserve("v2");
  if (b.ok) await mem.finish(b.id, 0.45, "completed");
  assert.deepEqual(await mem.reserve("v3"), { ok: false, reason: "total_budget" }, "0.55 spent + 0.50 reservation exceeds 1.00");
  const site = await startSite();
  try {
    const mk = () => new SupabaseControl({ url: site.url("db.test", "").replace(/\/$/, ""), secretKey: "sb_secret_fixture", rules: site.serviceRules, routes: supabaseRoutes("db.test"), deps: site.deps });
    assert.deepEqual(await mk().reserve("v"), { ok: false, reason: "limits_unavailable" }, "missing function => refuse");
    site.set("db.test", "/rest/v1/rpc/reserve_generation", { headers: { "content-type": "application/json" }, body: JSON.stringify([{ ok: false, reservation_id: null, reason: "visitor_hour_limit" }]) });
    assert.deepEqual(await mk().reserve("v"), { ok: false, reason: "visitor_hour_limit" });
    site.set("db.test", "/rest/v1/rpc/reserve_generation", { headers: { "content-type": "application/json" }, body: JSON.stringify([{ ok: true, reservation_id: "11111111-1111-1111-1111-111111111111", reason: "" }]) });
    assert.deepEqual(await mk().reserve("v"), { ok: true, id: "11111111-1111-1111-1111-111111111111" });
    site.set("db.test", "/rest/v1/rpc/reserve_generation", { headers: { "content-type": "application/json" }, body: "not json" });
    assert.deepEqual(await mk().reserve("v"), { ok: false, reason: "limits_unavailable" });
  } finally { await site.close(); }
});

test("visitor keys: HMAC of the platform-provided address only; forwarded headers are ignored off-platform; no secret, no key", () => {
  const h = new Headers({ "x-forwarded-for": "203.0.113.9", "x-real-ip": "203.0.113.7", "x-vercel-forwarded-for": "203.0.113.5" });
  const secret = "0123456789abcdef0123456789abcdef";
  assert.equal(visitorKey(h, {}), null);
  assert.equal(visitorKey(h, { VISITOR_HASH_SECRET: "short" }), null);
  const local = visitorKey(h, { VISITOR_HASH_SECRET: secret })!;
  assert.equal(local, visitorKey(new Headers({ "x-forwarded-for": "198.51.100.1" }), { VISITOR_HASH_SECRET: secret }), "spoofable headers do not create new buckets locally");
  const vercel = visitorKey(h, { VISITOR_HASH_SECRET: secret, VERCEL: "1" })!;
  assert.notEqual(vercel, local);
  assert.equal(vercel, visitorKey(new Headers({ "x-vercel-forwarded-for": "203.0.113.5" }), { VISITOR_HASH_SECRET: secret, VERCEL: "1" }));
  assert.ok(!vercel.includes("203.0.113"), "no raw address is kept");
});
