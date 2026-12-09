// Prepares a REVIEWED guide candidate from authored claims. Candidates, page text and review sheets stay in git-ignored
// folders; only an approved guide is written to content/curated/.
//   node scripts/curate.ts <slug> fetch                  pages and credential-free probes, then layers 1-4 (free)
//   node --env-file=.env.local scripts/curate.ts <slug> check   ledger + ONE batched support check (paid, capped)
//   node scripts/curate.ts <slug> sheet                  rewrite the review sheet from the saved ledger (free)
//   node scripts/curate.ts <slug> publish --approved <hash> --reviewer "<name>" --reviewed YYYY-MM-DD --recheck YYYY-MM-DD
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { BudgetGuard } from "../src/lib/claude/budgetGuard.ts";
import { PaidClient } from "../src/lib/claude/client.ts";
import { CostLedger } from "../src/lib/claude/ledger.ts";
import { CappedLlm, GovernedLlm } from "../src/lib/claude/port.ts";
import { approvalHash, nextVersion, publishCurated, uncheckedCritical } from "../src/lib/curated/approval.ts";
import { buildLedger } from "../src/lib/evidence/build.ts";
import { loadHumanObservations, matchesIdentity, refFromHuman, humanCandidates } from "../src/lib/evidence/humanObs.ts";
import { CandidateSchema, LedgerSchema, type Candidate, type Ledger } from "../src/lib/evidence/ledger.ts";
import { collectSecrets } from "../src/lib/evidence/sanitize.ts";
import { contextFromPacket, validateCandidates } from "../src/lib/evidence/validate.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { timingLine } from "../src/lib/guide/present.ts";
import { RunGovernor } from "../src/lib/net/governor.ts";
import { buildSnapshot, variantOf } from "../src/lib/persist/snapshot.ts";
import { runProbe } from "../src/lib/probes/run.ts";
import { buildDummyAuthorizeUrl, wellKnownFor } from "../src/lib/probes/urls.ts";
import { STAGE_DEFAULTS, defaultLimits } from "../src/lib/research/limits.ts";
import { FIELD_IDS, FIELD_SPECS, ResearchPacketSchema, type ProbeObservation, type ResearchPacket } from "../src/lib/research/types.ts";
import { classifySource } from "../src/lib/sources/classify.ts";
import { SourceStore, type SourceRecord } from "../src/lib/sources/store.ts";

const SPEND_CAP_USD = 0.11; // cumulative across runs; raised from 0.10 with the user's approval (2026-12-09)
const SPEND_CAP_CALLS = 34; // cumulative across runs; raised from 33 with the user's approval (2026-12-09); raise only with the user's approval

const SpecSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,60}$/),
  evaluationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  identity: z.object({ canonicalName: z.string(), provider: z.string(), homepageUrl: z.string(), entityKey: z.string(), officialHosts: z.array(z.string()) }).strict(),
  sources: z.array(z.object({ key: z.string(), url: z.string() }).strict()),
  probes: z.array(z.object({ id: z.string(), kind: z.enum(["oidc", "rfc8414", "authorize-dummy", "console"]), url: z.string(), source: z.string(), mustContain: z.string() }).strict()),
  claims: z.array(z.record(z.string(), z.unknown())),
  /** Judgement calls and open questions, shown first on the review sheet. */
  notes: z.array(z.string()).optional(),
}).strict();
type Spec = z.infer<typeof SpecSchema>;

const [slug, command] = process.argv.slice(2);
const opt = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
if (!slug || !["fetch", "check", "sheet", "publish"].includes(command ?? "")) { console.error("usage: node scripts/curate.ts <slug> fetch|check|sheet|publish"); process.exit(2); }

const root = path.join(".research-data", "phase3b");
const specFile = path.join(root, "candidates", `${slug}.json`);
const cacheFile = path.join(root, "fetched", `${slug}.json`);
const outDir = path.join(".research-runs", "curated");
const ledgerFile = path.join(outDir, `${slug}.ledger.json`);
const sheetFile = path.join(outDir, `${slug}-review.md`);

