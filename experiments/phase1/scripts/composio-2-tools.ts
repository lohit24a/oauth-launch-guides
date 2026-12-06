// E1-3: actions and triggers listing for gmail/slack/github (small pages; shapes + counts).
import fs from "node:fs";
import path from "node:path";
import { composio, shape } from "./composio-client.ts";
import { EVIDENCE_DIR } from "./lib.ts";

const t = await composio("E-1-3-gmail-tools", "composio-tools-list", "GET", "/api/v3.1/tools?toolkit_slug=gmail&limit=100");
console.log("tools status", t.status, t.elapsedMs + "ms", "bytes", t.rawText.length);
console.log(JSON.stringify(shape(t.json, 3)).slice(0, 1800));
const items = ((t.json as { items?: Array<{ slug?: string }> } | null)?.items ?? []).map((x) => x.slug);
console.log("gmail tool slugs:", items.length, items.join(" "));
fs.writeFileSync(path.join(EVIDENCE_DIR, "composio", "gmail-tool-slugs.json"), JSON.stringify(items));

for (const slug of ["gmail", "slack", "github"]) {
  const tr = await composio(`E-1-3-${slug}-triggers`, "composio-trigger-types", "GET", `/api/v3.1/triggers_types?toolkit_slugs=${slug}&limit=50`);
  const ti = (tr.json as { items?: Array<{ slug?: string }>; total_items?: number } | null);
  console.log(slug, "triggers status", tr.status, "items", ti?.items?.length, "total", ti?.total_items, (ti?.items ?? []).slice(0, 12).map((x) => x.slug).join(" "));
}
