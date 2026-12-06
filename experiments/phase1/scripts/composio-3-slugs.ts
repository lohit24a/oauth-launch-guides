// E1-3 (cont.): find representative tool slugs for the Slack and GitHub scope bundles, and record per-tool scope metadata shape.
import fs from "node:fs";
import path from "node:path";
import { composio } from "./composio-client.ts";
import { EVIDENCE_DIR } from "./lib.ts";

interface Tool { slug: string; scopes?: string[]; scope_requirements?: unknown }
const wanted: Array<[string, string]> = [["slack", "message"], ["slack", "history"], ["github", "issue"], ["github", "repository"]];
const found: Record<string, Tool[]> = {};
for (const [tk, q] of wanted) {
  const r = await composio(`E-1-3-${tk}-tools-${q}`, "composio-tools-list", "GET", `/api/v3.1/tools?toolkit_slug=${tk}&search=${q}&limit=30`);
  const items = ((r.json as { items?: Tool[]; total_items?: number } | null)?.items ?? []);
  console.log(tk, q, r.status, "items", items.length, "total", (r.json as { total_items?: number } | null)?.total_items);
  found[`${tk}:${q}`] = items;
  for (const t of items.slice(0, 12)) console.log("  ", t.slug, JSON.stringify(t.scopes ?? null));
}
fs.writeFileSync(path.join(EVIDENCE_DIR, "composio", "tool-scope-samples.json"), JSON.stringify(Object.fromEntries(Object.entries(found).map(([k, v]) => [k, v.map((t) => ({ slug: t.slug, scopes: t.scopes ?? null, scope_requirements: t.scope_requirements ?? null }))])), null, 1));