if (command === "sheet") {
  // rewrite the review sheet from the saved ledger: no model call
  const saved = LedgerSchema.parse(JSON.parse(fs.readFileSync(ledgerFile, "utf8")));
  const missing = uncheckedCritical(saved);
  if (missing.length) { console.error(`STOP: critical claims were not checked: ${missing.join(", ")}`); process.exit(1); }
  writeSheet(saved);
  process.exit(0);
}

if (command === "publish") {
  const [approved, reviewer, reviewedAt, recheckAt] = ["approved", "reviewer", "reviewed", "recheck"].map(opt);
  if (!approved || !reviewer || !reviewedAt || !recheckAt) { console.error("publish needs --approved --reviewer --reviewed --recheck, all from the person who reviewed"); process.exit(2); }
  const ledger = LedgerSchema.parse(JSON.parse(fs.readFileSync(ledgerFile, "utf8")));
  const file = publishCurated(path.join("content", "curated"), { slug, evaluationDate: ledger.evaluationDate, ledger, approved, review: { reviewer, reviewedAt, recheckAt } });
  console.log(`published ${file}`);
  process.exit(0);
}

const spec: Spec = SpecSchema.parse(JSON.parse(fs.readFileSync(specFile, "utf8")));
if (spec.slug !== slug) throw new Error("slug mismatch");
const secrets = collectSecrets(process.env);

type Cache = { sources: Array<{ key: string; record: SourceRecord }>; observations: ProbeObservation[]; skipped: Array<{ operation: string; reason: string }> };

/** Pages and probes already retrieved are reused (claims stay checked against the same text) unless --refetch. */
async function fetchAll(): Promise<Cache> {
  const kept: Cache | null = !process.argv.includes("--refetch") && fs.existsSync(cacheFile) ? (JSON.parse(fs.readFileSync(cacheFile, "utf8")) as Cache) : null;
  const scope = { officialHosts: spec.identity.officialHosts, officialApexes: [], officialPathPrefixes: [] };
  const store = new SourceStore({ scope });
  const sources: Array<{ key: string; record: SourceRecord }> = [];
  for (const s of spec.sources) {
    const old = kept?.sources.find((x) => x.key === s.key && x.record.url === new URL(s.url).toString());
    // classification follows the identity in force now, not the one used when the page was first read
    const record = old ? { ...old.record, classification: classifySource(new URL(old.record.finalUrl), scope) } : await store.fetch(s.url, { requestedBy: "curation", timeoutMs: 40_000 });
    sources.push({ key: s.key, record });
    console.log(`  ${s.key.padEnd(24)} HTTP ${record.httpStatus}  ${record.classification.class.padEnd(10)} ${record.text.length} chars${record.truncated ? " (cut)" : ""}`);
  }
  const gov = new RunGovernor(defaultLimits());
  const observations: ProbeObservation[] = [];
  const skipped: Array<{ operation: string; reason: string }> = [];
  for (const p of spec.probes) {
    const ran = kept?.observations.find((o) => o.candidateId === p.id);
    if (ran) { observations.push({ ...ran, id: `O-${observations.length + 1}` }); continue; }
    const doc = sources.find((s) => s.key === p.source)?.record;
    if (!doc || !doc.text.includes(p.mustContain)) { skipped.push({ operation: p.id, reason: `documentation does not contain ${p.mustContain}` }); continue; }
    const url = p.kind === "authorize-dummy" ? buildDummyAuthorizeUrl(p.url) : p.kind === "console" ? p.url : wellKnownFor(p.url, p.kind);
    const o = await runProbe({ id: p.id, kind: p.kind, url, purpose: `curated check: ${p.id}`, basis: "documented-in-source", documentedIn: doc.finalUrl, issuerStatus: p.kind === "oidc" || p.kind === "rfc8414" ? "documented" : "not_applicable", ...(p.kind === "oidc" || p.kind === "rfc8414" ? { issuer: p.url } : {}) }, { gov, secrets, officialTexts: sources.map((s) => s.record.text), obsId: `O-${observations.length + 1}` });
    observations.push(o);
    console.log(`  probe ${p.id.padEnd(20)} ${o.status}  ${o.elapsedMs} ms`);
  }
  gov.dispose();
  for (const s of skipped) console.log(`  probe ${s.operation}: skipped (${s.reason})`);
  return { sources, observations, skipped };
}

