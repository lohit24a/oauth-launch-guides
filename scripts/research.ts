// CLI for the Phase 2A research engine:  npm run research -- "<application name or website>"
// Loads credentials programmatically from the environment (never printed). Writes the packet to .research-runs/ (git-ignored).
import fs from "node:fs";
import path from "node:path";
import { runResearch } from "../src/lib/research/run.ts";
import { defaultLimits } from "../src/lib/research/limits.ts";
import { BudgetGuard } from "../src/lib/claude/budgetGuard.ts";
import { CostLedger } from "../src/lib/claude/ledger.ts";
import { PaidClient } from "../src/lib/claude/client.ts";
import { GovernedLlm } from "../src/lib/claude/port.ts";
import { collectSecrets } from "../src/lib/evidence/sanitize.ts";

const input = process.argv.slice(2).join(" ").trim();
if (!input) { console.error('usage: npm run research -- "<application name or website>"'); process.exit(2); }
const key = process.env["ANTHROPIC_API_KEY"];
if (!key) { console.error("ANTHROPIC_API_KEY is not set in the environment (.env.local)"); process.exit(2); }

const limits = defaultLimits();
const runId = `run-${Date.now().toString(36)}`;
const ledger = new CostLedger(path.join(".research-data", "cost-ledger.jsonl"));
const before = ledger.totals();
console.log(`cost ledger before run: committed $${before.totalUsd.toFixed(4)} of $${limits.cost.taskUsd.toFixed(2)} task cap (estimated guard, not a billing cap)`);

const packet = await runResearch(input, {
  runId,
  secrets: collectSecrets(process.env),
  llm: (gov) => {
    const guard = new BudgetGuard(limits.cost.perRunUsd, { maxRequests: limits.claude.maxCalls, maxSearchUses: limits.claude.maxSearches, maxFetchUses: limits.claude.maxNativeFetches, maxSonnet: 0, maxPerRequestSearch: limits.claude.maxSearchesPerCall, maxPerRequestFetch: 1, maxTokensPerRequest: limits.claude.maxTokens, maxPromptTokens: limits.claude.maxPromptTokens }, { ledger, runId, taskCapUsd: limits.cost.taskUsd });
    return new GovernedLlm(new PaidClient(key, guard), gov);
  },
  onEvent: (e) => console.log(`[${(e.atMs / 1000).toFixed(1).padStart(5)}s] ${e.kind.padEnd(20)} ${e.message}`),
});

fs.mkdirSync(".research-runs", { recursive: true });
const file = path.join(".research-runs", `${runId}.json`);
fs.writeFileSync(file, JSON.stringify(packet, null, 2));
const after = ledger.totals();
console.log("\n=== SUMMARY ===");
console.log(`status: ${packet.status}   identity: ${packet.identity.status}${packet.identity.canonicalName ? ` (${packet.identity.canonicalName}, ${packet.identity.officialHosts.join(", ")})` : ""}`);
for (const f of packet.fields) console.log(`  ${f.title.padEnd(20)} ${f.status.padEnd(10)} ${String(f.components.filter((c) => c.status !== "missing").length).padStart(1)}/${f.components.length} components  findings ${f.findings.length}${f.gap ? `  gap: ${f.gap.reason}` : ""}`);
console.log(`observations: ${packet.observations.length}  sources: ${packet.sources.length}  leads: ${packet.leads.length}  rounds: ${packet.rounds.map((r) => `${r.round}${r.status === "skipped" ? "(skipped)" : ""}`).join(",")}`);
console.log(`elapsed ${(packet.metrics.elapsedMs / 1000).toFixed(1)}s  http ${packet.metrics.http.total} (dedup hits ${packet.metrics.http.dedupHits}, retries ${packet.metrics.http.retries}, max in flight ${packet.metrics.http.maxInFlight})`);
console.log(`claude calls ${packet.metrics.claude.calls} searches ${packet.metrics.claude.searches} tokens in/out ${packet.metrics.claude.inputTokens}/${packet.metrics.claude.outputTokens} estimated $${packet.metrics.claude.estimatedUsd.toFixed(4)}  ledger delta $${(after.totalUsd - before.totalUsd).toFixed(4)} (unknown billing $${after.unknownUsd.toFixed(4)})`);
console.log(`packet written to ${file}`);
