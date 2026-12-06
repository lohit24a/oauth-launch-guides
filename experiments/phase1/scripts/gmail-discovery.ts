// E2-5: fetch Gmail Discovery JSON (development-time aid only) and extract method -> scopes deterministically.
import fs from "node:fs";
import path from "node:path";
import { SourceStore } from "../src/packet/source.ts";
import { EVIDENCE_DIR, emit, keep } from "./lib.ts";

const URL_ = "https://gmail.googleapis.com/$discovery/rest?version=v1";
const store = new SourceStore();
const src = await store.fetch(URL_, { requestedBy: "E2-5" });
keep(src);

interface Method { id?: string; httpMethod?: string; path?: string; scopes?: string[] }
const doc = JSON.parse(src.text) as {
  auth?: { oauth2?: { scopes?: Record<string, { description?: string }> } };
  resources?: Record<string, { methods?: Record<string, Method>; resources?: Record<string, unknown> }>;
};
const methods: Record<string, { httpMethod?: string; path?: string; scopes: string[] }> = {};
function walk(res: Record<string, { methods?: Record<string, Method>; resources?: Record<string, unknown> }>) {
  for (const r of Object.values(res)) {
    for (const m of Object.values(r.methods ?? {})) if (m.id) methods[m.id] = { httpMethod: m.httpMethod, path: m.path, scopes: m.scopes ?? [] };
    if (r.resources) walk(r.resources as typeof res);
  }
}
walk(doc.resources ?? {});
const scopeDescriptions = doc.auth?.oauth2?.scopes ?? {};
const out = { source: src.id, methodCount: Object.keys(methods).length, scopeCount: Object.keys(scopeDescriptions).length, scopes: scopeDescriptions, methods };
fs.writeFileSync(path.join(EVIDENCE_DIR, "gmail-discovery-methods.json"), JSON.stringify(out, null, 2) + "\n");

const rec = emit({
  id: "E-2-5", experiment: "gmail-discovery-json", provider: "google-gmail", target: URL_, method: "GET",
  sanitizedInput: {}, elapsedMs: src.provenance.elapsedMs, status: src.httpStatus,
  responseExcerpt: `content-type=${src.contentType}; methods=${out.methodCount}; scopes=${out.scopeCount}`,
  outcome: out.methodCount > 0 ? "observed: discovery JSON retrieved and parsed" : "observed: no methods parsed",
  evidenceRefs: [src.id], data: { sourceId: src.id, bodyBytes: src.bodyBytes, methodCount: out.methodCount, scopeCount: out.scopeCount, scopeNames: Object.keys(scopeDescriptions) },
});
console.log(JSON.stringify({ id: rec.id, status: rec.status, methods: out.methodCount, scopes: out.scopeCount, source: src.id, elapsedMs: rec.elapsedMs }));