function packetFrom(cache: Awaited<ReturnType<typeof fetchAll>>): ResearchPacket {
  const now = new Date().toISOString();
  return ResearchPacketSchema.parse({
    schemaVersion: 1, runId: `curated-${slug}`, status: "partial", provisional: true, startedAt: now, startedAtIst: now, finishedAt: now,
    identity: { status: "resolved", input: { raw: spec.identity.canonicalName, kind: "name" }, ...spec.identity, officialApexes: [], officialPathPrefixes: [], oauthEvidence: "found", assumptions: [], candidates: [], discarded: [], evidence: cache.sources.slice(0, 1).map((s) => s.record.id) },
    sources: cache.sources.map((s) => s.record), leads: [], observations: cache.observations,
    structured: { composio: { status: "disabled", reason: "disabled_by_default_reuse_rights_unresolved" }, agentReadable: [] },
    fields: FIELD_IDS.map((field) => ({ field, title: FIELD_SPECS[field].title, completionCondition: FIELD_SPECS[field].condition, status: "unresolved", provisional: true, checked: true, components: FIELD_SPECS[field].components.map((c) => ({ id: c.id, label: c.label, status: "missing", findingIds: [] })), findings: [], gap: { reason: "no_validated_evidence", detail: "" } })),
    gaps: [], failures: [], skipped: cache.skipped, rounds: [], policy: [],
    metrics: { elapsedMs: 0, http: { total: 0, retries: 0, byHost: {}, maxInFlight: 0, dedupHits: 0 }, claude: { calls: 0, searches: 0, nativeFetches: 0, inputTokens: 0, outputTokens: 0, estimatedUsd: 0, refused: 0 }, composioRequests: 0, limits: {} },
    events: [],
  });
}

/** Authored claims name sources by key; ids are assigned from the page actually fetched. */
function authored(cache: Awaited<ReturnType<typeof fetchAll>>): Candidate[] {
  return spec.claims.map((raw) => {
    const evidence = (raw["evidence"] as Array<{ source: string; quote: string }>).map((e) => {
      const s = cache.sources.find((x) => x.key === e.source);
      if (!s) throw new Error(`claim ${String(raw["key"])}: unknown source ${e.source}`);
      return { kind: "source" as const, sourceId: s.record.id, quote: e.quote };
    });
    return CandidateSchema.parse({ ...raw, evidence, origin: "authored" });
  });
}

const human = loadHumanObservations(path.join("experiments", "phase1", "human-observations"), secrets);

if (command === "fetch") {
  const cache = await fetchAll();
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(cache));
  const packet = packetFrom(cache);
  const mine = human.filter((h) => matchesIdentity(h, spec.identity));
  const claims = authored(cache);
  const v = validateCandidates([...claims, ...mine.flatMap((h) => humanCandidates(h).map(({ gate: _gate, component: _c, componentStatus: _s, ...c }) => ({ ...c, topic: "human_step" as const })))], contextFromPacket(packet, mine.map(refFromHuman), spec.evaluationDate));
  console.log(`layers 1-4: ${v.claims.length} accepted, ${v.rejected.length} rejected (${claims.length} authored, ${mine.length} human record)`);
  for (const r of v.rejected) console.log(`  rejected ${r.key} (layer ${r.layer}): ${r.reasons.join(", ")}`);
  process.exit(v.rejected.length ? 1 : 0);
}

