// CLI for Parts 2B/2C:  npm run guide -- --packet <saved packet.json> [--scenario capability=x,audience=public,data=server] [--date YYYY-MM-DD] [--mode live|curated]
// Replays a SAVED research packet (no research is re-run) into the evidence ledger and the guide. Makes at most 3 paid model calls
// (normalization, one batched support check, one counted retry) under a per-build cap and a task ceiling captured ONCE.
// Credentials are loaded programmatically from the environment and never printed. Output goes to git-ignored .research-runs/.
import fs from "node:fs";
import path from "node:path";
import { BudgetGuard } from "../src/lib/claude/budgetGuard.ts";
import { PaidClient } from "../src/lib/claude/client.ts";
import { CostLedger } from "../src/lib/claude/ledger.ts";
import { CappedLlm, GovernedLlm } from "../src/lib/claude/port.ts";
import { loadOrCreateBaseline } from "../src/lib/claude/taskBaseline.ts";
import { RunGovernor } from "../src/lib/net/governor.ts";
import { buildLedger } from "../src/lib/evidence/build.ts";
import { LedgerSchema } from "../src/lib/evidence/ledger.ts";
import { loadHumanObservations } from "../src/lib/evidence/humanObs.ts";
import { collectSecrets } from "../src/lib/evidence/sanitize.ts";
import { summarizeLedger } from "../src/lib/evidence/summary.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { parseScenario, serializeScenario } from "../src/lib/guide/scenario.ts";
import { EventSink } from "../src/lib/research/events.ts";
import { STAGE_DEFAULTS, continuationLimits, defaultLimits } from "../src/lib/research/limits.ts";
import { ResearchPacketSchema } from "../src/lib/research/types.ts";

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const packetFile = opt("packet");
const ledgerFile = opt("ledger");
if (!packetFile && !ledgerFile) { console.error("usage: npm run guide -- --packet <saved packet.json> | --ledger <saved ledger.json>  [--scenario k=v,...] [--date YYYY-MM-DD] [--mode live|curated]"); process.exit(2); }

const evaluationDate = opt("date") ?? new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10); // today in IST
if (!/^\d{4}-\d{2}-\d{2}$/.test(evaluationDate)) { console.error("--date must be YYYY-MM-DD"); process.exit(2); }
const scenario = parseScenario(Object.fromEntries((opt("scenario") ?? "").split(",").filter(Boolean).map((kv) => kv.split("=") as [string, string])));
const mode = opt("mode") === "curated" ? "curated" : "live";

function printGuide(result: ReturnType<typeof buildGuide>) {
  console.log("\n=== GUIDE ===");
  if (result.kind === "no_guide") { console.log(result.noGuide.message); return; }
  const g = result.guide;
  console.log(`scenario: ${serializeScenario(g.scenario) || "(none selected)"}   date ${g.evaluationDate}   review status ${g.reviewStatus}`);
  console.log(g.verdict.sentence);
  console.log(`biggest blocker: ${g.verdict.biggestBlocker?.text ?? "none established"}`);
  console.log(`next action: ${g.verdict.nextAction.text}`);
  for (const r of g.routes) console.log(`  ${r.route.padEnd(15)} ${r.verdictName.padEnd(18)} ${r.reasons.slice(0, 3).join("; ")}`);
  for (const t of [g.timelines.test_ready, g.timelines.production_ready]) console.log(`  ${t.stage.padEnd(17)} hands-on ${JSON.stringify(t.handsOn)}  provider wait ${JSON.stringify(t.providerWait)}`);
  console.log(`  managed properties: ${g.managed.properties.map((p) => `${p.n}=${p.state}`).join(" ")}`);
  console.log(`  questions: ${g.questions.map((q) => q.id).join(", ") || "none"}   steps: ${g.steps.length}   upcoming policy: ${g.upcomingPolicy?.length ?? 0}`);
}

if (ledgerFile) {
  // offline re-evaluation of a saved ledger: pure code, no model call, no credentials needed
  const saved = LedgerSchema.parse(JSON.parse(fs.readFileSync(ledgerFile, "utf8")));
  console.log(`re-evaluating saved ledger ${saved.ledgerId} (no model call)`);
  printGuide(buildGuide(saved, scenario, evaluationDate, { mode }));
  process.exit(0);
}
const key = process.env["ANTHROPIC_API_KEY"];
if (!key) { console.error("ANTHROPIC_API_KEY is not set in the environment (.env.local)"); process.exit(2); }
const parsed = ResearchPacketSchema.safeParse(JSON.parse(fs.readFileSync(packetFile!, "utf8")));
if (!parsed.success) { console.error(`the saved packet is not usable: ${parsed.error.issues[0]?.path.join(".")}: ${parsed.error.issues[0]?.message}`); process.exit(2); }
const packet = parsed.data;

