// Validation layers 1-4 of master document §5 (layer 5, the batched AI support check, is in semantic.ts):
//   1 typed schema · 2 source actually fetched/retained · 3 quote and numeric support · 4 observation support.
// The model is never trusted for ids, labels, numbers, dates, quote location or criticality; all are derived or checked here.
import { createHash } from "node:crypto";
import { normalizeQuoteText } from "./text.ts";
import { extractMaterialNumbers, numKey, quoteKeySet } from "./numbers.ts";
import { assertedBy, rejectionRefs, unparsedRequirement, CandidateSchema, GATE_TOPIC_KINDS, componentIds, type Candidate, type Claim, type GateFact, type Label, type ObservationRef, type Rejected } from "./ledger.ts";
import { refFromProbe, renderObservationText } from "./observations.ts";
import { quoteCrossesHeading } from "./passages.ts";
import type { ResearchPacket } from "../research/types.ts";

export interface SourceInfo { id: string; text: string; class: "official" | "third-party" | "unverified"; retrievedAt: string; url?: string }
export interface ValidationContext { sources: Map<string, SourceInfo>; observations: Map<string, ObservationRef>; evaluationDate: string }

export function contextFromPacket(packet: ResearchPacket, humanRefs: ObservationRef[], evaluationDate: string): ValidationContext {
  const sources = new Map<string, SourceInfo>();
  for (const s of packet.sources) if (s.httpStatus === 200 && s.text.length > 0) sources.set(s.id, { id: s.id, text: s.text, class: s.classification.class, retrievedAt: s.retrievedAt, url: s.finalUrl });
  const observations = new Map<string, ObservationRef>();
  for (const o of packet.observations) observations.set(o.id, refFromProbe(o));
  for (const h of humanRefs) observations.set(h.id, h);
  return { sources, observations, evaluationDate };
}

const MIN_QUOTE_CHARS = 12;
const LIMIT_UNIT_RE: Record<string, RegExp> = {
  seconds: /\b(?:seconds?|secs?)\b/i, minutes: /\b(?:minutes?|mins?)\b/i, hours: /\b(?:hours?|hrs?)\b/i, days: /\bdays?\b/i,
  requests: /\b(?:requests?|reqs?)\b/i, calls: /\b(?:calls?|requests?)\b/i, items: /\b(?:items?|videos?|files?|uploads?|records?|messages?|objects?)\b/i,
  MB: /\b(?:MB|megabytes?)\b/i, GB: /\b(?:GB|gigabytes?)\b/i,
};
const LIMIT_PER_RE: Record<string, RegExp> = {
  second: /\bper\s+second\b|\/\s*s(?:ec(?:ond)?)?\b|\bevery\s+second\b|\beach\s+second\b/i, minute: /\bper\s+minute\b|\/\s*min(?:ute)?\b|\bevery\s+minute\b|\beach\s+minute\b|\bper\s+min\b/i,
  hour: /\bper\s+hour\b|\/\s*h(?:ou)?r\b|\bevery\s+hour\b|\beach\s+hour\b|\bhourly\b/i, day: /\bper\s+day\b|\/\s*day\b|\bevery\s+day\b|\beach\s+day\b|\bdaily\b|\b24\s*hours?\b/i,
  month: /\bper\s+month\b|\/\s*month\b|\bevery\s+month\b|\beach\s+month\b|\bmonthly\b/i,
};
const STOP = new Set(["the", "a", "an", "of", "for", "to", "on", "and", "or", "in", "with", "all", "only"]);
/** Every content word of a short qualifier (an endpoint, operation, plan or tier) appears in a cited quote. */
function wordsInQuotes(phrase: string, quotes: string[]): boolean {
  const words = phrase.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOP.has(w));
  const hay = quotes.join(" ").toLowerCase();
  return words.length > 0 && words.every((w) => new RegExp(`\\b${w.replace(/s$/, "")}`).test(hay));
}
const LEAD_RE = /^L\d+$/;
const CRITICAL_TERMS = /approv|\breview|verif|restrict|assessment|eligib|certif|audit|security/i;
const UNIT_RE = { minutes: /\bmin(?:ute)?s?\b/i, hours: /\b(?:hours?|hrs?)\b/i, days: /\bdays?\b/i, business_days: /business\s+days?/i, weeks: /\bweeks?\b/i, usd: /\$|\busd\b|\bdollars?\b/i } as const;
/** Wording that states an upper bound; required for a range with no lower figure. */
const UPPER_BOUND_RE = /\b(?:up to|within|at most|no (?:more|longer) than|maximum of)\b/i;
const HUMAN_GATE_KINDS = new Set(["route_available", "no_approval_required", "prerequisite"]);

