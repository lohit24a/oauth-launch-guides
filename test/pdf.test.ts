// Official PDF documentation (D11): read in a worker that is killed when a file is too slow or too large to open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { extractPdfText } from "../src/lib/sources/pdf.ts";
import { SourceStore } from "../src/lib/sources/store.ts";
import { classifySource } from "../src/lib/sources/classify.ts";
import { startSite } from "./helpers/site.ts";
import { makePdf } from "./helpers/pdf.ts";

test("a PDF's text is read with its page numbers", async () => {
  const r = await extractPdfText(makePdf([["Apps must be approved before production access.", "Review takes up to 10 business days."], ["Rate limit: 100 requests per minute."]]));
  assert.ok(r.ok, JSON.stringify(r));
  if (!r.ok) return;
  assert.match(r.text, /^## Page 1\nApps must be approved before production access\.\nReview takes up to 10 business days\./);
  assert.match(r.text, /## Page 2\nRate limit: 100 requests per minute\./);
  assert.deepEqual([r.pagesRead, r.totalPages], [2, 2]);
});

test("only the first 40 pages of a long PDF are read, and the record says so", async () => {
  const r = await extractPdfText(makePdf(Array.from({ length: 55 }, (_, i) => [`Section ${i + 1}.`])));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual([r.pagesRead, r.totalPages], [40, 55]);
  assert.ok(r.text.includes("Section 40.") && !r.text.includes("Section 41."));
});

test("malformed input and a decompression bomb fail safely, and the next PDF still reads", async () => {
  for (const bad of [Buffer.from("%PDF-1.7\nnot really"), makePdf([["x"]]).subarray(0, 120), Buffer.from("<html></html>")]) {
    const r = await extractPdfText(bad);
    assert.equal(r.ok, false);
  }
  const bomb = makePdf([[""]], { rawStream: Buffer.alloc(600 * 1024 * 1024, 0x20) });
  assert.ok(bomb.length < 1024 * 1024, "a small file that inflates enormously");
  const r = await extractPdfText(bomb);
  assert.equal(r.ok, false, JSON.stringify(r).slice(0, 200));
  const after = await extractPdfText(makePdf([["Still reading."]]));
  assert.ok(after.ok);
});

test("a PDF that takes too long is stopped at the time limit", async () => {
  const r = await extractPdfText(makePdf([["x"]]), { timeoutMs: 1 });
  assert.deepEqual(r, { ok: false, reason: "too_slow" });
});

test("only an official PDF becomes evidence; the record says it was read from a PDF", async () => {
  const site = await startSite();
  try {
    const body = makePdf([["Partner apps require a security review before listing."]]);
    site.set("docs.acme.test", "/partner.pdf", { headers: { "content-type": "application/pdf" }, body });
    site.set("other.test", "/partner.pdf", { headers: { "content-type": "application/pdf" }, body });
    const scope = { officialHosts: ["docs.acme.test"], officialApexes: [], officialPathPrefixes: [] };
    const store = new SourceStore({ rules: site.rules, deps: site.deps, classify: (u) => classifySource(u, scope) });
    const ours = await store.fetch(site.url("docs.acme.test", "/partner.pdf"));
    assert.match(ours.text, /Partner apps require a security review before listing\./);
    assert.equal(ours.sourceType, "text");
    assert.deepEqual(ours.provenance.pdf, { pagesRead: 1, totalPages: 1 });
    const theirs = await store.fetch(site.url("other.test", "/partner.pdf"));
    assert.equal(theirs.text, "", "an unofficial PDF is never opened");
    assert.deepEqual(theirs.provenance.pdf, { failed: "not_official" });
  } finally { await site.close(); }
});
