// One server-side entry point: input -> catalog/curated check -> rate/spend reservation -> research -> evidence ledger
// (five validation layers) -> deterministic guide -> publish guard -> frozen snapshot -> completion.
// One deadline and one spend guard cover the whole request; research can never consume the validation allowance.
import { BudgetGuard } from "../claude/budgetGuard.ts";
import { CappedLlm, type LlmPort } from "../claude/port.ts";
import type { CostLedger } from "../claude/ledger.ts";
import { resolveCatalog } from "../curated/catalog.ts";
import type { CuratedRegistry } from "../curated/registry.ts";
import { buildLedger } from "../evidence/build.ts";
import type { HumanObservation } from "../evidence/humanObs.ts";
import { redact } from "../evidence/sanitize.ts";
import { RunGovernor } from "../net/governor.ts";
import { DISCOVERY_RULES, type LaneRules } from "../net/policy.ts";
import type { TransportDeps } from "../net/transport.ts";
import { assertPublishable, buildSnapshot, contentSha, newShareId, variantOf, type Snapshot } from "../persist/snapshot.ts";
import type { GenerationControl } from "../persist/control.ts";
import type { SnapshotStore } from "../persist/store.ts";
import { EventSink } from "../research/events.ts";
import { normalizeInput } from "../research/input.ts";
import { RUN_PLAN, STAGE_DEFAULTS, continuationLimits, defaultLimits, type RunLimits } from "../research/limits.ts";
import { runResearch } from "../research/run.ts";
import type { Diagnostics, ResearchPacket } from "../research/types.ts";
import type { ReaderOptions } from "../sources/reader.ts";
import { sameName } from "../research/identity.ts";
import { buildGuide } from "../guide/build.ts";
import { serializeScenario } from "../guide/scenario.ts";
import { scenarioUrlFor } from "../guide/scenarioUrl.ts";
import { WHO_SCENARIO, type Who } from "../guide/who.ts";
import type { NoGuideCategory, Stage, StreamLine, TerminalLine } from "./protocol.ts";
import type { TraceFactory } from "./trace.ts";

type Section<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] };

export interface GenerateDeps {
  /** "production" only when composed with the real model, the real network and no injected dependency. */
  provenance: "production" | "test";
  llm: (gov: RunGovernor, guard: BudgetGuard) => LlmPort;
  store: SnapshotStore;
  control: GenerationControl;
  curated: CuratedRegistry;
  human?: HumanObservation[];
  secrets?: string[];
  /** Optional cumulative cap across runs (write-ahead ledger). It can only restrict spending. */
  spend?: { ledger: CostLedger; taskCapUsd: number };
  http?: { rules?: LaneRules; deps?: TransportDeps };
  /** Rendering reader for official pages that arrive as empty shells (production composes it; tests inject one). */
  reader?: ReaderOptions;
  researchLimits?: Section<RunLimits>;
  now?: () => Date;
  requestCutoffMs?: number;
  persistMs?: number;
  /** Local diagnosis only (see trace.ts). */
  trace?: TraceFactory;
  /**
   * Server-only diagnostics for a run that ends at identity without a guide (never streamed, never stored): the run id,
   * the identity decision and each candidate's public host, verification, exact-name match and model label.
   */
  onDiagnostics?: (record: Record<string, unknown>) => void;
}

const NO_GUIDE: Record<NoGuideCategory, string> = {
  rejected_input: "That input cannot be researched. Enter an application name or its public website.",
  lookup_failed: "The lookup could not be completed (a search or service error). This says nothing about whether the application exists. Try again.",
  site_unreachable: "A website was found but could not be retrieved. Unreachable documentation is not evidence that the application does not exist. Check the address or try again.",
  not_verified: "No real application could be verified for that input, so no guide was generated. Check the spelling or enter the official website.",
};

const REFUSED: Record<string, string> = {
  generation_disabled: "Live research is switched off on this deployment.",
  limits_unavailable: "The usage limits could not be checked, so no research was started.",
  disabled: "Live research is switched off.",
  visitor_hour_limit: "You have reached the hourly research limit. Try again later.",
  visitor_day_limit: "You have reached the daily research limit. Try again tomorrow.",
  concurrency_limit: "Too many research runs are in progress. Try again in a few minutes.",
  daily_budget: "The research budget for today is used up.",
  total_budget: "The research budget is used up.",
};