/** Components whose claims can support a positive verdict, so they always need the support check. */
const DECISION_COMPONENTS = new Set(["test_access", "test_blockers", "eligibility_gates"]);

/** Every claim carrying a structured decision input is critical; descriptive claims are critical only on approval-like wording. */
export function isCritical(c: { gate?: GateFact | undefined; text: string; quotes: string[] }): boolean {
  return !!c.gate || CRITICAL_TERMS.test(c.text) || c.quotes.some((q) => CRITICAL_TERMS.test(q));
}

function gateKey(g: GateFact | undefined): string { return g ? [g.kind, g.route, g.requirement ?? "", g.stage ?? "", g.property ?? "", g.capabilityId ?? ""].join("|") : ""; }

export function claimId(c: Candidate): string {
  const ev = c.evidence.map((e) => (e.kind === "source" ? `s:${e.sourceId}:${normalizeQuoteText(e.quote)}` : `o:${e.observationId}:${e.relation}`)).sort();
  const h = createHash("sha256").update(JSON.stringify([c.field, c.topic, gateKey(c.gate), c.component ?? "", ev, normalizeQuoteText(c.text)])).digest("hex");
  return `C-${h.slice(0, 8)}`;
}

function structural(c: Candidate): string[] {
  const r: string[] = [];
  const src = c.evidence.filter((e) => e.kind === "source");
  const obs = c.evidence.filter((e) => e.kind === "observation");
  if (src.length && obs.length) r.push("mixed_evidence");
  if (c.topic === "unknown_gap") {
    if (c.evidence.length) r.push("unknown_cannot_have_evidence");
    if (!c.gap?.trim()) r.push("unknown_requires_gap");
  } else if (c.evidence.length === 0) r.push("needs_evidence_or_gap");
  const allowed = GATE_TOPIC_KINDS[c.topic];
  if (allowed) {
    if (!c.gate) r.push("topic_requires_gate");
    else if (!allowed.includes(c.gate.kind)) r.push("gate_kind_not_allowed_for_topic");
  } else if (c.gate) r.push("gate_not_allowed_for_topic");
  if (c.topic === "operational_limit") {
    // a rule without numbers (how to back off after HTTP 429, that refresh tokens rotate) is still an operating fact
    if (c.component) r.push("limit_cannot_credit_component");
  } else if (c.limit) r.push("limit_requires_operational_limit_topic");
  const g = c.gate;
  if (g) {
    if (g.range) {
      if (g.range.min !== undefined && g.range.min > g.range.max) r.push("range_min_exceeds_max");
      if (!["wait_time", "effort_time", "cost", "paid_tier"].includes(g.kind)) r.push("range_not_allowed_for_kind");
    }
    if ((g.kind === "wait_time" || g.kind === "effort_time") && !g.stage) r.push("stage_required");
    if (g.kind === "managed_property" && (!g.property || g.route !== "managed")) r.push("managed_property_requires_property_and_managed_route");
    if (g.kind === "scope_mapping" && (!g.capabilityId || !g.scopes?.length)) r.push("capability_and_scopes_required");
  }
  if (c.component && !componentIds(c.field).includes(c.component)) r.push(`unknown_component:${c.component}`);
  if (c.policy?.status === "upcoming" && !c.policy.effectiveAt) r.push("upcoming_requires_effective_date");
  if (c.policy?.status === "superseded" && !c.policy.supersededByKey) r.push("superseded_requires_supersedingClaim");
  return r;
}

