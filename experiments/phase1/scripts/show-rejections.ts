import fs from "node:fs";
import path from "node:path";
import { EVIDENCE_DIR } from "./lib.ts";
for (const m of process.argv.slice(2)) {
  const j = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "claude", `E-2-8-${m}.json`), "utf8")) as { rawClaims: any[]; rejections: Array<{ claimId: string; code: string; detail: string }> };
  for (const r of j.rejections) {
    const c = j.rawClaims.find((x) => x.claimId === r.claimId);
    console.log(`[${m}] ${r.claimId} ${r.code} ${r.detail} | label=${c.label} | text=${c.text}`);
    for (const e of c.evidence) console.log("     ev: " + (e.kind === "source" ? `${e.sourceId} "${String(e.quote).slice(0, 170)}"` : e.observationId));
  }
}
