import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { redact, excerpt, safeHeaders, istTimestamp, collectSecrets } from "../src/evidence/sanitize.ts";
import { writeEvidence, type EvidenceRecord } from "../src/evidence/record.ts";

test("redact removes known secret values and credential-shaped strings", () => {
  const secret = "sk-ant-api03-ABCDEFGHIJKLMNOP1234567890";
  const out = redact(`key=${secret} and Bearer abcdefghijklmnop1234 and x-api-key: zzzzzzzzzzzz`, [secret]);
  assert.ok(!out.includes(secret));
  assert.ok(!out.includes("abcdefghijklmnop1234"));
  assert.ok(!out.includes("zzzzzzzzzzzz"));
  assert.ok(out.includes("[REDACTED]"));
});

test("redact ignores very short 'secrets' so ordinary text is not mangled", () => {
  assert.equal(redact("hello world", ["he"]), "hello world");
});

test("excerpt truncates to the limit and marks truncation", () => {
  const e = excerpt("a".repeat(900), 500);
  assert.ok(e.length <= 520);
  assert.ok(e.endsWith("[truncated]"));
  assert.equal(excerpt("short", 500), "short");
});

test("safeHeaders keeps only allowlisted headers", () => {
  const h = safeHeaders({ "content-type": "text/html", "set-cookie": "a=b", "x-ratelimit-remaining": "5", authorization: "Bearer x", "retry-after": "3" });
  assert.deepEqual(Object.keys(h).sort(), ["content-type", "retry-after", "x-ratelimit-remaining"]);
});

test("istTimestamp formats Asia/Kolkata (UTC+05:30)", () => {
  assert.equal(istTimestamp(new Date("2026-12-06T12:00:00Z")), "2026-12-06 17:30:00 IST");
});

test("collectSecrets reads configured env values without exposing names or values in errors", () => {
  const s = collectSecrets({ ANTHROPIC_API_KEY: "abcdefghijkl", COMPOSIO_API_KEY: "", SUPABASE_URL: "https://x.supabase.co", OTHER: "nope-nope-nope" });
  assert.deepEqual(s.sort(), ["abcdefghijkl", "https://x.supabase.co"].sort());
});

test("writeEvidence redacts secrets in every string field before writing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "evid-"));
  const secret = "SECRETVALUE1234567890";
  const rec: EvidenceRecord = {
    id: "E-test-1", experiment: "unit", provider: "composio", target: "https://example.com/?k=" + secret, method: "GET",
    sanitizedInput: { note: secret }, timestampUtc: "2026-12-06T12:00:00.000Z", timestampIst: "2026-12-06 17:30:00 IST",
    elapsedMs: 5, status: 200, responseExcerpt: `body ${secret}`, outcome: "observed", evidenceRefs: [],
  };
  const file = writeEvidence(rec, { dir, secrets: [secret] });
  const text = fs.readFileSync(file, "utf8");
  assert.ok(!text.includes(secret));
  assert.ok(text.includes("E-test-1"));
  fs.rmSync(dir, { recursive: true, force: true });
});
