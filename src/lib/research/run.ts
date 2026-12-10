// Research orchestrator: input gate -> identity -> concurrent stage 1 -> dependent probes -> assessment (after probes
// settle) -> bounded gap rounds -> one typed packet. Every branch goes through the shared RunGovernor.
import { LimitError, RunGovernor } from "../net/governor.ts";
import type { LaneRules } from "../net/policy.ts";
import type { TransportDeps } from "../net/transport.ts";
import { replyDiagnostics, type LlmPort, type ReplyDiagnostics } from "../claude/port.ts";
import { SourceStore } from "../sources/store.ts";
import { classifySource, isSharedPlatformHost } from "../sources/classify.ts";
import { designatedDocHosts } from "../sources/designation.ts";
import { lookupComposio, type ComposioLookup, type ComposioOptions } from "../composio/metadata.ts";
import { advertisedCandidates, documentedCandidates, standardOriginCandidates } from "../probes/derive.ts";
import { reconfirmObservations, runProbe, selectProbes } from "../probes/run.ts";
import { istTimestamp, redact } from "../evidence/sanitize.ts";
import { assessFields, baseFields, mergeField } from "./assess.ts";
import { coveredTopics, crawlOfficial, discoverAgentReadable, finalizeDiscovery, isShell, makeRecovery, nativeFetchLeads, officialRecords, searchOfficial, topicRequested, type RunState } from "./discovery.ts";
import type { ReaderOptions } from "../sources/reader.ts";
import { reservationUsd } from "../claude/budgetGuard.ts";
import { MODEL } from "../claude/model.ts";
import { EventSink, type ActivityEvent } from "./events.ts";
import { resolveIdentity, scopeOf } from "./identity.ts";
import { normalizeInput } from "./input.ts";
import { defaultLimits, type RunLimits } from "./limits.ts";
import { type Diagnostics, FIELD_IDS, FIELD_SPECS, type FieldAssessment, type FieldId, type Identity, type ProbeCandidate, type ProbeObservation, type ResearchPacket } from "./types.ts";

type Section<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] };
export interface ResearchOptions {
  /** A port, or a factory that receives the run governor (used to bind the governed paid client). */
  llm: LlmPort | ((gov: RunGovernor) => LlmPort);
  limits?: Section<RunLimits>;
  signal?: AbortSignal;
  http?: { rules?: LaneRules; deps?: TransportDeps };
  composio?: ComposioOptions;
  /** Rendering reader for official pages that arrive as empty shells (off unless given; production composes it). */
  reader?: ReaderOptions;
  /**
   * Research-clock time by which research must end so the evidence stage keeps its worst-case time (normalization and
   * support-check timeouts) before the request cutoff. Web runs pass it; otherwise the hard limit minus a margin.
   */
  protectEndMs?: number;
  /** The run's spend guard: money a new search call could still reserve (web runs pass it). */
  remainingUsd?: (o: { search?: boolean }) => number;
  onEvent?: (e: ActivityEvent) => void;
  secrets?: string[];
  runId?: string;
}

function mergeLimits(over: Section<RunLimits> | undefined): RunLimits {
  const base = defaultLimits() as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(over ?? {})) {
    base[k] = v && typeof v === "object" && typeof base[k] === "object" ? { ...(base[k] as object), ...v } : v;
  }
  return base as unknown as RunLimits;
}