// ---- check: one paid, batched support check ----
const key = process.env["ANTHROPIC_API_KEY"];
if (!key) { console.error("ANTHROPIC_API_KEY is not set in the environment"); process.exit(2); }
const cache = JSON.parse(fs.readFileSync(cacheFile, "utf8")) as Awaited<ReturnType<typeof fetchAll>>;
const costFile = path.join(".research-data", "phase3b-ledger.jsonl");
const costLedger = new CostLedger(costFile);
const callsMade = fs.existsSync(costFile) ? fs.readFileSync(costFile, "utf8").split("\n").filter((l) => l.includes('"t":"reserve"')).length : 0;
if (callsMade >= SPEND_CAP_CALLS) { console.error(`the call cap (${SPEND_CAP_CALLS}) is reached`); process.exit(2); }
const base = defaultLimits();
const limits = { ...base, claude: { ...base.claude, maxTokens: 8000, maxPromptTokens: STAGE_DEFAULTS.maxPromptTokens, callTimeoutMs: 150_000 } };
const gov = new RunGovernor(limits);
const guard = new BudgetGuard(SPEND_CAP_USD, { maxRequests: 1, maxSearchUses: 0, maxFetchUses: 0, maxSonnet: 0, maxPerRequestSearch: 0, maxPerRequestFetch: 0, maxTokensPerRequest: 8000, maxPromptTokens: limits.claude.maxPromptTokens }, { ledger: costLedger, runId: `curate-${slug}-${Date.now().toString(36)}`, taskCapUsd: SPEND_CAP_USD });
const capped = new CappedLlm(new GovernedLlm(new PaidClient(key, guard), gov), 1);
// the check's short notes explain a rejection; the raw reply is kept (git-ignored) for diagnosis and decides nothing
let reply = "";
const llm = { call: async (c: Parameters<typeof capped.call>[0]) => { const r = await capped.call(c); reply = r.text; return r; } };
// a person's setup record is shown as what they saw; it is never used to decide a requirement in a reviewed guide
const observedOnly = human.map((h) => ({ ...h, findings: h.findings.map(({ gate: _gate, when: _when, component: _c, componentStatus: _s, ...f }) => ({ ...f, topic: "human_step" as const })) }));
// claims unchanged since the last check keep their judgement; --recheck asks about everything again
const previous = !process.argv.includes("--recheck") && fs.existsSync(ledgerFile) ? LedgerSchema.parse(JSON.parse(fs.readFileSync(ledgerFile, "utf8"))) : undefined;
const ledger = await buildLedger(packetFrom(cache), { ...(previous ? { previous } : {}), llm, evaluationDate: spec.evaluationDate, human: observedOnly, authored: authored(cache), stage: { ...STAGE_DEFAULTS, semanticTimeoutMs: 150_000 } });
gov.dispose();
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 1));
fs.writeFileSync(path.join(outDir, `${slug}.reply.txt`), reply);
const totals = costLedger.totals();
const s = ledger.pipeline.semantic;
console.log(`support check: ${s.status}${s.reason ? ` (${s.reason})` : ""}, ${s.checked} claims, ${s.inputTokens}/${s.outputTokens} tokens, $${s.usd.toFixed(4)}; phase total $${totals.totalUsd.toFixed(4)} of $${SPEND_CAP_USD}, call ${callsMade + 1} of ${SPEND_CAP_CALLS}`);
const unchecked = uncheckedCritical(ledger);
for (const r of ledger.rejected) console.log(`  rejected ${r.key} (layer ${r.layer}): ${r.reasons.join(", ")}`);
if (unchecked.length) { console.error(`STOP: critical claims were not checked: ${unchecked.join(", ")}`); process.exit(1); }
writeSheet(ledger);