function categorize(packet: ResearchPacket): NoGuideCategory {
  const id = packet.identity;
  if (id.status === "rejected") return "rejected_input";
  const reason = id.reason ?? "";
  if (reason.startsWith("llm_failed") || reason === "candidates_unparseable" || reason === "identity_error" || packet.status === "deadline") return "lookup_failed";
  if (id.candidates.length > 0 && id.candidates.every((c) => /^(fetch_failed|not_retrievable)/.test(c.reason))) return "site_unreachable";
  return "not_verified";
}

const safeToken = (s: string | undefined, max = 80) => (s ?? "").replace(/[^\w:.-]/g, "_").slice(0, max);
const safeHost = (u: string) => { try { return safeToken(new URL(u).host); } catch { return "invalid-url"; } };
/**
 * Why identity ended without a guide, for the server log only: no input text, no prompt or reply text, no query
 * values (hosts only). The entered name is used to compute the exact-name match and is never recorded.
 */
export function identityDiagnostics(runId: string, packet: ResearchPacket, entered: string): Record<string, unknown> {
  const id = packet.identity;
  const byName = id.input.kind === "name";
  return {
    runId: safeToken(runId),
    identity: {
      status: id.status, reason: safeToken(id.reason), kind: id.input.kind,
      candidates: id.candidates.slice(0, 8).map((c) => ({
        name: c.name.replace(/[\u0000-\u001f]/g, " ").slice(0, 80), host: safeHost(c.homepageUrl), verified: c.verified,
        exactName: byName ? sameName(c.name, entered) : false, ...(c.likelihood ? { likelihood: c.likelihood } : {}), reason: safeToken(c.reason),
      })),
    },
  };
}

