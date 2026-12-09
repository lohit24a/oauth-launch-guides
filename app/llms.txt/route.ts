// llms.txt: a short public description of the product and its reviewed guides for language-model readers. Built from the reviewed
// library at build time; no shares, traces or internal notes (src/lib/app/site.ts, tested).
import { productionCurated } from "../../src/lib/curated/registry.ts";
import { llmsTxt, reviewedEntries } from "../../src/lib/app/site.ts";

export const dynamic = "force-static";

export function GET() {
  return new Response(llmsTxt(process.env, reviewedEntries(productionCurated().list())), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