// ---- the review sheet: what a person needs to approve, consequential and uncertain first ----
function writeSheet(l: Ledger) {
  const version = nextVersion(path.join("content", "curated"), slug!);
  const hash = approvalHash({ slug: slug!, version, evaluationDate: l.evaluationDate, ledger: l });
  const url = (id: string) => l.sourceRefs.find((r) => r.id === id)?.url ?? id;
  const line = (c: Ledger["claims"][number]) => {
    const g = c.gate;
    const facts = [c.label, g ? `${g.kind} · ${g.route}` : c.topic, g?.trigger ? `OPEN CONDITION: ${g.trigger}` : "", g?.optional ? "optional" : "", c.conditions?.when ? `applies: ${Object.entries(c.conditions.when).map(([k, v]) => `${k}=${(v as string[]).join("/")}`).join(", ")}` : "", c.policy.status !== "current" ? `${c.policy.status} ${c.policy.effectiveAt ?? ""}` : ""].filter(Boolean).join(" · ");
    const evidence = c.evidence.map((e) => (e.kind === "source" ? `  > ${e.quote}\n  ${url(e.sourceId)}` : `  logged observation ${e.observationId}`)).join("\n");
    return `- **${c.key}** ${c.text}\n  _${facts}_\n${evidence}`;
  };
  const known = l.claims.filter((c) => c.label !== "Unknown" && c.topic !== "probe_result");
  const decisive = known.filter((c) => c.gate && c.gate.kind !== "scope_mapping" && c.provenance.origin !== "human_record");
  const built = buildSnapshot(l, { reviewStatus: "reviewed", evaluationDate: l.evaluationDate, now: new Date(0), pipeline: {}, curated: { slug: slug!, version } });
  const rows = built.kind === "snapshot" ? Object.keys(built.snapshot.variants).map((k) => [k, variantOf(built.snapshot, k)!] as const).map(([k, g]) => `| ${k.replace(/&/g, " ") || "(nothing selected)"} | ${g.routes[0]!.verdictName} | ${g.routes[1]!.verdictName} | ${timingLine(g.timelines.production_ready)} |`) : [];
  const base = buildGuide(l, {}, l.evaluationDate, { mode: "curated", reviewed: true });
  const questions = base.kind === "guide" ? base.guide.questions.map((q) => `${q.id}: ${q.options.map((o) => `${o.id} (${o.label})`).join(", ")}`) : [];
  const md = [
    `# Review: ${l.identity.canonicalName} (version ${version}, evaluated ${l.evaluationDate})`,
    `Approval hash: \`${hash}\``,
    "Approve this guide by replying with: your approval, the reviewer name, the review date and the recheck date. Any change to a claim produces a new hash and needs review again. Nothing here has been reviewed by a person yet.",
    base.kind === "guide" ? `Headline with nothing selected: ${base.guide.verdict.sentence}` : "",
    "## 0. Please check these first", (SpecSchema.parse(JSON.parse(fs.readFileSync(specFile, "utf8"))).notes ?? []).map((n, i) => `${i + 1}. ${n}`).join("\n") || "- none noted",
    "## 1. Not accepted or uncertain",
    l.rejected.length ? l.rejected.map((r) => `- **${r.key}** rejected at layer ${r.layer} (${r.reasons.join(", ")})${r.text ? `: ${r.text}` : ""}`).join("\n") : "- No claim was rejected.",
    l.conflicts.length ? l.conflicts.map((c) => `- Conflict (${c.status}): ${c.claimIds.map((id) => l.claims.find((x) => x.id === id)?.key).join(" vs ")}`).join("\n") : "",
    "## 2. Claims that decide verdicts", decisive.map(line).join("\n"),
    "## 3. Permissions", known.filter((c) => c.gate?.kind === "scope_mapping").map(line).join("\n"),
    "## 4. Other claims", known.filter((c) => !c.gate && c.provenance.origin !== "human_record").map(line).join("\n"),
    "## 5. Questions offered", questions.map((q) => `- ${q}`).join("\n") || "- none",
    "## 6. Outcome by answers", "| Answers | Testing | Second stage | Timing of second stage |\n|---|---|---|---|", rows.join("\n"),
    "## 7. What was actually tried",
    l.observationRefs.filter((o) => o.recordedBy === "code").map((o) => `- Agent GET ${o.target}: ${o.status} at ${o.atIst}. ${o.outcome}`).join("\n"),
    l.observationRefs.filter((o) => o.recordedBy === "human").map((o) => `- Human record ${o.id} (${o.atIst}): ${o.statements?.map((s) => s.text).join(" ")}`).join("\n") || "- No human setup record yet.",
    "## 8. Not established", l.fields.flatMap((f) => f.components.filter((c) => c.status === "missing").map((c) => `- ${f.title}: ${c.label}`)).join("\n"),
    "- Managed OAuth: not assessed (managed OAuth assessment is not enabled in the current release).",
  ].filter(Boolean).join("\n\n");
  fs.writeFileSync(sheetFile, `${md}\n`);
  console.log(`review sheet: ${sheetFile}\napproval hash: ${hash}`);
}
