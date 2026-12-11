// buildLedger(packet): the single evidence ledger. One tool-less normalization call, deterministic layers 1-4, the
// code-side policy classification, ONE batched AI support check (layer 5), then the ten fields re-derived from
// validated claims. Everything shares the run's remaining deadline and call allowance (the caller supplies a capped
// port and a clock); critical validation is never skipped for speed, only limited to critical claims.
import { createHash } from "node:crypto";
import type { LlmPort } from "../claude/port.ts";
import type { EventSink } from "../research/events.ts";
import { MODEL } from "../claude/model.ts";
import { STAGE_DEFAULTS, type StageLimits } from "../research/limits.ts";
import { FIELD_IDS, FIELD_SPECS, type ResearchPacket } from "../research/types.ts";
import { istTimestamp } from "./sanitize.ts";
import { deriveFields } from "./fields.ts";
import { loadHumanObservations as _load, humanCandidates, matchesIdentity, refFromHuman, type HumanObservation } from "./humanObs.ts";
import { isAccessCredit, LedgerSchema, SEMANTIC_DISCLAIMER, type Candidate, type Claim, type Ledger, type Rejected } from "./ledger.ts";
import { failedNormalization, normalizePacket, observationCandidates, recoveredEvidence, type NormalizationResult } from "./normalize.ts";
import { classifyPolicy, conflictCandidates } from "./policy.ts";
import { scopeCandidates } from "./scopes.ts";
import { applySemantic, resolveConflicts, semanticCheck, type GapCheck, type SemanticReport } from "./semantic.ts";
import { gapClaim, gapChecks, openRoutes } from "./openItems.ts";
import { contextFromPacket, validateCandidates } from "./validate.ts";
import { normalizeQuoteText } from "./text.ts";
import { reservationUsd, type BudgetGuard } from "../claude/budgetGuard.ts";
import { SUPPORT_CHECK_MS } from "../research/admission.ts";
import { refFromProbe } from "./observations.ts";

export interface Clock { elapsedMs(): number; remainingToTargetMs(): number; remainingToHardMs(): number }
export interface LedgerBuildOptions {
  llm: LlmPort;
  evaluationDate: string;
  human?: HumanObservation[];
  events?: EventSink;
  clock?: Clock;
  stage?: StageLimits;
  now?: Date;
  /** Claims written for a reviewed guide: they replace the model normalization call and pass every other layer. */
  authored?: Candidate[];
  /** An earlier build of the same guide: a claim identical to one it validated keeps that judgement. */
  previous?: Ledger;
  /** Told which statements with unmatched citations stayed open, and which validated claim closed the others. */
  onGaps?: (summary: string) => void;
  /** Told how each normalization call ended: status, time taken, time allowed, reason. */
  onNormalization?: (summary: string) => void;
  /** The run's spend guard: the support check's call and money are held before normalization starts. */
  spend?: Pick<BudgetGuard, "remainingUsd" | "setHold" | "releaseHold">;
}

