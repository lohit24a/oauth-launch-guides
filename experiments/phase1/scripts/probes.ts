// Part 3: run the deterministic probe registry (discovery lane, no credentials) and write one evidence record per probe.
import fs from "node:fs";
import path from "node:path";
import { runProbe, allTargets, type ProbeRecord } from "../src/probes/run.ts";
import { SourceStore } from "../src/packet/source.ts";
import { EVIDENCE_DIR, PACKET_DIR, keep, secrets } from "./lib.ts";

// make sure the documentation pages that justify each target are retained (extra doc not yet retained: GitHub create-app)
const store = new SourceStore();
for (const u of new Set(allTargets().map((t) => t.docUrl))) { try { const s = await store.fetch(u, { requestedBy: "probe-docs" }); keep(s); } catch (e) { console.log("doc fetch failed", u, (e as { reason?: string }).reason); } }

const records: ProbeRecord[] = [];
const runnable = allTargets();
// <= 4 concurrent, per-host spacing is naturally satisfied (<= 2 requests/host)
let i = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (i < runnable.length) { const t = runnable[i++]!; records.push(await runProbe(t, { packetDir: PACKET_DIR, secrets })); } }));
records.sort((a, b) => a.id.localeCompare(b.id));
fs.mkdirSync(path.join(EVIDENCE_DIR, "probes"), { recursive: true });
for (const r of records) {
  fs.writeFileSync(path.join(EVIDENCE_DIR, "probes", `${r.id}.json`), JSON.stringify(r, null, 2) + "\n");
  console.log(`${r.id.padEnd(34)} ${String(r.status).padEnd(18)} ${String(r.elapsedMs).padStart(5)}ms  ${r.outcome.slice(0, 190)}`);
}
fs.writeFileSync(path.join(EVIDENCE_DIR, "probes", "_summary.json"), JSON.stringify(records.map((r) => ({ id: r.id, provider: r.provider, kind: r.kind, status: r.status, elapsedMs: r.elapsedMs, skipped: !!r.skipped, outcome: r.outcome, stoppingPoint: r.stoppingPoint, nextHumanAction: r.nextHumanAction, finalUrl: r.finalUrl })), null, 1));
console.log(`probes: ${records.length}, skipped: ${records.filter((r) => r.skipped).length}, network calls via store ${store.stats.networkCalls}`);