const secrets = collectSecrets(process.env);
const base = defaultLimits();
const limits = continuationLimits(base, { elapsedMs: packet.metrics.elapsedMs, claudeCalls: packet.metrics.claude.calls });
const costLedger = new CostLedger(path.join(".research-data", "cost-ledger.jsonl"));
const before = costLedger.totals();
const baseline = loadOrCreateBaseline(path.join(".research-data", "phase2bc-task.json"), before.totalUsd, 0.4); // captured once, never moves
const buildId = `guide-${Date.now().toString(36)}`;
console.log(`task baseline $${baseline.baselineUsd.toFixed(4)} (captured ${baseline.createdAtIst}); ceiling $${baseline.ceilingUsd.toFixed(4)}; ledger now $${before.totalUsd.toFixed(4)}; per-build cap $${STAGE_DEFAULTS.buildUsd.toFixed(2)} (estimated guard, not a billing cap)`);
console.log(`shared limits: ${(limits.deadlineTargetMs / 1000).toFixed(1)}s to the useful-result target, ${(limits.deadlineHardMs / 1000).toFixed(1)}s to the cutoff, ${limits.claude.maxCalls} model calls allowed (packet used ${packet.metrics.claude.calls})`);

const gov = new RunGovernor(limits);
const guard = new BudgetGuard(STAGE_DEFAULTS.buildUsd, { maxRequests: limits.claude.maxCalls, maxSearchUses: 0, maxFetchUses: 0, maxSonnet: 0, maxPerRequestSearch: 0, maxPerRequestFetch: 0, maxTokensPerRequest: limits.claude.maxTokens, maxPromptTokens: limits.claude.maxPromptTokens }, { ledger: costLedger, runId: buildId, taskCapUsd: baseline.ceilingUsd });
const llm = new CappedLlm(new GovernedLlm(new PaidClient(key, guard), gov), limits.claude.maxCalls);
const events = new EventSink({ secrets, onEvent: (e) => console.log(`[${(e.atMs / 1000).toFixed(1).padStart(5)}s] ${e.kind.padEnd(24)} ${e.message}`) });
const human = loadHumanObservations(path.join("experiments", "phase1", "human-observations"), secrets);

const t0 = performance.now();
const ledger = await buildLedger(packet, { llm, evaluationDate, human, events, clock: { elapsedMs: () => gov.elapsedMs(), remainingToTargetMs: () => gov.remainingToTargetMs(), remainingToHardMs: () => gov.remainingToHardMs() } });
const wallMs = Math.round(performance.now() - t0);
const result = buildGuide(ledger, scenario, evaluationDate, { mode });
gov.dispose();

fs.mkdirSync(".research-runs", { recursive: true });
const base0 = path.join(".research-runs", `${packet.runId}-${buildId}`);
fs.writeFileSync(`${base0}.ledger.json`, JSON.stringify(ledger, null, 2));
fs.writeFileSync(`${base0}.guide.json`, JSON.stringify(result, null, 2));
const after = costLedger.totals();

console.log("\n=== LEDGER ===");
console.log(JSON.stringify(summarizeLedger(ledger), null, 2));
console.log(`normalization: ${ledger.pipeline.normalization.status}${ledger.pipeline.normalization.reason ? ` (${ledger.pipeline.normalization.reason})` : ""} ${ledger.pipeline.normalization.elapsedMs} ms, tokens ${ledger.pipeline.normalization.inputTokens}/${ledger.pipeline.normalization.outputTokens}, est. $${ledger.pipeline.normalization.usd.toFixed(4)}`);
console.log(`ai support check: ${ledger.pipeline.semantic.status}${ledger.pipeline.semantic.reason ? ` (${ledger.pipeline.semantic.reason})` : ""} ${ledger.pipeline.semantic.elapsedMs} ms, ${ledger.pipeline.semantic.checked} claims, tokens ${ledger.pipeline.semantic.inputTokens}/${ledger.pipeline.semantic.outputTokens}, est. $${ledger.pipeline.semantic.usd.toFixed(4)}`);
console.log(`stage wall clock ${wallMs} ms; model calls ${llm.calls} (refused ${llm.refused}); ledger delta $${(after.totalUsd - before.totalUsd).toFixed(4)} (unknown billing $${after.unknownUsd.toFixed(4)}); cumulative $${after.totalUsd.toFixed(4)} of ceiling $${baseline.ceilingUsd.toFixed(4)}`);
printGuide(result);
console.log(`written: ${base0}.ledger.json, ${base0}.guide.json (git-ignored)`);
