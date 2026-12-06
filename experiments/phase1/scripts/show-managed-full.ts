import fs from "node:fs";
import path from "node:path";
import { EVIDENCE_DIR } from "./lib.ts";
for (const slug of ["gmail", "github", "slack"]) {
  const j = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "composio", `E-1-2-${slug}.json`), "utf8")) as { response: Record<string, any> };
  const r = j.response;
  for (const m of r.composio_managed_auth ?? []) console.log(`${slug} managed ${m.managed_app_id} default=${m.is_default}: ${(m.scopes?.available ?? []).join(" ")}`);
  const all = (r.auth_config_details ?? [])[0]?.all_scopes;
  if (Array.isArray(all) && slug !== "slack") console.log(`${slug} auth_config all_scopes: ${all.join(" ")}`);
}