const PRIORITY: FieldId[] = ["production", "capabilities", "cost", "time", "testing", "registration", "authentication", "human_handover"];
const QUERY: Partial<Record<FieldId, string>> = {
  production: "OAuth app production eligibility and app review, direct installation or sharing with external organizations, private or unlisted distribution versus marketplace listing, customer administrator approval and app restrictions, verification requirements, security assessment, user or connection caps, required paid plans",
  capabilities: "OAuth scopes and permissions list for the API, and requesting additional API access levels or capability permissions (such as write or upload access), the plan or account tier that changes them, and how long that approval takes",
  cost: "API pricing, fees, developer program or registration cost",
  time: "app review or approval time and waiting period",
  testing: "OAuth app development or test mode, testing with the developer's own account, test users, personal access tokens versus OAuth apps, limits before approval",
  registration: "how to register or create an OAuth application in the developer console",
  authentication: "API authentication methods, OAuth 2.0 flows, PKCE, access and refresh token lifetimes",
  human_handover: "developer account sign-in and identity requirements for creating an app",
};
const POLICY_TOPIC = "developer changelog and policy changes with effective dates";
/** The one stage-1 search: how an app reaches other people's accounts is asked as directly as how it is registered. */
const DISCOVERY_TOPIC = [
  "OAuth authentication and registering an application",
  "scopes and permissions",
  "testing with the developer's own or test accounts, and personal access tokens versus OAuth apps",
  "requesting additional API access levels or capability permissions (such as write or upload access), any plan or account tier that changes them, and how long that approval takes",
  "installing and distributing apps to external customers",
  "direct or unlisted distribution versus marketplace publication",
  "app review and verification, and customer administrator approval",
  "rate limits, access and refresh token lifetimes, pricing, policy changes and changelog",
].join("; ");
/** Conservative reservations (GPT-6.2 Sol, owner pricing) for what the targeted search needs room for. */
const SEARCH_RESERVE_USD = reservationUsd({ model: MODEL, promptTokens: 2_000, maxTokens: 4_600, searchUses: 3, fetchUses: 0, maxContentTokens: 0 });
const PROBE_SELECTION_RESERVE_USD = reservationUsd({ model: MODEL, promptTokens: 4_000, maxTokens: 4_800, searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
const ASSESSMENT_RESERVE_USD = reservationUsd({ model: MODEL, promptTokens: 40_000, maxTokens: 10_000, searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
/** A targeted search fetches at most 6 pages plus a crawl of 6; probes keep their own headroom. */
const TARGETED_HTTP = 12;
const PROBE_HTTP_HEADROOM = 6;
const PROBE_SLOTS = 1; // three crowded out a Todoist approval page in a live run
/** Documentation hosts outside the verified domain that the provider may designate in one run. */
const MAX_DESIGNATED_HOSTS = 2;
const SPEC_TOPIC = "the published OpenAPI specification or official documentation source of the API";
const CONSEQUENTIAL = new Set<FieldId>(["production", "capabilities", "managed_oauth", "cost", "time"]);
/** A setup field whose assessment was cut off can hide a requirement, so it is researched first. */
const SETUP_FIELDS: FieldId[] = ["testing", "registration", "production"];
/** No current registration path (or documented unavailability) is established yet. Says nothing about testing or launch. */
export function registrationPathMissing(fields: ReadonlyMap<FieldId, FieldAssessment>): boolean {
  const f = fields.get("registration");
  if (f?.status === "supported") return false;
  const c = f?.components.find((x) => x.id === "registration_path");
  return c?.status !== "satisfied" && c?.status !== "not_applicable";
}
/**
 * The fields a gap round researches (at most 3). In the FIRST gap round a missing registration path takes a slot right
 * after cut-off setup fields: how to create credentials is the first thing a developer needs, and the usual order would
 * leave it behind launch questions every time. Later rounds keep the usual order, so cost, time and testing are reached.
 */
export function roundTargets(fields: ReadonlyMap<FieldId, FieldAssessment>, opts: { round?: number } = {}): FieldId[] {
  const cut = SETUP_FIELDS.filter((f) => fields.get(f)?.gap?.reason.startsWith("assessment_unavailable"));
  const registration: FieldId[] = opts.round === 1 && registrationPathMissing(fields) ? ["registration"] : [];
  return [...new Set([...cut, ...registration, ...PRIORITY.filter((f) => fields.get(f)?.status !== "supported")])].slice(0, 3);
}
/** Fields whose first gap round may run past the intended target (never past the evidence reserve or hard limit). */
const FIRST_ROUND_FIELDS = new Set<FieldId>(["registration", "testing", "production", "capabilities"]);
const HARD_MARGIN_MS = 5_000;
/**
 * Whether gap round n may start (owner decision 2026-12-10). A first round that researches a consequential question
 * may start past the intended target if its projected end still leaves the evidence stage its worst-case time
 * (`protectEndMs`) and stays before the hard limit with a margin. Every other round keeps the intended target.
 */
export function roundStart(a: { n: number; targets: readonly FieldId[]; elapsedMs: number; estMs: number; targetMs: number; hardMs: number; protectEndMs?: number }): { start: true } | { start: false; reason: string } {
  const end = a.elapsedMs + a.estMs;
  if (a.n === 1 && a.targets.some((t) => FIRST_ROUND_FIELDS.has(t))) {
    return end <= Math.min(a.hardMs - HARD_MARGIN_MS, a.protectEndMs ?? Number.POSITIVE_INFINITY) ? { start: true } : { start: false, reason: "projected_past_evidence_reserve" };
  }
  return end <= a.targetMs ? { start: true } : { start: false, reason: "projected_past_intended_target" };
}
/** Open questions a targeted search may ask for, by crawl topic, when stage 1 retained no readable page on them. */
const TARGETED_TOPICS: Record<string, string> = {
  registration: "how to register or create an OAuth application and obtain its credentials in the developer console",
  auth: "testing with the developer's own account, personal access tokens versus OAuth apps, and access and refresh token lifetimes",
  review: "requesting additional API access or capability permissions (such as write or upload access), app review or approval, the plan or account tier that changes them, and how long approval takes",
  distribution: "installing or sharing apps with external customers, and private or unlisted apps versus marketplace listing",
};
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]! : 0);

export async function runResearch(raw: string, opts: ResearchOptions): Promise<ResearchPacket> {
  const startedAt = new Date();
  const runId = opts.runId ?? `run-${startedAt.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const limits = mergeLimits(opts.limits);
  const secrets = opts.secrets ?? [];
  const gov = new RunGovernor(limits, { signal: opts.signal, rules: opts.http?.rules, deps: opts.http?.deps });
  const events = new EventSink({ secrets, onEvent: opts.onEvent });
  const baseLlm = typeof opts.llm === "function" ? opts.llm(gov) : opts.llm;
  const callMs: number[] = [];
  const msBy = new Map<string, number[]>();
  const measured = (purpose: string, fallback: number) => { const xs = msBy.get(purpose); return xs?.length ? median(xs) : fallback; };
  // Per-run model limits are enforced HERE for any port (defense in depth with the governed client and spend guard);
  // the packet's Claude metrics come from the replies themselves, never from the port's own bookkeeping.
  const cc = { calls: 0, searches: 0, nativeFetches: 0, inputTokens: 0, outputTokens: 0, estimatedUsd: 0, refused: 0, replies: [] as Array<ReplyDiagnostics & { purpose: string }> };
  const llm: LlmPort = {
    call: async (c) => {
      const L = limits.claude;
      const wantSearch = c.webSearch ? Math.min(c.webSearch.maxUses, L.maxSearchesPerCall) : 0;
      const wantFetch = c.nativeFetch ? Math.min(c.nativeFetch.maxUses, L.maxNativeFetches) : 0;
      const cap = cc.calls >= L.maxCalls ? "llm_calls" : cc.searches + wantSearch > L.maxSearches ? "llm_searches" : cc.nativeFetches + wantFetch > L.maxNativeFetches ? "llm_native_fetches" : null;
      if (cap) {
        cc.refused++;
        events.emit("limit_reached", `Limit reached: ${cap}`, { limit: cap });
        return { ok: false, text: "", searchResultUrls: [], citedUrls: [], refused: cap, usage: { inputTokens: 0, outputTokens: 0, searches: 0, fetches: 0 }, usd: 0, elapsedMs: 0 };
      }
      cc.calls++;
      const r = await baseLlm.call(c);
      if (r.refused) { cc.refused++; cc.calls--; }
      cc.inputTokens += r.usage.inputTokens; cc.outputTokens += r.usage.outputTokens; cc.searches += r.usage.searches; cc.nativeFetches += r.usage.fetches; cc.estimatedUsd += r.usd;
      // the reply's own diagnostics (never text) are kept in the model metrics; bounded, no activity event
      const diag = replyDiagnostics(r);
      if (diag && cc.replies.length < 24) cc.replies.push({ purpose: c.purpose.slice(0, 60), ...diag });
      if (r.ok) { callMs.push(r.elapsedMs); (msBy.get(c.purpose) ?? msBy.set(c.purpose, []).get(c.purpose)!).push(r.elapsedMs); }
      return r;
    },
  };
  const store = new SourceStore({
    // the per-host limit is unchanged; documentation may not use the last slots, which the setup probes need
    fetcher: (url, o) => gov.fetch(url, { kind: "docs", reserve: Math.min(PROBE_SLOTS, Math.floor(limits.http.maxPerHost / 4)), timeoutMs: o.timeoutMs, maxBytes: o.maxBytes, headers: o.headers }),
    maxSources: limits.text.maxSources, maxTotalChars: limits.text.maxCharsTotal, maxTextBytes: limits.text.maxCharsPerSource, restrictedHosts: ["composio.dev"],
    recover: (d) => recovery(d),
  });
  const emptyIdentity = (status: Identity["status"], reason: string): Identity => ({ status, input: { raw: redact(raw, secrets).slice(0, 200), kind: null }, officialHosts: [], officialApexes: [], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [], reason });
  const diagnostics: Diagnostics = { citationIssues: [], citationIssuesClipped: 0, discovery: [] };
  const state: RunState = { gov, store, llm, events, secrets, identity: emptyIdentity("unresolved", "not_started"), leads: [], failures: [], skipped: [], agentReadable: [], diagnostics, ...(opts.reader ? { reader: opts.reader } : {}), ...(opts.protectEndMs !== undefined ? { protectEndMs: opts.protectEndMs } : {}) };
  const recovery = makeRecovery(state);
  let lastCrawlMs = 5_000;
  const assessedIds = new Set<string>();
  const observations: ProbeObservation[] = [];
  const rounds: ResearchPacket["rounds"] = [];
  let composio: ComposioLookup = { status: "skipped", reason: "not_reached" };
  let fields = new Map<FieldId, FieldAssessment>();
  let obsN = 0;
  let abortedAnnounced = false;
  let identityStatus: "ok" | "rejected" | "unresolved" | "ambiguous" = "ok";
  const fail = (stage: string, e: unknown) => {
    const code = e instanceof LimitError ? `limit_${e.code}` : (e as { reason?: string }).reason ?? "error";
    state.failures.push({ stage, code, message: redact(String((e as Error)?.message ?? e), secrets).slice(0, 200) });
    events.emit("failure", `${stage} failed (${code})`, { stage, code });
    if (e instanceof LimitError) events.emit("limit_reached", `Limit reached: ${e.code}`, { limit: e.code });
  };
  const announceAbort = () => {
    const r = gov.abortReason();
    if (r && !abortedAnnounced) { abortedAnnounced = true; events.emit(r === "deadline" ? "deadline" : "cancelled", r === "deadline" ? `The run reached its hard deadline (${limits.deadlineHardMs} ms); returning what was gathered` : "The run was cancelled; returning what was gathered"); }
    return r;
  };

  const runCandidate = async (cand: ProbeCandidate, purpose: string, selectedBy: string): Promise<void> => {
    if (gov.abortReason()) return;
    events.emit("probe_selected", `${selectedBy}: ${purpose}`, { probe: cand.id, kind: cand.kind, basis: cand.basis, target: safeUrl(cand.url) });
    const obs = await runProbe(cand, { gov, secrets, officialTexts: officialRecords(state).map((r) => r.text), obsId: `O-${++obsN}` });
    observations.push(obs);
    events.emit("probe_observed", `${obs.kind} probe ${safeUrl(cand.url)} -> ${obs.status}${obs.issuerStatus !== "not_applicable" ? ` (issuer ${obs.issuerStatus})` : ""}`, { observation: obs.id, status: String(obs.status) });
    if (String(obs.status).includes("limit_")) events.emit("limit_reached", `Limit reached during probe ${obs.id}`, { limit: String(obs.status) });
  };
  const ranUrls = () => new Set(observations.map((o) => o.target.replace(/\?.*$/, "")));
  /** Documentation the provider itself redirects to on another host becomes official under that path (designation.ts). */
  const designate = () => {
    const id = state.identity;
    const already = new Set(id.officialPathPrefixes.filter((p) => !isSharedPlatformHost(p.host)).map((p) => p.host));
    const room = Math.max(0, MAX_DESIGNATED_HOSTS - already.size);
    const found = designatedDocHosts(store.all(), scopeOf(id)).filter((d) => !already.has(d.host)).slice(0, room);
    for (const d of found) {
      for (const prefix of d.prefixes) id.officialPathPrefixes.push({ host: d.host, prefix });
      id.assumptions.push(`Documentation under ${d.prefixes.map((p) => `${d.host}${p === "/" ? "" : p}`).join(", ")} is treated as official: the provider's own documentation addresses ${d.via.slice(0, 2).join(" and ")} redirect there.`);
      events.emit("docs_host_designated", `Documentation on ${d.host} is treated as official: ${d.via.length} of the provider's own documentation addresses redirect there`, { host: d.host, via: d.via.length });
    }
    if (found.length) store.setScope(scopeOf(id));
  };

  try {
    events.emit("run_started", "Research run started", { input_kind: "pending" });
    // ---- 1. input gate ----
    const norm = normalizeInput(raw, gov.rules);
    if (!norm.ok) {
      identityStatus = "rejected";
      state.identity = emptyIdentity("rejected", norm.reason);
      events.emit("input_rejected", `Input rejected: ${norm.reason}`, { reason: norm.reason });
    } else {
      // ---- 2. identity ----
      try { state.identity = await resolveIdentity(norm, redact(raw, secrets), state); } catch (e) { fail("identity", e); state.identity = emptyIdentity("unresolved", "identity_error"); }
      if (state.identity.status !== "resolved") identityStatus = state.identity.status === "ambiguous" ? "ambiguous" : "unresolved";
    }
    if (identityStatus === "ok" && !announceAbort()) {
      store.setScope(scopeOf(state.identity));
      const id = state.identity;
      const origins = [...new Set(id.officialHosts.slice(0, 2).map((h) => new URL(id.homepageUrl!).protocol + "//" + h + (new URL(id.homepageUrl!).port && h === new URL(id.homepageUrl!).hostname ? ":" + new URL(id.homepageUrl!).port : "")))];
      // ---- 3. stage 1: independent branches start together ----
      const t0 = { http: gov.counters().http.total, calls: cc.calls };
      const branch = async (name: string, purpose: string, fn: () => Promise<string>) => {
        events.emit("lookup_started", `${name}: ${purpose}`, { branch: name });
        try { events.emit("lookup_finished", `${name}: ${await fn()}`, { branch: name }); } catch (e) { fail(name, e); }
      };
      const tasks: Array<Promise<void>> = [];
      if (limits.composio.enabled || opts.composio?.enabled) {
        tasks.push(branch("composio", "read-only toolkit lookup (derived facts only, nothing stored)", async () => { composio = await lookupComposio(id, gov, { ...opts.composio!, enabled: true }); return `${composio.status}: ${composio.reason}`; }));
      } else {
        composio = await lookupComposio(id, gov, { enabled: false });
        events.emit("lookup_skipped", `composio: skipped (${composio.reason})`, { branch: "composio" });
      }
      tasks.push(branch("standards-discovery", "RFC 8414 / OIDC metadata at verified official origins (candidate origins, not assumed issuers)", async () => {
        const cands = standardOriginCandidates(origins).slice(0, 4);
        await Promise.all(cands.map((c) => runCandidate(c, c.purpose, "selected by code (standards set)")));
        return `${cands.length} standards probes completed`;
      }));
      tasks.push(branch("agent-readable-docs", "llms.txt and auth.md on official hosts (read as untrusted text)", async () => { await discoverAgentReadable(state); return `${state.agentReadable.filter((a) => a.found).length}/${state.agentReadable.length} found`; }));
      tasks.push(branch("official-sources", "native search restricted to official domains plus depth-1 documentation links", async () => {
        // stage 1 is often the only retrieval a run gets (a gap round must fit the time target), and nothing has established a
        // registration path yet: its best page leads the search and the first crawl, within the existing slots
        const [s, c] = await Promise.all([searchOfficial(state, DISCOVERY_TOPIC, "discovery", { lead: "registration" }), crawlOfficial(state, "crawl", { lead: "registration", minScore: 1 })]);
        return `${s.retrieved + c.retrieved} official pages retained`;
      }));
      await Promise.allSettled(tasks);
      // pages that search found are only now available: follow their links before probing and assessing
      const crawlStart = gov.elapsedMs();
      if (!gov.abortReason()) await crawlOfficial(state, "crawl-after-search", { minScore: 1, ...(topicRequested(state, "registration") ? {} : { lead: "registration" }) });
      lastCrawlMs = gov.elapsedMs() - crawlStart;
      designate();
      // ---- 3b. one targeted search for consequential questions stage 1 left without a READABLE page, run alongside
      // the probe stage so its pages reach the first assessment. Only if time, money, calls, searches and HTTP allow.
      const targeted = (async () => { try {
        const missing = Object.keys(TARGETED_TOPICS).filter((t) => !coveredTopics(state).has(t));
        const record = (status: "ran" | "skipped", reason?: string) => { diagnostics.targetedSearch = { status, ...(reason ? { reason } : {}), topics: missing }; if (reason) { state.skipped.push({ operation: "targeted search", reason }); events.emit("round_skipped", `Targeted search skipped: ${reason}`, { reason }); } };
        if (missing.length === 0) return record("skipped", "nothing_missing");
        const searchMs = measured("official_discovery", 15_000), assessMs = measured("field_assessment", 35_000);
        if (gov.abortReason() || gov.elapsedMs() + searchMs + lastCrawlMs + assessMs > Math.min(limits.deadlineTargetMs, opts.protectEndMs ?? Number.POSITIVE_INFINITY)) return record("skipped", "time");
        if (cc.calls + 3 > limits.claude.maxCalls || cc.searches + 3 > limits.claude.maxSearches) return record("skipped", "calls_or_searches");
        const moneyLeft = Math.min(limits.cost.perRunUsd - cc.estimatedUsd, opts.remainingUsd ? opts.remainingUsd({ search: true }) : Number.POSITIVE_INFINITY);
        if (moneyLeft < SEARCH_RESERVE_USD + PROBE_SELECTION_RESERVE_USD + ASSESSMENT_RESERVE_USD) return record("skipped", "research_budget");
        const readerLeft = state.reader?.enabled ? Math.max(0, (state.reader.maxReads ?? 4) - (state.readerReads ?? 0)) : 0;
        if (limits.http.maxRequests - gov.counters().http.total < TARGETED_HTTP + PROBE_HTTP_HEADROOM + readerLeft) return record("skipped", "http_requests");
        record("ran");
        events.emit("round_started", `Targeted search for questions without a readable official page: ${missing.join(", ")}`, { round: 0, fields: missing.join(",") });
        // an official page that could not be read in full: the same search also asks for its published source
        const unreadNow = store.all().some((x) => x.classification.class === "official" && x.httpStatus === 200 && (isShell(x) || x.truncated));
        await searchOfficial(state, [...missing.map((t) => TARGETED_TOPICS[t]), ...(unreadNow ? [SPEC_TOPIC] : [])].join("; "), "targeted", missing.includes("registration") ? { lead: "registration" } : {});
        if (!gov.abortReason()) await crawlOfficial(state, "targeted-crawl", { minScore: 1 });
      } catch (e) {
        // never an unhandled rejection: the first assessment still runs on what stage 1 retained
        state.failures.push({ stage: "targeted_search", code: "error", message: e instanceof Error ? e.message.slice(0, 200) : "error" });
        if (diagnostics.targetedSearch?.status === "ran") diagnostics.targetedSearch = { ...diagnostics.targetedSearch, reason: "error" };
      } })();
      reconfirmObservations(observations, officialRecords(state).map((r) => r.text));
      const ownHost = (u: URL) => classifySource(u, scopeOf(state.identity)).class === "official";
      // ---- 4. stage 2: dependent probes (the model selects from a code-built catalog) ----
      if (!announceAbort()) {
        const texts = officialRecords(state).map((r) => ({ id: r.id, text: r.text }));
        const adv = advertisedCandidates(observations);
        for (const s of adv.skipped) { state.skipped.push(s); events.emit("probe_skipped", `${s.operation}: ${s.reason}`, { reason: s.reason }); }
        const already = ranUrls();
        const offered = [...documentedCandidates(texts, { rules: gov.rules, ownHost }), ...adv.candidates].filter((c) => !already.has(c.url.replace(/\?.*$/, "")));
        const room = Math.max(0, limits.probes.maxProbes - observations.length);
        if (offered.length > 0 && room > 0) {
          const sel = await selectProbes(offered, llm, { maxProbes: room, maxPerHost: limits.probes.maxPerHost });
          const chosen = new Set(sel.selected.map((s) => s.candidate.id));
          for (const c of offered) if (!chosen.has(c.id)) { state.skipped.push({ operation: `${c.kind} ${safeUrl(c.url)}`, reason: "not_selected_or_capped" }); events.emit("probe_skipped", `${c.kind} ${safeUrl(c.url)} not run (not selected or capped)`, { probe: c.id }); }
          await Promise.all([...sel.selected.map((s) => runCandidate(s.candidate, s.purpose, sel.source === "model" ? "selected by the model from the offered catalog" : "selected by code (fallback order)")), nativeFetchLeads(state)]);
        } else if (offered.length === 0) {
          state.skipped.push({ operation: "documented probes", reason: "no_documented_endpoint" });
          events.emit("probe_skipped", "No documented OAuth endpoint, console or discovery URL was found in the retained official text; nothing was guessed", { reason: "no_documented_endpoint" });
          await nativeFetchLeads(state);
        }
        reconfirmObservations(observations, officialRecords(state).map((r) => r.text));
      }
      await targeted;
      designate();
      // ---- 5. assessment: only after probes have settled ----
      const assess = async (ids: FieldId[], first: boolean, round: number) => {
        const official = packetSources(store);
        const base = first ? baseFields(state.identity, composio, official.filter((s) => s.classification.class === "official")) : [];
        const a = await assessFields({ identity: state.identity, sources: official, observations, fields: ids }, llm);
        // what this call was shown (ids and counts only), so a later audit can tell "not shown" from "not extracted"
        if (a.selection && (diagnostics.assessments ??= []).length < 6) {
          diagnostics.assessments.push({ round, considered: a.selection.considered, chosen: a.selection.chosen.slice(0, 12), excluded: a.selection.excluded.slice(0, 30) });
          for (const c of a.selection.chosen) assessedIds.add(c.id);
        }
        if (!a.llmOk) { state.failures.push({ stage: "assessment", code: "assessment_unavailable", message: "the assessment call did not complete" }); events.emit("failure", "Field assessment did not complete; affected fields stay unresolved", { stage: "assessment" }); }
        for (const i of a.citationIssues ?? []) {
          events.emit("citation_rejected", `${FIELD_SPECS[i.field].title}: a cited passage could not be matched to the text shown (${i.reason})`, { field: i.field, reason: i.reason });
          // kept for the stored diagnostics with the round it happened in (bounded; the clipped count is kept too)
          if (diagnostics.citationIssues.length < 24) diagnostics.citationIssues.push({ round, ...i, id: i.id.slice(0, 60) });
          else diagnostics.citationIssuesClipped++;
        }
        for (const f of [...base, ...a.fields]) {
          const prev = fields.get(f.field);
          fields.set(f.field, prev ? mergeField(prev, f) : f);
          events.emit("field_assessed", `Preliminary assessment of ${f.title}: ${fields.get(f.field)!.status} (${fields.get(f.field)!.components.filter((c) => c.status !== "missing").length}/${f.components.length} components)`, { field: f.field, status: fields.get(f.field)!.status });
        }
        const idf = fields.get("application_identity");
        if (idf && state.identity.apiProduct) state.identity.apiProduct.verified = idf.components.find((c) => c.id === "api_product")?.status === "satisfied";
      };
      if (!announceAbort()) {
        await assess([...FIELD_IDS], true, 0);
        rounds.push({ round: 0, kind: "initial", fields: [...FIELD_IDS], status: "completed", httpRequests: gov.counters().http.total - t0.http, claudeCalls: cc.calls - t0.calls, durationMs: gov.elapsedMs() });
        // ---- 6. gap rounds: 1 targeted + at most 2 further, only for consequential gaps ----
        const maxRounds = limits.rounds.targeted + limits.rounds.gap;
        for (let n = 1; n <= maxRounds; n++) {
          if (announceAbort()) break;
          const targets = roundTargets(fields, { round: n });
          if (targets.length === 0) break; // adequate: stop early
          const kind = n === 1 ? "targeted" : "gap";
          // a round is a search, a crawl and an assessment: estimated from this run's own measured durations
          const est = measured("official_discovery", 15_000) + lastCrawlMs + measured("field_assessment", 40_000) + 5_000;
          const skip = (reason: string) => { rounds.push({ round: n, kind, fields: targets, status: "skipped", reason, httpRequests: 0, claudeCalls: 0, durationMs: 0 }); events.emit("round_skipped", `Round ${n} skipped: ${reason}`, { round: n, reason }); };
          const go = roundStart({ n, targets, elapsedMs: gov.elapsedMs(), estMs: est, targetMs: limits.deadlineTargetMs, hardMs: limits.deadlineHardMs, ...(opts.protectEndMs !== undefined ? { protectEndMs: opts.protectEndMs } : {}) });
          if (gov.abortReason()) break;
          if (!go.start) { skip(go.reason); break; }
          if (cc.calls + 2 > limits.claude.maxCalls || cc.searches + 1 > limits.claude.maxSearches) { skip("limit_reached:claude"); events.emit("limit_reached", "Limit reached: claude calls or searches", { limit: "claude" }); break; }
          const r0 = { http: gov.counters().http.total, calls: cc.calls, t: gov.elapsedMs() };
          events.emit("round_started", `Round ${n} (${kind}): researching ${targets.join(", ")}`, { round: n, fields: targets.join(",") });
          // an official reference that could not be read in full: ask the same search for its published source
          const unread = store.all().some((r) => r.classification.class === "official" && r.httpStatus === 200 && (isShell(r) || r.truncated));
          const topics = [...targets.map((t) => QUERY[t]).filter(Boolean), ...(targets.some((t) => ["production", "time", "cost"].includes(t)) ? [POLICY_TOPIC] : []), ...(unread ? [SPEC_TOPIC] : [])].join("; ");
          await searchOfficial(state, topics, `round-${n}`, targets.includes("registration") && registrationPathMissing(fields) ? { lead: "registration" } : {});
          // the round looks first where its missing fields are usually answered; while consequential evidence is missing,
          // one held-back copy (HTML or Markdown) of a page already read may fill a slot nothing else took
          await crawlOfficial(state, `round-${n}-crawl`, { focus: targets, recover: targets.some((t) => CONSEQUENTIAL.has(t)), ...(targets.includes("registration") && registrationPathMissing(fields) ? { lead: "registration" } : {}) });
          designate();
          const fresh = [...documentedCandidates(officialRecords(state).map((r) => ({ id: r.id, text: r.text })), { rules: gov.rules, ownHost }), ...advertisedCandidates(observations).candidates].filter((c) => !ranUrls().has(c.url.replace(/\?.*$/, ""))).slice(0, Math.max(0, limits.probes.maxProbes - observations.length));
          await Promise.all(fresh.slice(0, 3).map((c) => runCandidate(c, c.purpose, "selected by code (new documented endpoint)")));
          reconfirmObservations(observations, officialRecords(state).map((r) => r.text));
          if (gov.abortReason()) { announceAbort(); break; }
          await assess(targets, false, n);
          rounds.push({ round: n, kind, fields: targets, status: "completed", httpRequests: gov.counters().http.total - r0.http, claudeCalls: cc.calls - r0.calls, durationMs: gov.elapsedMs() - r0.t });
          events.emit("round_finished", `Round ${n} finished`, { round: n });
        }
      }
    }
  } catch (e) {
    fail("run", e);
  }
  announceAbort();

  // ---- 7. finish: always ten explicit fields ----
  const aborted = gov.abortReason();
  const idStatus = state.identity.status;
  const finalFields: FieldAssessment[] = FIELD_IDS.map((f) => fields.get(f) ?? unassessed(f, identityStatus !== "ok" ? "identity_not_established" : aborted ?? "not_assessed", identityStatus !== "ok" ? `No research was run because the application identity was ${idStatus}.` : "The run ended before this field was assessed."));
  for (const f of finalFields) if (f.status !== "supported") events.emit("gap_identified", `${f.title}: ${f.gap?.reason ?? "unresolved"}`, { field: f.field, reason: f.gap?.reason ?? "unresolved" });
  const sources = packetSources(store);
  for (const r of store.all()) if (r.httpStatus === 200 && isShell(r)) state.skipped.push({ operation: `retain ${safeUrl(r.finalUrl)}`, reason: "js_shell_or_empty_page_not_retained" });
  // each recorded page that became a source: retained as evidence or excluded (and why), and whether it was assessed
  finalizeDiscovery(diagnostics, new Set(sources.map((s) => s.id)), assessedIds, (id) => {
    const r = store.get(id);
    if (!r) return "not_stored";
    if (r.httpStatus !== 200) return `http_${r.httpStatus}`;
    if (isShell(r)) return "shell";
    return r.text.length === 0 ? "empty" : "not_retained";
  });
  const id = state.identity;
  const text = sources.filter((s) => s.classification.class === "official").map((s) => s.text.toLowerCase());
  id.oauthEvidence = observations.some((o) => o.metadata && String(o.status) === "200") || text.some((t) => t.includes("oauth")) ? "found" : sources.length > 1 ? "not_found" : "unknown";
  const status: ResearchPacket["status"] = identityStatus === "rejected" ? "rejected_input" : aborted === "cancelled" ? "cancelled" : aborted === "deadline" ? "deadline" : identityStatus === "ambiguous" ? "identity_ambiguous" : identityStatus === "unresolved" ? "identity_unresolved" : finalFields.every((f) => f.status === "supported") ? "complete" : "partial";
  events.emit("run_finished", `Run finished with status ${status}`, { status });
  const counters = gov.counters();
  const packet: ResearchPacket = {
    schemaVersion: 1, runId, status, provisional: true,
    startedAt: startedAt.toISOString(), startedAtIst: istTimestamp(startedAt), finishedAt: new Date().toISOString(),
    identity: id, sources, leads: state.leads, observations,
    structured: { composio, agentReadable: state.agentReadable },
    fields: finalFields,
    gaps: finalFields.filter((f) => f.status !== "supported").map((f) => ({ field: f.field, reason: f.gap?.reason ?? "unresolved", consequential: CONSEQUENTIAL.has(f.field), attempted: f.checked })),
    failures: state.failures, skipped: state.skipped, rounds,
    policy: finalFields.flatMap((f) => f.findings.filter((x) => (x.publishedAt || x.effectiveAt) && x.evidence.kind === "source").map((x) => ({ topic: x.text.slice(0, 120), ...(x.publishedAt ? { publishedAt: x.publishedAt } : {}), ...(x.effectiveAt ? { effectiveAt: x.effectiveAt } : {}), ...(x.appliesTo ? { appliesTo: x.appliesTo } : {}), sourceId: (x.evidence as { sourceId: string }).sourceId, quote: (x.evidence as { quote: string }).quote }))),
    metrics: {
      elapsedMs: gov.elapsedMs(),
      http: { ...counters.http, dedupHits: store.stats.dedupHits },
      claude: { ...cc },
      diagnostics,
      composioRequests: composio.status === "ok" || composio.status === "failed" ? 1 : 0,
      limits: { deadlineTargetMs: limits.deadlineTargetMs, deadlineHardMs: limits.deadlineHardMs, httpMaxRequests: limits.http.maxRequests, httpMaxPerHost: limits.http.maxPerHost, httpMaxConcurrent: limits.http.maxConcurrent, claudeMaxCalls: limits.claude.maxCalls, claudeMaxSearches: limits.claude.maxSearches, perRunUsd: limits.cost.perRunUsd, taskUsd: limits.cost.taskUsd, model: limits.claude.model },
    },
    events: events.events(),
  };
  gov.dispose();
  return packet;
}

function packetSources(store: SourceStore): ResearchPacket["sources"] {
  return store.all().filter((r) => r.httpStatus === 200 && r.text.length > 0 && !isShell(r)).map((r) => ({ ...r }));
}
function safeUrl(u: string): string { try { const x = new URL(u); return `${x.host}${x.pathname}`; } catch { return "invalid-url"; } }
function unassessed(field: FieldId, reason: string, detail: string): FieldAssessment {
  return { field, title: FIELD_SPECS[field].title, completionCondition: FIELD_SPECS[field].condition, status: "unresolved", provisional: true, checked: false, components: FIELD_SPECS[field].components.map((c) => ({ id: c.id, label: c.label, status: "missing" as const, findingIds: [] })), findings: [], gap: { reason, detail } };
}
void classifySource;