/** What one normalization call and the support check can reserve at most (prompt estimate and output ceiling). */
export const NORMALIZATION_RESERVE_USD = reservationUsd({ model: MODEL, promptTokens: 12_000, maxTokens: 12_000, searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
export const SUPPORT_CHECK_RESERVE_USD = reservationUsd({ model: MODEL, promptTokens: 40_000, maxTokens: 12_000, searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
/** A call with less time than this is not started: it would only be cut off, and still billed. */
const MIN_CALL_MS = 1_000;

/** Identity components credited by Phase 2A's DETERMINISTIC identity verification (verbatim excerpts, not model output). */
function identityCandidates(packet: ResearchPacket): Candidate[] {
  const f = packet.fields.find((x) => x.field === "application_identity");
  if (!f) return [];
  const out: Candidate[] = [];
  for (const c of f.components) {
    if (c.status !== "satisfied") continue;
    const finding = f.findings.find((x) => c.findingIds.includes(x.id));
    if (!finding || finding.evidence.kind !== "source") continue;
    const quote = finding.evidence.quote.trim().slice(0, 240);
    out.push({ key: `id:${c.id}`, field: "application_identity", topic: "identity", text: `The official source states: "${quote}"`, evidence: [{ kind: "source", sourceId: finding.evidence.sourceId, quote }], component: c.id, componentStatus: "satisfied", origin: "phase2a_finding", findingId: finding.id });
  }
  return out;
}

const stable = (v: unknown): string => (Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${k}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}` : JSON.stringify(v));
/** Everything the support check judges, without ids, timestamps or its own result. */
const judged = (c: Claim) => stable({ key: c.key, field: c.field, topic: c.topic, text: c.text, label: c.label, gate: c.gate, component: c.component, componentStatus: c.componentStatus, conditions: c.conditions, policy: { status: c.policy.status, effectiveAt: c.policy.effectiveAt, publishedAt: c.policy.publishedAt }, evidence: c.evidence.map((e) => (e.kind === "source" ? { sourceId: e.sourceId, quote: e.quote } : e)) });

const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const quoted = (c: Claim) => c.evidence.flatMap((e) => (e.kind === "source" ? [{ sourceId: e.sourceId, quote: normalizeQuoteText(e.quote) }] : []));
const asserts = (c: Claim) => stable({ field: c.field, topic: c.topic, label: c.label, gate: c.gate, component: c.component, componentStatus: c.componentStatus, conditions: c.conditions, limit: c.limit, status: c.policy.status, effectiveAt: c.policy.effectiveAt });
/**
 * Two findings (or the two parallel calls) can state one fact twice. Claims asserting exactly the same thing, in the
 * same words or under the same named requirement, from overlapping quotes are checked once; anything else stays.
 */
export function mergeEquivalent(claims: Claim[]): Claim[] {
  const kept: Claim[] = [];
  for (const c of claims) {
    const mine = quoted(c);
    const i = !mine.length ? -1 : kept.findIndex((k) => asserts(k) === asserts(c) && (words(k.text) === words(c.text) || (!!c.gate?.requirement && k.gate?.requirement === c.gate.requirement))
      && quoted(k).some((a) => mine.some((b) => a.sourceId === b.sourceId && (a.quote.includes(b.quote) || b.quote.includes(a.quote)))));
    if (i < 0) kept.push(c);
    else if (c.critical && !kept[i]!.critical) kept[i] = c;
  }
  return kept;
}

/** Do not ask again about an unchanged claim on an unchanged page: its earlier judgement stands. */
function carryJudgements(claims: Claim[], previous: Ledger, packet: ResearchPacket): Claim[] {
  const passed = new Set(previous.claims.filter((c) => c.validation.layers.semantic === "pass").map(judged));
  const before = new Map(previous.sourceRefs.map((r) => [r.id, r.sha256]));
  const unchanged = (c: Claim) => c.evidence.every((e) => e.kind !== "source" || before.get(e.sourceId) === packet.sources.find((s) => s.id === e.sourceId)?.textSha256);
  return claims.map((c) => (c.validation.layers.semantic === "not_run" && passed.has(judged(c)) && unchanged(c)
    ? { ...c, validation: { layers: { ...c.validation.layers, semantic: "pass" as const }, outcome: "validated" as const, reasons: [...c.validation.reasons, "semantic:judged_in_earlier_check"] } }
    : c));
}

/** Statements that open a route or waive a step: never accepted on a quotation recovered from a failed citation. */
const grantsAccess = (c: Claim) => c.gate?.kind === "route_available" || c.gate?.kind === "no_approval_required" || !!c.gate?.optional || isAccessCredit(c);
/** An approval, review, restriction or fee always counts, wherever its sentence sits, even when it fails a check. */
const RESTRICTIVE_KINDS = new Set(["mandatory_approval", "security_assessment", "restricted_access", "route_unavailable", "paid_tier"]);
const restrictive = (g: { kind: string; approver?: string | undefined } | undefined) => !!g && (RESTRICTIVE_KINDS.has(g.kind) || g.approver === "provider");

const skippedReport = (reason: string): SemanticReport => ({ status: "skipped", reason, checked: [], items: new Map(), pairs: new Map(), usage: { inputTokens: 0, outputTokens: 0, usd: 0 }, elapsedMs: 0 });

export async function buildLedger(packet: ResearchPacket, opts: LedgerBuildOptions): Promise<Ledger> {
  const stage = opts.stage ?? STAGE_DEFAULTS;
  const now = opts.now ?? new Date();
  const ev = opts.events;
  const id = packet.identity;
  const resolved = id.status === "resolved" && !!id.canonicalName;
  ev?.emit("ledger_started", `Evidence ledger started for ${resolved ? id.canonicalName : "an unresolved application"}`, { sources: packet.sources.length, observations: packet.observations.length });

  const human = resolved ? (opts.human ?? []).filter((h) => matchesIdentity(h, { ...(id.canonicalName ? { canonicalName: id.canonicalName } : {}), ...(id.provider ? { provider: id.provider } : {}), officialHosts: id.officialHosts })) : [];
  const humanRefs = human.map(refFromHuman);
  const ctx = contextFromPacket(packet, humanRefs, opts.evaluationDate);
  /**
   * How long a stage may take. With a run clock: everything left before the run's deadline, less what must still follow
   * (the clock already ends before saving needs its time). Without one: the stage's own default.
   */
  const allowed = (defaultMs: number, afterMs: number) => (opts.clock ? Math.max(0, opts.clock.remainingToHardMs() - afterMs) : defaultMs);

  let claims: Claim[] = [];
  let rejected: Rejected[] = [];
  let conflicts: Ledger["conflicts"] = [];
  let norm: NormalizationResult = { status: "skipped", reason: "identity_not_established", candidates: [], modelRejections: [], usage: { inputTokens: 0, outputTokens: 0, usd: 0 }, elapsedMs: 0 };
  let report: SemanticReport = { status: "not_needed", checked: [], items: new Map(), pairs: new Map(), usage: { inputTokens: 0, outputTokens: 0, usd: 0 }, elapsedMs: 0 };

  if (resolved) {
    // ---- normalization: one bounded tool-less call, or the verbatim-only fallback ----
    if (opts.authored) norm = { ...norm, reason: "authored_claims", candidates: opts.authored };
    else if (opts.clock && allowed(stage.normalizationTimeoutMs, SUPPORT_CHECK_MS) < MIN_CALL_MS) {
      norm = failedNormalization(packet, ctx, opts.clock.remainingToHardMs() <= 0 ? "deadline_before_normalization" : "no_time_for_normalization");
    } else {
      // two parallel calls only when they and the support check can all be paid; the support check's share is held first
      const parallel = !opts.spend || opts.spend.remainingUsd() >= 2 * NORMALIZATION_RESERVE_USD + SUPPORT_CHECK_RESERVE_USD;
      opts.spend?.setHold({ usd: SUPPORT_CHECK_RESERVE_USD, requests: 1 });
      const timeoutMs = allowed(stage.normalizationTimeoutMs, SUPPORT_CHECK_MS);
      try {
        norm = await normalizePacket(packet, ctx, opts.llm, { timeoutMs, parallel });
      } finally { opts.spend?.releaseHold(); }
      if (norm.calls?.length) opts.onNormalization?.(norm.calls.map((c, i) => `${i + 1}:${c.status}:${c.elapsedMs}ms of ${timeoutMs}ms${c.reason ? `:${c.reason}` : ""}`).join(";"));
    }
    ev?.emit("normalization_finished", `Normalization ${norm.status}${norm.reason ? ` (${norm.reason})` : ""}: ${norm.candidates.length} candidate claims`, { status: norm.status, candidates: norm.candidates.length });

    // ---- layers 1-4 (deterministic) ----
    // scope definitions come from code; a model mapping that only repeats them is dropped, never counted against anything
    const scopes = opts.authored ? [] : scopeCandidates(packet);
    const named = new Set(scopes.flatMap((c) => c.gate?.scopes ?? []));
    const repeats = (c: unknown) => { const g = (c as Candidate).gate; return g?.kind === "scope_mapping" && !!g.scopes?.length && g.scopes.every((s) => named.has(s)); };
    const all: unknown[] = [...norm.candidates.filter((c) => !repeats(c)), ...scopes, ...identityCandidates(packet), ...observationCandidates(packet), ...human.flatMap(humanCandidates)];
    const v = validateCandidates(all, ctx);
    rejected = [...norm.modelRejections, ...v.rejected];
    const pol = classifyPolicy(v.claims, opts.evaluationDate);
    rejected.push(...pol.rejected);
    const distinct = opts.authored ? pol.claims : mergeEquivalent(pol.claims);
    claims = opts.previous ? carryJudgements(distinct, opts.previous, packet) : distinct;
    const pairs = conflictCandidates(claims, opts.evaluationDate);
    // statements rejected for their citation that could restrict a route: the support check judges whether another
    // validated requirement establishes the same thing
    const open = packet.fields.flatMap((f) => f.openItems ?? []);
    const gaps: GapCheck[] = gapChecks(open, claims);

    // ---- layer 5: ONE batched AI support check; only critical claims once the useful-result target has passed ----
    if (opts.clock && opts.clock.remainingToHardMs() < MIN_CALL_MS) report = skippedReport("deadline");
    else report = await semanticCheck({ claims, pairs, gaps, ctx, llm: opts.llm, timeoutMs: allowed(stage.semanticTimeoutMs, 0), onlyCritical: !!opts.clock && opts.clock.remainingToTargetMs() <= 0, maxClaims: 48, maxChars: 90_000, application: `${id.canonicalName} (provider ${id.provider ?? "unknown"})` });
    const applied = applySemantic(claims, report);
    rejected.push(...applied.rejected);
    // What rests only on a recovered quotation stays if it passed every check and does not open a route. Another
    // failure of it is recorded but blocks nothing, since the open item it came from already does; an approval or
    // restriction keeps counting. This is decided before conflicts, so a discarded claim never disputes a good one.
    const fromRecovered = recoveredEvidence(packet);
    const usable = applied.claims.filter((c) => !(fromRecovered(c.evidence.flatMap((e) => (e.kind === "source" ? [e] : []))) && (grantsAccess(c) || (c.validation.outcome !== "validated" && !restrictive(c.gate)))));
    const rc = resolveConflicts(usable, pairs, report);
    claims = rc.claims;
    conflicts = rc.conflicts;
    rejected = rejected.map((r) => (r.critical && !restrictive(r.gate) && fromRecovered((r.sourceIds ?? []).flatMap((sourceId) => (r.quotes ?? []).map((quote) => ({ sourceId, quote })))) ? { ...r, critical: false } : r));
    ev?.emit("semantic_check_finished", `AI support check ${report.status}${report.reason ? ` (${report.reason})` : ""}: ${report.checked.length} claims checked`, { status: report.status, checked: report.checked.length });
    for (const r of rejected.filter((x) => x.critical).slice(0, 10)) ev?.emit("claim_rejected", `Critical claim not validated (layer ${r.layer}): ${r.reasons[0] ?? "rejected"}`, { layer: r.layer, key: r.key });

    // ---- explicit Unknown claims for components no validated claim covers ----
    const interim = deriveFields(claims, packet.fields);
    const gapCands: Candidate[] = [];
    for (const f of interim) for (const c of f.components) {
      if (c.status !== "missing") continue;
      const prior = packet.fields.find((x) => x.field === f.field);
      const reason = prior?.gap?.reason ?? "no_validated_evidence";
      gapCands.push({ key: `gap:${f.field}:${c.id}`, field: f.field, topic: "unknown_gap", text: `Not established by validated evidence: ${FIELD_SPECS[f.field].components.find((x) => x.id === c.id)!.label}.`, evidence: [], component: c.id, gap: `${reason}${prior?.gap?.detail ? ` — ${prior.gap.detail}` : ""}`.slice(0, 280), origin: "code_gap" });
    }
    // a field that was not assessed or processed in full stays visibly incomplete, whatever other evidence covers
    for (const f of packet.fields) {
      const why = f.gap?.reason.startsWith("assessment_unavailable") ? `${f.gap.reason} — ${f.gap.detail}`
        : norm.failed?.includes(f.field) ? "assessment_unavailable:normalization_failed — What was found for this field could not be checked in time, so it is not used."
        : norm.unprocessed?.includes(f.field) ? "assessment_unavailable:claim_limit — More was found for this field than could be processed." : null;
      if (!why || gapCands.some((g) => g.field === f.field && g.gap!.startsWith("assessment_unavailable"))) continue;
      gapCands.push({ key: `gap:${f.field}:assessment`, field: f.field, topic: "unknown_gap", text: `Part of this was not assessed: ${f.title}.`, evidence: [], gap: why.slice(0, 280), origin: "code_gap" });
    }
    const outcomes = open.map((item, i) => {
      const routes = openRoutes(item, gaps, report, claims);
      if (routes.length) gapCands.push(gapClaim(item, i, routes, packet.sources.find((s) => s.id === item.sourceId)?.finalUrl));
      const closers = gaps.filter((g) => g.id.startsWith(`gap${i}.`) && report.pairs.get(g.id) === "yes").map((g) => g.claimId);
      return `${item.id}[${item.routes.join("+")}]:${routes.length ? `open:${routes.join("+")}` : "closed"}${closers.length ? `<-${closers.join(",")}` : ""}`;
    });
    if (outcomes.length) opts.onGaps?.(outcomes.join(";"));
    claims = [...claims, ...validateCandidates(gapCands, ctx).claims];
  }

  const fields = deriveFields(claims, packet.fields);
  const recoveredAs = (s: (typeof packet.sources)[number]) => { if (s.provenance.pdf && !s.provenance.pdf.failed) return "pdf" as const; if (s.provenance.framedBy) return "frame" as const; const r = s.provenance.recovery; return r?.method && !r.failed ? (r.method === "rendered_reader" ? "rendered" as const : "embedded" as const) : undefined; };
  const sourceRefs = packet.sources.map((s) => { const via = recoveredAs(s); return { id: s.id, url: s.finalUrl, class: s.classification.class, retrievedAt: s.retrievedAt, sha256: s.textSha256, ...(s.publishedAt ? { lastModifiedHeader: s.publishedAt } : {}), ...(via ? { retrieval: via } : {}) }; });
  const observationRefs = resolved ? [...packet.observations.map(refFromProbe), ...humanRefs] : [];
  const ledger: Ledger = {
    schemaVersion: 1,
    ledgerId: `L-${createHash("sha256").update(JSON.stringify([packet.runId, opts.evaluationDate, claims.map((c) => c.id)])).digest("hex").slice(0, 10)}`,
    packetRunId: packet.runId, packetStatus: packet.status, builtAt: now.toISOString(), builtAtIst: istTimestamp(now), evaluationDate: opts.evaluationDate,
    identity: { status: id.status, ...(id.canonicalName ? { canonicalName: id.canonicalName } : {}), ...(id.provider ? { provider: id.provider } : {}), ...(id.homepageUrl ? { homepageUrl: id.homepageUrl } : {}), ...(id.entityKey ? { entityKey: id.entityKey } : {}), officialHosts: id.officialHosts, candidates: id.candidates.map((c) => c.name), ...(id.assumptions.length ? { assumptions: id.assumptions } : {}) },
    claims, rejected, conflicts, sourceRefs, observationRefs, fields,
    lookups: { composio: packet.structured.composio },
    pipeline: {
      normalization: { status: norm.status, ...(norm.reason ? { reason: norm.reason } : {}), model: norm.usage.inputTokens > 0 ? MODEL : "none", elapsedMs: norm.elapsedMs, inputTokens: norm.usage.inputTokens, outputTokens: norm.usage.outputTokens, usd: norm.usage.usd, ...(norm.reply ? { reply: norm.reply } : {}) },
      semantic: { status: report.status, ...(report.reason ? { reason: report.reason } : {}), checked: report.checked.length, method: "ai_batch_check", disclaimer: SEMANTIC_DISCLAIMER, elapsedMs: report.elapsedMs, inputTokens: report.usage.inputTokens, outputTokens: report.usage.outputTokens, usd: report.usage.usd, ...(report.reply ? { reply: report.reply } : {}) },
    },
  };
  const parsed = LedgerSchema.parse(ledger); // a bug here must fail loudly, never ship an invalid ledger
  ev?.emit("ledger_finished", `Evidence ledger built: ${parsed.claims.filter((c) => c.validation.outcome === "validated" && c.label !== "Unknown").length} validated, ${parsed.claims.filter((c) => c.validation.outcome === "unvalidated").length} unvalidated, ${parsed.rejected.length} rejected claims`, { claims: parsed.claims.length, rejected: parsed.rejected.length });
  void FIELD_IDS; void _load;
  return parsed;
}
