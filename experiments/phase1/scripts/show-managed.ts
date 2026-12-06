// Print compact managed-auth facts from saved Composio toolkit responses (no secrets involved).
import fs from "node:fs";
import path from "node:path";
import { EVIDENCE_DIR } from "./lib.ts";

for (const slug of ["gmail", "slack", "github"]) {
  const f = path.join(EVIDENCE_DIR, "composio", `E-1-2-${slug}.json`);
  const j = JSON.parse(fs.readFileSync(f, "utf8")) as { response: Record<string, any> };
  const r = j.response;
  console.log(`== ${slug}: type=${r.type} toolkit_type=${r.toolkit_type} tools=${r.meta?.tools_count} triggers=${r.meta?.triggers_count} version=${r.meta?.version} auth_schemes=${JSON.stringify(r.composio_managed_auth_schemes)}`);
  for (const m of r.composio_managed_auth ?? []) {
    const sc = m.scopes?.available;
    const us = m.user_scopes?.available;
    console.log(`  managed_app ${m.managed_app_id} default=${m.is_default} mode=${m.mode} scopes.available=${Array.isArray(sc) ? sc.length : typeof sc}${Array.isArray(sc) ? " e.g. " + sc.slice(0, 4).join(" | ") : ""}${us ? ` user_scopes=${Array.isArray(us) ? us.length : typeof us}` : ""}`);
    console.log(`  managed scopes keys: ${JSON.stringify(Object.keys(m.scopes ?? {}))} extra keys: ${JSON.stringify(Object.keys(m))}`);
  }
  for (const a of r.auth_config_details ?? []) {
    const all = a.all_scopes;
    console.log(`  auth_config ${a.name} mode=${a.mode} required_scopes=${(a.required_scopes ?? []).length} all_scopes=${Array.isArray(all) ? all.length : typeof all === "object" ? "object:" + Object.keys(all).join(",") : typeof all}`);
  }
}
