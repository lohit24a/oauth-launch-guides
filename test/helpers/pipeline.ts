// A scripted model covering BOTH stages over the loopback "Lichessish" provider, plus test dependencies for generate().
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LlmCall } from "../../src/lib/claude/port.ts";
import { loadCurated } from "../../src/lib/curated/registry.ts";
import type { GenerateDeps } from "../../src/lib/app/generate.ts";
import { MemoryControl } from "../../src/lib/persist/control.ts";
import { MemoryStore } from "../../src/lib/persist/store.ts";
import { FakeLlm, reply } from "./llm.ts";
import { ids, mc } from "./model.ts";
import { scriptedModel } from "./provider.ts";
import type { Site } from "./site.ts";

export function pipelineModel(site: Site, o: Parameters<typeof scriptedModel>[1] = {}) {
  const research = scriptedModel(site, o);
  return new FakeLlm(async (c: LlmCall) => {
    if (c.purpose === "normalization") {
      const found = [...c.user.matchAll(/^FINDING (\S+) field=(\w+) [^\n]*\n  assessed text: ([^\n]*)\n  evidence: source (src_\w+) quote: "([^\n]*)"$/gm)];
      const claims = found.map((m) => mc({ key: m[1], field: m[2], text: m[3], evidence: [{ kind: "source", sourceId: m[4], quote: m[5] }] }));
      return reply({ text: JSON.stringify({ claims }), usd: 0.003, usage: { inputTokens: 4000, outputTokens: 900, searches: 0, fetches: 0 } });
    }
    if (c.purpose === "semantic_check") {
      const results = ids(c.user).map((id) => ({ claimId: id, textSupported: "yes", structureSupported: "yes", applicability: "ok", dates: "not_applicable", note: "" }));
      return reply({ text: JSON.stringify({ results, pairs: [] }), usd: 0.001 });
    }
    return research(c);
  });
}

export function testDeps(site: Site, model: FakeLlm, over: Partial<GenerateDeps> = {}) {
  const store = new MemoryStore();
  const control = new MemoryControl({ maxConcurrent: 2, totalUsd: 5, reserveUsd: 0.5 });
  const curated = loadCurated(fs.mkdtempSync(path.join(os.tmpdir(), "empty-curated-")));
  const deps: GenerateDeps = { provenance: "test", llm: () => model, store, control, curated, http: { rules: site.rules, deps: site.deps }, ...over };
  return { deps, store, control };
}