/** The stored research diagnostics, as short strings under one hard size cap (each clipped with a marker). */
export const DIAGNOSTICS_MAX_CHARS = 12_000;
const clipTo = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, Math.max(0, max - 32))}…+${s.length - Math.max(0, max - 32)} chars clipped`);
export function diagnosticStrings({ rounds, diagnostics, gaps, overflow, reader, normalization }: { rounds: ResearchPacket["rounds"]; diagnostics?: Diagnostics; gaps?: string; overflow?: string; reader?: string; normalization?: string }): Record<string, string> {
  const out: Record<string, string> = {};
  if (reader) out["reader"] = reader;
  if (normalization) out["normalizationCalls"] = clipTo(normalization, 300);
  if (overflow) out["overflow"] = clipTo(overflow, 300);
  if (gaps) out["gaps"] = clipTo(gaps, 800);
  if (diagnostics?.admissions?.length) out["admission"] = clipTo(diagnostics.admissions.map((a) => `${a.step}@${a.atMs}ms:est${a.estMs}ms:${a.ok ? "ok" : a.reason ?? "no"}`).join(";"), 700);
  const t = diagnostics?.targetedSearch;
  const r = [...(t ? [`t:${t.status}${t.reason ? `:${t.reason}` : ""}:${t.topics.join(",")}`] : []), ...rounds.map((x) => `r${x.round}:${x.kind}:${x.status}${x.reason ? `:${x.reason}` : ""}:${x.fields.join(",")}`)].join(";");
  if (r) out["rounds"] = clipTo(r, 1_500);
  if (diagnostics?.citationIssues.length) {
    const c = diagnostics.citationIssues.map((i) => `r${i.round}:${i.field}${i.component ? `/${i.component}` : ""}:${i.id}:${i.reason}${i.sourceId ? `:${i.sourceId}` : ""}${i.passages?.length ? `:${i.passages.join(",")}` : ""}`).join(";")
      + (diagnostics.citationIssuesClipped ? `;+${diagnostics.citationIssuesClipped} more` : "");
    out["citationIssues"] = clipTo(c, 3_000);
  }
  if (diagnostics?.assessments?.length) {
    const a = diagnostics.assessments.map((x) => `r${x.round}[considered=${x.considered}]: ${x.chosen.map((c) => `${c.id}:${c.shown}/${c.total}${c.cut ? "cut" : ""}${c.ids ? `[${c.ids}]` : ""}`).join(",")}${x.excluded.length ? ` excluded ${x.excluded.map((e) => `${e.id}:${e.reason}`).join(",")}` : ""}`).join(";");
    out["assessment"] = clipTo(a, 2_500);
  }
  if (diagnostics?.discovery.length) {
    const d = diagnostics.discovery.map((st) => {
      const dropped = Object.entries(st.dropped).map(([k, v]) => `,${k}=${v}`).join("");
      const entries = st.entries.map((e) => `${e.url}=${e.decision}${e.topic ? `@${e.topic}:${e.score ?? 0}` : ""}${e.outcome ? `>${e.outcome}` : ""}${e.state ? `>${e.state}` : ""}`).join("|");
      return `${st.stage}[offered=${st.offered},recorded=${st.recorded},clipped=${st.clipped}${dropped}]: ${entries}`;
    }).join(" ;; ");
    const used = Object.values(out).reduce((n, v) => n + v.length, 0);
    out["discovery"] = clipTo(d, DIAGNOSTICS_MAX_CHARS - used);
  }
  return out;
}

/** Stored pipeline metrics from the replies' own diagnostics: only figures the provider reported. */
export function replyMetrics(diags: Array<{ status?: string; servedModel?: string; reasoningTokens?: number } | undefined>): Record<string, number | string> {
  const ds = diags.filter((d): d is NonNullable<typeof d> => Boolean(d));
  if (!ds.length) return {};
  const served = [...new Set(ds.flatMap((d) => (d.servedModel ? [d.servedModel] : [])))].join(",").slice(0, 200);
  return {
    ...(served ? { servedModels: served } : {}),
    incompleteReplies: ds.filter((d) => d.status === "incomplete").length,
    reasoningTokens: ds.reduce((n, d) => n + (d.reasoningTokens ?? 0), 0),
  };
}

/** What did not fit: decision claims over the limit, claims the support check never reached, fields not fully processed. */
function overflowOf(ledger: Awaited<ReturnType<typeof buildLedger>>): string {
  const over = ledger.rejected.filter((r) => r.reasons[0] === "claim_limit").length;
  const unchecked = ledger.claims.filter((c) => c.validation.reasons.includes("semantic_not_covered")).length;
  const fieldsWith = (reason: string) => ledger.claims.filter((c) => c.gap?.startsWith(`assessment_unavailable:${reason}`)).map((c) => c.field);
  const fields = fieldsWith("claim_limit"), failed = fieldsWith("normalization_failed");
  return `claims_over_limit=${over},not_checked=${unchecked}${fields.length ? `,unprocessed=${fields.join("+")}` : ""}${failed.length ? `,failed=${failed.join("+")}` : ""}`;
}

const host = (u: string) => { try { return new URL(u).host; } catch { return u.slice(0, 60); } };

async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([p, new Promise<never>((_, reject) => { t = setTimeout(() => reject(new Error(label)), ms); })]); }
  finally { clearTimeout(t); }
}

/** A reviewed guide opens on the visitor's audience when it asks that question; otherwise on its own default view. */
function curatedPath(c: NonNullable<ReturnType<CuratedRegistry["latest"]>>, who?: Who): string {
  const base = `/guides/${c.slug}`;
  if (!who) return base;
  const r = buildGuide(c.ledger, {}, c.evaluationDate, { mode: "curated", reviewed: true });
  const { audience } = WHO_SCENARIO[who];
  const asked = r.kind === "guide" && r.guide.questions.some((q) => q.id === "audience" && q.options.some((o) => o.id === audience));
  return asked ? scenarioUrlFor(base, { audience }) : base;
}

export async function generate(input: { query: string; visitor: string; who?: Who }, deps: GenerateDeps, emit: (l: StreamLine) => void, signal: AbortSignal): Promise<TerminalLine> {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const secrets = deps.secrets ?? [];
  const now = deps.now ?? (() => new Date());
  const cutoffMs = deps.requestCutoffMs ?? RUN_PLAN.requestCutoffMs;
  const persistMs = deps.persistMs ?? RUN_PLAN.persistMs;
  let seq = 0;
  const activity = (stage: Stage, kind: string, message: string) => emit({ type: "activity", seq: ++seq, atMs: elapsed(), stage, kind, message: redact(message, secrets).slice(0, 400) });
  const end = (t: TerminalLine): TerminalLine => { emit(t); return t; };

  // ---- 1. known products and input gate: no network, no paid work ----
  const match = resolveCatalog(input.query); // knows only real public names and hosts
  if (match.kind === "ambiguous") return end({ type: "disambiguation", message: match.message, choices: match.choices });
  if (match.kind === "entry") {
    const curated = deps.curated.latest(match.entry.id);
    if (curated) return end({ type: "curated", path: curatedPath(curated, input.who), name: match.entry.name });
  }
  const norm = normalizeInput(input.query, deps.http?.rules ?? DISCOVERY_RULES);
  if (!norm.ok) return end({ type: "no_guide", category: "rejected_input", message: NO_GUIDE.rejected_input });
  const query = match.kind === "entry" && norm.kind === "name" ? match.entry.name : input.query;

  // ---- 2. deployment-wide reservation (fail closed) ----
  let reservation: Awaited<ReturnType<GenerationControl["reserve"]>>;
  try { reservation = await deps.control.reserve(input.visitor); } catch { reservation = { ok: false, reason: "limits_unavailable" }; }
  if (!reservation.ok) return end({ type: "refused", reason: reservation.reason, message: REFUSED[reservation.reason] ?? "Research was refused by the usage limits." });

  const runId = `web-${now().getTime().toString(36)}-${newShareId().slice(0, 6)}`;
  const guard = new BudgetGuard(RUN_PLAN.totalUsd, { maxRequests: RUN_PLAN.totalCalls, maxSearchUses: RUN_PLAN.totalSearches, maxFetchUses: RUN_PLAN.totalFetches, maxSonnet: 0, maxPerRequestSearch: 3, maxPerRequestFetch: 1, maxTokensPerRequest: STAGE_DEFAULTS.maxTokens, maxPromptTokens: 60_000 }, { runId, ...(deps.spend ?? {}) });
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(cutoffMs)]);
  const trace = deps.trace?.(runId);
  const model = (g: RunGovernor): LlmPort => (trace ? trace.wrap(deps.llm(g, guard)) : deps.llm(g, guard));
  let status: "completed" | "failed" | "cancelled" = "failed";
  const cancelled = () => { status = "cancelled"; return end({ type: "cancelled", message: "The research run was cancelled. Nothing was saved." }); };
  try {
    // ---- 3. research: the validation calls and money are held back before it starts ----
    guard.setHold({ usd: RUN_PLAN.ledgerUsd, requests: RUN_PLAN.ledgerCalls });
    const over = deps.researchLimits ?? {};
    const packet = await runResearch(query, {
      ...(input.who ? { who: input.who } : {}),
      runId, secrets, signal: requestSignal, ...(deps.http ? { http: deps.http } : {}), ...(deps.reader ? { reader: deps.reader } : {}),
      // research must leave the evidence stage its worst-case time (normalization + support-check timeouts) and persistence
      remainingUsd: (o) => guard.remainingUsd(o),
      cutoffMs: Math.max(0, cutoffMs - elapsed()),
      llm: model,
      limits: { ...over, deadlineTargetMs: over.deadlineTargetMs ?? RUN_PLAN.researchTargetMs, deadlineHardMs: over.deadlineHardMs ?? RUN_PLAN.researchHardMs, claude: { maxCalls: RUN_PLAN.totalCalls - RUN_PLAN.ledgerCalls, ...over.claude } },
      onEvent: (e) => activity("research", e.kind, e.message),
    });
    guard.releaseHold(); // the validation money becomes protected budget for normalization and the support check
    trace?.save("packet", packet);
    if (signal.aborted) return cancelled();

    if (packet.identity.status !== "resolved") deps.onDiagnostics?.(identityDiagnostics(runId, packet, query));
    if (packet.identity.status === "ambiguous") {
      status = "completed";
      return end({ type: "disambiguation", message: "Several different applications match that name. Which one do you mean?", choices: packet.identity.candidates.filter((c) => c.verified).slice(0, 4).map((c) => ({ label: `${c.name} (${host(c.homepageUrl)})`, query: c.homepageUrl })) });
    }
    if (packet.identity.status !== "resolved") {
      const category = categorize(packet);
      status = "completed";
      return end({ type: "no_guide", category, message: NO_GUIDE[category] });
    }

    // ---- 4. evidence ledger and five validation layers, on the same deadline, guard and call allowance ----
    const evidenceStart = elapsed();
    let gapOutcomes: string | undefined;
    let normalizationCalls: string | undefined;
    const stage = { ...STAGE_DEFAULTS, cutoffMs: cutoffMs - persistMs };
    const limits = continuationLimits(defaultLimits(), { elapsedMs: evidenceStart, claudeCalls: packet.metrics.claude.calls }, stage);
    const gov = new RunGovernor(limits, { signal: requestSignal });
    const llm = new CappedLlm(model(gov), limits.claude.maxCalls);
    const evaluationDate = new Date(now().getTime() + 5.5 * 3600_000).toISOString().slice(0, 10); // IST calendar date
    const events = new EventSink({ secrets, onEvent: (e) => activity("evidence", e.kind, e.message) });
    activity("evidence", "validation_started", "Checking every finding against the retrieved text before it can affect the guide");
    let ledger;
    try {
      ledger = await buildLedger(packet, { onGaps: (s) => { gapOutcomes = s; }, onNormalization: (s) => { normalizationCalls = s; }, llm, evaluationDate, ...(deps.human ? { human: deps.human } : {}), events, clock: gov, stage, spend: guard });
    } finally { gov.dispose(); }
    trace?.save("ledger", ledger);
    if (signal.aborted) return cancelled();

    // ---- 5. deterministic guide, publish guard, frozen snapshot ----
    const claude = packet.metrics.claude;
    const metrics: Record<string, number | string> = {
      researchMs: packet.metrics.elapsedMs, evidenceMs: elapsed() - evidenceStart, researchStatus: packet.status,
      claudeCalls: claude.calls + llm.calls, searches: claude.searches,
      inputTokens: claude.inputTokens + ledger.pipeline.normalization.inputTokens + ledger.pipeline.semantic.inputTokens,
      outputTokens: claude.outputTokens + ledger.pipeline.normalization.outputTokens + ledger.pipeline.semantic.outputTokens,
      estimatedUsd: Number(guard.snapshot().total.toFixed(6)), httpRequests: packet.metrics.http.total,
      normalization: ledger.pipeline.normalization.status, supportCheck: ledger.pipeline.semantic.status,
      // what the provider itself reported (never text): the models that served the run, cut-off replies, reasoning tokens
      ...replyMetrics([...(claude.replies ?? []), ledger.pipeline.normalization.reply, ledger.pipeline.semantic.reply]),
    };
    // the stored record also keeps the research diagnostics (rounds, rejected citations, discovery decisions); they are
    // never streamed: the visitor's completion line carries `metrics` exactly as before
    const chosen = input.who ? WHO_SCENARIO[input.who] : undefined;
    const built = buildSnapshot(ledger, { reviewStatus: "ai_generated", ...(chosen ? { selected: chosen } : {}), evaluationDate, now: now(), pipeline: { ...metrics, ...diagnosticStrings({ rounds: packet.rounds, diagnostics: packet.metrics.diagnostics, ...(gapOutcomes ? { gaps: gapOutcomes } : {}), ...(normalizationCalls ? { normalization: normalizationCalls } : {}), overflow: overflowOf(ledger), reader: !deps.reader?.enabled ? "off" : deps.reader.apiKey ? "authenticated" : "anonymous" }) } });
    if (built.kind === "no_guide") { status = "completed"; return end({ type: "no_guide", category: "not_verified", message: built.message }); }
    const snapshot: Snapshot = built.snapshot;
    const chosenKey = chosen && variantOf(snapshot, serializeScenario(chosen)) ? serializeScenario(chosen) : "";
    const summary = () => { const g = variantOf(snapshot, chosenKey)!; return { sentence: g.verdict.sentence, blocker: g.verdict.biggestBlocker?.text ?? "No blocker was established.", nextAction: g.verdict.nextAction.text }; };
    try { assertPublishable(snapshot, deps.provenance, deps.store.kind); }
    catch { return end({ type: "error", code: "unpublishable", message: "The result did not pass the publication checks, so it was not saved.", summary: summary() }); }
    if (requestSignal.aborted) return end({ type: "error", code: "deadline", message: "The time limit was reached before the guide could be saved. No share link was created.", summary: summary() });

    activity("persist", "saving", "Saving a frozen copy of the guide");
    const saveStart = elapsed();
    let shareId: string;
    try { shareId = await withTimeout(deps.store.save(newShareId(), snapshot, contentSha(snapshot)), persistMs, "persist_timeout"); }
    catch { return end({ type: "error", code: "persistence_failed", message: "The guide could not be saved, so there is no share link. This is not a completed result.", summary: summary() }); }
    status = "completed";
    return end({ type: "complete", shareId, path: chosen && chosenKey ? scenarioUrlFor(`/g/${shareId}`, chosen) : `/g/${shareId}`, metrics: { ...metrics, persistMs: elapsed() - saveStart, totalMs: elapsed() } });
  } catch (e) {
    return end({ type: "error", code: "internal", message: `The run failed before a guide could be produced (${redact(String((e as Error)?.name ?? "error"), secrets)}). Nothing was saved.` });
  } finally {
    try { await deps.control.finish(reservation.id, guard.snapshot().total, status); }
    catch { /* the full reservation stays counted until reconciled */ }
  }
}
