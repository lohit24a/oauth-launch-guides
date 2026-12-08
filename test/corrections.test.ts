// Correction notices for known misleading historical shares: a separate, committed record shown beside the frozen guide.
// The snapshot, its content hash and every other link stay exactly as they were.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { correctionFor, loadCorrections } from "../src/lib/persist/corrections.ts";

const KNOWN = ["lfInNoW9e0-b2Q3LUlg-tg", "0k9MFkKfh-lZ-SatoLPt9g", "cCud5kNBqA8tvP8p7t7sGg", "hOlgubl7r3xAnViWUf6DXQ"];

test("the four known misleading shares carry a correction notice; every other share has none", () => {
  for (const id of KNOWN) {
    const c = correctionFor(id);
    assert.ok(c, id);
    assert.match(c!.recordedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(c!.notice.length > 40);
  }
  assert.match(correctionFor("lfInNoW9e0-b2Q3LUlg-tg")!.notice, /Self-service/);
  assert.match(correctionFor("0k9MFkKfh-lZ-SatoLPt9g")!.notice, /Spotify Soloist/);
  assert.match(correctionFor("cCud5kNBqA8tvP8p7t7sGg")!.notice, /pricing line/);
  assert.match(correctionFor("hOlgubl7r3xAnViWUf6DXQ")!.notice, /Paper API alpha/);
  assert.equal(correctionFor("V1tTrQ3VIQOxDzNUPpUBCA"), null, "a share with no recorded error has no notice");
  assert.equal(correctionFor("../../etc/passwd"), null);
});

test("a malformed corrections file fails loudly instead of hiding a notice", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "corrections-"));
  const file = (body: unknown) => { const f = path.join(dir, `${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(body)); return f; };
  assert.throws(() => loadCorrections(file({ schemaVersion: 1, shares: [{ shareId: "bad id", recordedAt: "2026-12-08", notice: "x".repeat(50), record: "r" }] })));
  const one = { shareId: "lfInNoW9e0-b2Q3LUlg-tg", recordedAt: "2026-12-08", notice: "y".repeat(50), record: "sample-checks/x.md" };
  assert.throws(() => loadCorrections(file({ schemaVersion: 1, shares: [one, one] })), /duplicate/);
  assert.equal(loadCorrections(file({ schemaVersion: 1, shares: [one] })).get(one.shareId)?.notice, one.notice);
});