export function validateCandidates(raw: unknown[], ctx: ValidationContext): { claims: Claim[]; rejected: Rejected[] } {
  const claims: Claim[] = [];
  const rejected: Rejected[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const guess = item as { key?: unknown; text?: unknown } | null;
    const key = typeof guess?.key === "string" ? guess.key : "(unknown)";
    const textGuess = typeof guess?.text === "string" ? guess.text.slice(0, 300) : "";
    const reject = (layer: 1 | 2 | 3 | 4, reasons: string[], c?: Candidate) => {
      rejected.push({ key, text: c ? c.text.slice(0, 300) : textGuess, ...(c ? { field: c.field, topic: c.topic } : {}), ...(c ? assertedBy(c) : {}), ...(c ? rejectionRefs(c) : {}), ...(c ? { critical: isCritical({ gate: c.gate, text: c.text, quotes: c.evidence.flatMap((e) => (e.kind === "source" ? [e.quote] : [])) }) || DECISION_COMPONENTS.has(c.component ?? "") } : unparsedRequirement(item)), layer, reasons });
    };

    // ---- layer 1: typed schema ----
    const parsed = CandidateSchema.safeParse(item);
    if (!parsed.success) { reject(1, parsed.error.issues.map((i) => `schema:${i.path.join(".") || "(root)"}:${i.message}`.slice(0, 160))); continue; }
    const c = parsed.data;
    const l1 = structural(c);
    if (l1.length) { reject(1, l1, c); continue; }
    const srcEv = c.evidence.flatMap((e) => (e.kind === "source" ? [e] : []));
    const obsEv = c.evidence.flatMap((e) => (e.kind === "observation" ? [e] : []));

    // ---- layer 2: the source was actually fetched and retained; label eligibility ----
    const l2: string[] = [];
    const infos = srcEv.map((e) => ctx.sources.get(e.sourceId));
    srcEv.forEach((e, i) => {
      if (LEAD_RE.test(e.sourceId)) l2.push("lead_is_not_evidence");
      else if (!infos[i]) l2.push(`unknown_source_id:${e.sourceId}`);
      else if (infos[i]!.class === "unverified") l2.push("unverified_source_cannot_support");
    });
    let label: Label = c.topic === "unknown_gap" ? "Unknown" : obsEv.length ? "Tested" : "Sourced";
    if (srcEv.length && l2.length === 0) {
      const classes = infos.map((s) => s!.class);
      if (classes.includes("official")) label = "Sourced";
      else { label = "Reported"; if (!c.policy?.publishedAt) l2.push("reported_requires_dated_source"); }
    }
    if (l2.length) { reject(2, l2, c); continue; }

    // ---- layer 3: quote found in THAT source; material numbers, ranges, units, scopes and dates supported ----
    const l3: string[] = [];
    if (srcEv.length) {
      const allowed = new Set<string>();
      for (const [i, e] of srcEv.entries()) {
        const q = normalizeQuoteText(e.quote);
        if (q.length < MIN_QUOTE_CHARS) { l3.push("quote_too_short"); continue; }
        if (!normalizeQuoteText(infos[i]!.text).includes(q)) { l3.push("quote_not_in_source"); continue; }
        for (const k of quoteKeySet(e.quote)) allowed.add(k);
      }
      if (l3.length === 0) {
        const quotes = srcEv.map((e) => e.quote);
        const unsupported = extractMaterialNumbers(c.text).filter((k) => !allowed.has(k));
        if (unsupported.length) l3.push(`number_not_supported:${[...new Set(unsupported)].join(",")}`);
        const g = c.gate;
        if (g?.range) {
          for (const n of [g.range.min, g.range.max]) if (n !== undefined && !allowed.has(numKey(String(n)))) { l3.push("range_not_in_quote"); break; }
          if (g.range.min === undefined && !quotes.some((q) => UPPER_BOUND_RE.test(q))) l3.push("upper_bound_not_stated");
          if (!quotes.some((q) => UNIT_RE[g.range!.unit].test(q))) l3.push("unit_not_in_quote");
        }
        for (const s of g?.scopes ?? []) if (!quotes.some((q) => q.includes(s))) l3.push(`scope_not_in_quote:${s}`);
        // a requirement limited to one capability must name it in the quote: the model's label alone never narrows a
        // route-wide approval to one capability (it would otherwise read as Conditional instead of Approval required)
        if (g?.capabilityId && g.kind !== "scope_mapping" && !wordsInQuotes(g.capabilityId.replace(/[_-]+/g, " "), quotes)) l3.push("capability_not_in_quote");
        // an operational limit: its figure, unit and window, and the endpoint or tier it applies to, all in the quote
        const lim = c.limit;
        if (lim) {
          if (!allowed.has(numKey(String(lim.value)))) l3.push("limit_value_not_in_quote");
          if (!quotes.some((q) => LIMIT_UNIT_RE[lim.unit]!.test(q))) l3.push("limit_unit_not_in_quote");
          if (lim.per && !quotes.some((q) => LIMIT_PER_RE[lim.per!]!.test(q))) l3.push("limit_window_not_in_quote");
          if (lim.scope && !wordsInQuotes(lim.scope, quotes)) l3.push("limit_scope_not_in_quote");
          if (lim.tier && !wordsInQuotes(lim.tier, quotes)) l3.push("limit_tier_not_in_quote");
        }
        for (const d of [c.policy?.publishedAt, c.policy?.effectiveAt]) {
          if (!d) continue;
          const dk = extractMaterialNumbers(d).find((k) => k.startsWith("date:"));
          if (!dk) l3.push("date_unparseable");
          else if (!allowed.has(dk)) l3.push("date_not_in_quote");
        }
      }
    } else if (c.policy?.publishedAt || c.policy?.effectiveAt) l3.push("policy_dates_require_source");
    if (l3.length) { reject(3, l3, c); continue; }

    // ---- layer 4: observation support (existence, kind, topic, gate limits, code-rendered text) ----
    const l4: string[] = [];
    for (const e of obsEv) {
      const o = ctx.observations.get(e.observationId);
      if (!o) { l4.push(`unknown_observation_id:${e.observationId}`); continue; }
      if (e.about !== o.kind) l4.push("observation_kind_mismatch");
      const rendered = renderObservationText(o, e.relation);
      if (rendered === null) l4.push("invalid_relation");
      else if (rendered !== c.text) l4.push("text_not_code_rendered");
      if (o.recordedBy === "code") {
        if (c.gate) l4.push("observation_cannot_establish_gate");
        else if (c.topic !== "probe_result") l4.push("observation_topic_mismatch");
      } else {
        if (!["human_step", "gate", "test_access", "registration_path"].includes(c.topic)) l4.push("observation_topic_mismatch");
        if (!c.support) l4.push("human_claim_requires_support");
        if (c.gate) {
          if (!HUMAN_GATE_KINDS.has(c.gate.kind)) l4.push("observation_cannot_establish_gate");
          if (c.gate.route !== "own_test" || !(c.observedScope ?? "").startsWith("observed_testing")) l4.push("human_observation_scope_exceeded");
        }
      }
    }
    if (l4.length) { reject(4, [...new Set(l4)], c); continue; }

    const id = claimId(c);
    if (seen.has(id)) { reject(1, ["duplicate_claim"], c); continue; }
    seen.add(id);
    // evidence that runs across a section heading joins two contexts: it counts only once the support check agrees
    const crossing = srcEv.some((e, i) => quoteCrossesHeading(infos[i]!.text, e.quote));
    const critical = c.topic !== "unknown_gap" && (isCritical({ gate: c.gate, text: c.text, quotes: srcEv.map((e) => e.quote) }) || DECISION_COMPONENTS.has(c.component ?? "") || crossing); // a gap asserts nothing
    // observation text is rendered by code from the record (layer 4); with no decision input or field credit there is
    // nothing further for a model to judge
    const codeOnly = obsEv.length > 0 && !c.gate && (obsEv.every((e) => ctx.observations.get(e.observationId)?.recordedBy === "code") || !c.component);
    // identity components verified by Phase 2A's deterministic retrieval + brand match are code-verified, not AI-judged
    const codeVerifiedIdentity = c.topic === "identity" && c.origin === "phase2a_finding" && !c.gate;
    const semantic: Claim["validation"]["layers"]["semantic"] = c.topic === "unknown_gap" || codeOnly || codeVerifiedIdentity ? "n/a" : "not_run";
    claims.push({
      id, key: c.key, field: c.field, topic: c.topic, text: c.text, label,
      evidence: c.evidence.map((e) => (e.kind === "source" ? { ...e, retrievedAt: ctx.sources.get(e.sourceId)!.retrievedAt } : e)),
      ...(c.gate ? { gate: c.gate } : {}),
      ...(c.limit ? { limit: c.limit } : {}),
      ...(c.component ? { component: c.component, componentStatus: c.componentStatus ?? "satisfied" } : {}),
      ...(c.conditions ? { conditions: c.conditions } : {}),
      policy: { status: c.policy?.status ?? "current", ...(c.policy?.publishedAt ? { publishedAt: c.policy.publishedAt } : {}), ...(c.policy?.effectiveAt ? { effectiveAt: c.policy.effectiveAt } : {}), ...(c.policy?.supersededByKey ? { supersededBy: c.policy.supersededByKey } : {}) },
      ...(c.gap ? { gap: c.gap } : {}),
      critical,
      ...(c.reviewed ? { reviewed: true } : {}),
      ...(c.support ? { support: c.support } : {}),
      ...(c.observedScope ? { observedScope: c.observedScope } : {}),
      provenance: { origin: c.origin, ...(c.findingId ? { findingId: c.findingId } : {}) },
      validation: {
        layers: { schema: "pass", source: srcEv.length ? "pass" : "n/a", quote_numeric: srcEv.length ? "pass" : "n/a", observation: obsEv.length ? "pass" : "n/a", semantic },
        outcome: critical && semantic === "not_run" ? "unvalidated" : "validated",
        reasons: [],
      },
    });
  }
  return { claims, rejected };
}
