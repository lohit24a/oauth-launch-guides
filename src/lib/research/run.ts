// Research orchestrator: input gate -> identity -> concurrent stage 1 -> dependent probes -> assessment (after probes
// settle) -> bounded gap rounds -> one typed packet. Every branch goes through the shared RunGovernor.
import { LimitError, RunGovernor } from "../net/governor.ts";
import type { LaneRules } from "../net/policy.ts";
import type { TransportDeps } from "../net/transport.ts";
import { replyDiagnostics, type LlmPort, type ReplyDiagnostics } from "../claude/port.ts";
import { SourceStore } from "../sources/store.ts";
import { classifySource, isSharedPlatformHost, normalizeHost } from "../sources/classify.ts";
import { designatedDocHosts } from "../sources/designation.ts";
import { developerHostsOf } from "../sources/devHost.ts";
import { lookupComposio, type ComposioLookup, type ComposioOptions } from "../composio/metadata.ts";
import { advertisedCandidates, documentedCandidates, standardOriginCandidates } from "../probes/derive.ts";
import { reconfirmObservations, runProbe, selectProbes } from "../probes/run.ts";
import { istTimestamp, redact } from "../evidence/sanitize.ts";
import { assessFields, baseFields, isDocumentation, LAUNCH_GROUP, mergeField, SETUP_GROUP } from "./assess.ts";
import { coveredTopics, crawlOfficial, discoverAgentReadable, discoverSitemaps, fetchPages, finalizeDiscovery, isShell, makeRecovery, officialRecords, searchOfficial, topicRequested, unreadCandidates, type RunState } from "./discovery.ts";
import { admit, NORMALIZATION_BATCH, researchDeadline, TYPICAL_MS, type Operation, type Room } from "./admission.ts";
import type { ReaderOptions } from "../sources/reader.ts";
import { reservationUsd } from "../claude/budgetGuard.ts";
import { MODEL } from "../claude/model.ts";
import { EventSink, type ActivityEvent } from "./events.ts";
import { resolveIdentity, scopeOf } from "./identity.ts";
import { WHO_RESEARCH, type Who } from "../guide/who.ts";
import { normalizeInput } from "./input.ts";
import { defaultLimits, type RunLimits } from "./limits.ts";
import { type Diagnostics, FIELD_IDS, FIELD_SPECS, type FieldAssessment, type FieldId, type Identity, type ProbeCandidate, type ProbeObservation, type ResearchPacket } from "./types.ts";

type Section<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] };
export interface ResearchOptions {
  /** A port, or a factory that receives the run governor (used to bind the governed paid client). */
  llm: LlmPort | ((gov: RunGovernor) => LlmPort);
  limits?: Section<RunLimits>;
  signal?: AbortSignal;
  /** Who will connect, if the person said: research looks for that case first and still records the rest. */
  who?: Who;
  http?: { rules?: LaneRules; deps?: TransportDeps };
  composio?: ComposioOptions;
  /** Rendering reader for official pages that arrive as empty shells (off unless given; production composes it). */
  reader?: ReaderOptions;
  /** Research-clock time of the whole request's cutoff, so optional work leaves the later stages their time. */
  cutoffMs?: number;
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
/** Stage 1 asks two narrow questions in parallel: how to build and test, and how to reach other people's accounts. */
const SETUP_SEARCH = [
  "OAuth authentication, authorization flows and registering an application to get client credentials",
  "redirect addresses, scopes and permissions",
  "testing with a sandbox, the developer's own or test accounts, and personal access tokens versus OAuth apps",
  "access and refresh token lifetimes",
].join("; ");
const LAUNCH_SEARCH = [
  "installing and distributing apps to external customers, direct or unlisted distribution versus marketplace publication",
  "app review, verification, certification, what must be submitted and how long approval takes",
  "customer administrator installation or approval",
  "requesting additional API access levels or capability permissions (such as write or upload access) and any plan or account tier that changes them",
  "rate limits, pricing, API terms and policy changes with effective dates",
].join("; ");
/** Conservative reservations (GPT-6.2 Sol, owner pricing) for what an optional step needs room for. */
const SEARCH_RESERVE_USD = reservationUsd({ model: MODEL, promptTokens: 2_000, maxTokens: 5_200, searchUses: 2, fetchUses: 0, maxContentTokens: 0 });
const ASSESSMENT_RESERVE_USD = reservationUsd({ model: MODEL, promptTokens: 40_000, maxTokens: 10_000, searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
const FOCUSED_RESERVE_USD = reservationUsd({ model: MODEL, promptTokens: 16_000, maxTokens: 10_000, searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
/** The fields a model assessment fills; identity and managed OAuth are decided by code. */
const ASSESSED_FIELDS: readonly FieldId[] = ["production", "testing", "registration", "authentication", "cost", "time", "human_handover", "capabilities"];
/** One of the two first-round assessment calls, and the smaller retry of what they did not reach. */
const GROUP_RESERVE_USD = reservationUsd({ model: MODEL, promptTokens: 30_000, maxTokens: 8_500, searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
const RETRY_RESERVE_USD = reservationUsd({ model: MODEL, promptTokens: 18_000, maxTokens: 7_500, searchUses: 0, fetchUses: 0, maxContentTokens: 0 });
const RETRY_SIZE = { sourceBudget: 30_000, maxTokens: 3_500, maxFindings: 12 } as const;
/** The fields worth asking for again when their call failed. */
const RETRIED: readonly FieldId[] = ["registration", "testing", "production", "capabilities", "cost", "time"];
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
  // a field with a requirement that could not be verified, or whose assessment was cut off, is researched first
  // (an open requirement leads one round; after that it no longer keeps drawing rounds to its field)
  const cut = SETUP_FIELDS.filter((f) => fields.get(f)?.gap?.reason.startsWith("assessment_unavailable") || ((opts.round ?? 1) <= 1 && fields.get(f)?.openItems?.length));
  const registration: FieldId[] = opts.round === 1 && registrationPathMissing(fields) ? ["registration"] : [];
  return [...new Set([...cut, ...registration, ...PRIORITY.filter((f) => fields.get(f)?.status !== "supported")])].slice(0, 3);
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
  /** A call that was cut off is no duration sample, but after one a full assessment is not assumed to be quick. */
  let slowAssessment = false;
  const assessmentMs = () => Math.max(measured("field_assessment", TYPICAL_MS.assessment), slowAssessment ? TYPICAL_MS.assessment : 0);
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
      // reserved before the call starts, so two concurrent calls cannot both take the last search or call
      cc.calls++;
      cc.searches += wantSearch;
      const r = await baseLlm.call(c);
      if (r.refused) { cc.refused++; cc.calls--; }
      cc.inputTokens += r.usage.inputTokens; cc.outputTokens += r.usage.outputTokens; cc.searches += r.usage.searches - wantSearch; cc.nativeFetches += r.usage.fetches; cc.estimatedUsd += r.usd;
      // the reply's own diagnostics (never text) are kept in the model metrics; bounded, no activity event
      const diag = replyDiagnostics(r);
      if (diag && cc.replies.length < 24) cc.replies.push({ purpose: c.purpose.slice(0, 60), ...diag });
      if (r.ok) { callMs.push(r.elapsedMs); (msBy.get(c.purpose) ?? msBy.set(c.purpose, []).get(c.purpose)!).push(r.elapsedMs); }
      return r;
    },
  };
  /** Pages are not requested after this research-clock time, so the assessment that reads them still has its time. */
  let retrieveBy: number | undefined;
  /** Of the time up to `deadline`, how late page reading may run: all but the assessment's share, at least half. */
  const readUntil = (deadline: number, assessMs: number) => Math.max(gov.elapsedMs() + (deadline - gov.elapsedMs()) / 2, deadline - assessMs);
  const store = new SourceStore({
    // the per-host limit is unchanged; documentation may not use the last slots, which the setup probes need
    fetcher: (url, o) => gov.fetch(url, { kind: "docs", reserve: Math.min(PROBE_SLOTS, Math.floor(limits.http.maxPerHost / 4)), timeoutMs: o.timeoutMs, maxBytes: o.maxBytes, headers: o.headers, ...(retrieveBy !== undefined ? { startByMs: retrieveBy } : {}) }),
    pdf: { signal: gov.signal, timeLeftMs: () => (retrieveBy ?? limits.deadlineHardMs) - gov.elapsedMs() },
    maxTotalChars: limits.text.maxCharsTotal, maxTextBytes: limits.text.maxCharsPerSource, restrictedHosts: ["composio.dev"],
    recover: (d) => recovery(d),
  });
  const emptyIdentity = (status: Identity["status"], reason: string): Identity => ({ status, input: { raw: redact(raw, secrets).slice(0, 200), kind: null }, officialHosts: [], officialApexes: [], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [], reason });
  const diagnostics: Diagnostics = { citationIssues: [], citationIssuesClipped: 0, discovery: [] };
  const state: RunState = { gov, store, llm, events, secrets, identity: emptyIdentity("unresolved", "not_started"), leads: [], failures: [], skipped: [], agentReadable: [], diagnostics, ...(opts.reader ? { reader: opts.reader } : {}), ...(opts.cutoffMs !== undefined ? { protectEndMs: researchDeadline({ hardMs: limits.deadlineHardMs, cutoffMs: opts.cutoffMs }, NORMALIZATION_BATCH) } : {}) };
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
  const designate = async () => {
    const id = state.identity;
    const already = new Set(id.officialPathPrefixes.filter((p) => !isSharedPlatformHost(p.host)).map((p) => p.host));
    const room = Math.max(0, MAX_DESIGNATED_HOSTS - already.size);
    const found = designatedDocHosts(store.all(), scopeOf(id)).filter((d) => !already.has(d.host)).slice(0, room);
    for (const d of found) {
      for (const prefix of d.prefixes) id.officialPathPrefixes.push({ host: d.host, prefix });
      id.assumptions.push(`Documentation under ${d.prefixes.map((p) => `${d.host}${p === "/" ? "" : p}`).join(", ")} is treated as official: the provider's own documentation addresses ${d.via.slice(0, 2).join(" and ")} redirect there.`);
      events.emit("docs_host_designated", `Documentation on ${d.host} is treated as official: ${d.via.length} of the provider's own documentation addresses redirect there`, { host: d.host, via: d.via.length });
    }
    if (!found.length) return;
    store.setScope(scopeOf(id));
    // a page that arrived empty from a host that was not yet official is read once more, now that it can be recovered
    const hosts = new Set(found.map((d) => d.host));
    const empty = store.all().filter((r) => r.httpStatus === 200 && isShell(r) && r.provenance.recovery?.skipped === "not_official" && r.classification.class === "official" && hosts.has(normalizeHost(new URL(r.finalUrl).hostname)));
    await Promise.all(empty.map((r) => store.refetch(r.url, { requestedBy: r.provenance.requestedBy }).catch(() => undefined)));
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
      retrieveBy = readUntil(researchDeadline({ hardMs: limits.deadlineHardMs, ...(opts.cutoffMs !== undefined ? { cutoffMs: opts.cutoffMs } : {}) }, NORMALIZATION_BATCH), TYPICAL_MS.assessment);
      // a verified official host shares the run's request allowance; any other host keeps the per-host limit
      gov.trust((host) => classifySource(new URL(`https://${host}/`), scopeOf(state.identity)).class === "official");
      // documentation identity could not read (refused, or an empty shell) gets research's recovery: the request cache
      // must not hide it. A refusal that asked for credentials or a pause is left alone
      const turnedAway = store.all().filter((r) => (r.httpStatus === 403 || (r.httpStatus === 200 && isShell(r))) && r.provenance.requestedBy === "identity" && r.provenance.recovery?.skipped !== "access_restricted" && r.classification.class === "official" && isDocumentation(new URL(r.finalUrl)));
      await Promise.all(turnedAway.map((r) => store.refetch(r.url, { requestedBy: "discovery" }).catch(() => undefined)));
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
      tasks.push(branch("official-sources", "two native searches restricted to official domains, sitemaps and documentation links", async () => {
        // nothing has established a registration path yet: its best page leads the setup search and the first crawl.
        // The searches share what is left of the allowance, keeping some for follow-up
        const uses = Math.max(1, Math.min(2, Math.floor((limits.claude.maxSearches - cc.searches - 2) / 2)));
        const sitemaps = discoverSitemaps(state);
        const [a, b, c] = await Promise.all([
          // a verified developer host: the setup search looks there; the launch search keeps the whole domain
          searchOfficial(state, SETUP_SEARCH, "discovery", { lead: "registration", uses, ...(developerHostsOf(state.identity).length ? { hosts: developerHostsOf(state.identity) } : {}) }),
          searchOfficial(state, opts.who ? `${LAUNCH_SEARCH}; especially for ${WHO_RESEARCH[opts.who]}` : LAUNCH_SEARCH, "discovery-launch", { uses }),
          // pages below 2 are deferred to the crawl after the searches, not excluded
          crawlOfficial(state, "crawl", { lead: "registration", minScore: 2 }),
        ]);
        await sitemaps;
        return `${a.retrieved + b.retrieved + c.retrieved} official pages retained`;
      }));
      await Promise.allSettled(tasks);
      // pages that search found are only now available: follow their links before probing and assessing
      const crawlStart = gov.elapsedMs();
      if (!gov.abortReason()) await crawlOfficial(state, "crawl-after-search", { minScore: 1, ...(topicRequested(state, "registration") ? {} : { lead: "registration" }) });
      lastCrawlMs = gov.elapsedMs() - crawlStart;
      await designate();
      // what the later stages already have to process, and what the run can still spend
      const findingsNow = () => [...fields.values()].reduce((n, f) => n + f.findings.length, 0);
      const room = (): Room => ({
        elapsedMs: gov.elapsedMs(), hardMs: limits.deadlineHardMs, ...(opts.cutoffMs !== undefined ? { cutoffMs: opts.cutoffMs } : {}),
        findings: findingsNow(), callsLeft: limits.claude.maxCalls - cc.calls, searchesLeft: limits.claude.maxSearches - cc.searches,
        usdLeft: Math.min(limits.cost.perRunUsd - cc.estimatedUsd, opts.remainingUsd ? opts.remainingUsd({}) : Number.POSITIVE_INFINITY),
        requestsLeft: limits.http.maxRequests - gov.counters().http.total,
      });
      // every optional step is decided by measured time and what is left, and the decision is recorded
      const admitted = (step: string, op: Operation, hardMs?: number) => {
        const have = { ...room(), ...(hardMs !== undefined ? { hardMs } : {}) };
        // the spend guard stops searches earlier than other calls
        if (op.searches > 0 && opts.remainingUsd) have.usdLeft = Math.min(have.usdLeft, opts.remainingUsd({ search: true }));
        const a = admit(op, have);
        const list = (diagnostics.admissions ??= []);
        if (list.length < 12) list.push({ step, ok: a.ok, ...(a.ok ? {} : { reason: a.reason }), estMs: Math.round(op.ms), atMs: Math.round(gov.elapsedMs()) });
        return a;
      };
      // ---- 3b. one targeted search for consequential questions stage 1 left without a READABLE page, run alongside
      // the probe stage so its pages reach the first assessment, only if that assessment still fits afterwards
      const targeted = (async () => { try {
        const missing = Object.keys(TARGETED_TOPICS).filter((t) => !coveredTopics(state).has(t));
        const record = (status: "ran" | "skipped", reason?: string) => { diagnostics.targetedSearch = { status, ...(reason ? { reason } : {}), topics: missing }; if (reason) { state.skipped.push({ operation: "targeted search", reason }); events.emit("round_skipped", `Targeted search skipped: ${reason}`, { reason }); } };
        if (missing.length === 0) return record("skipped", "nothing_missing");
        const uses = Math.max(1, Math.min(2, limits.claude.maxSearches - cc.searches));
        // the search, then both first-round assessment calls
        const go = admitted("targeted", { ms: measured("official_discovery", TYPICAL_MS.search) + lastCrawlMs + assessmentMs(), calls: 3, searches: 1, usd: SEARCH_RESERVE_USD + 2 * GROUP_RESERVE_USD, requests: 8, findings: NORMALIZATION_BATCH });
        if (gov.abortReason() || !go.ok) return record("skipped", go.ok ? "aborted" : go.reason);
        record("ran");
        retrieveBy = readUntil(go.deadlineMs, assessmentMs());
        events.emit("round_started", `Targeted search for questions without a readable official page: ${missing.join(", ")}`, { round: 0, fields: missing.join(",") });
        // an official page that could not be read in full: the same search also asks for its published source
        const unreadNow = store.all().some((x) => x.classification.class === "official" && x.httpStatus === 200 && (isShell(x) || x.truncated));
        await searchOfficial(state, [...missing.map((t) => TARGETED_TOPICS[t]), ...(unreadNow ? [SPEC_TOPIC] : [])].join("; "), "targeted", { uses, ...(missing.includes("registration") ? { lead: "registration" } : {}) });
        if (!gov.abortReason()) await crawlOfficial(state, "targeted-crawl", { minScore: 1 });
      } catch (e) {
        // never an unhandled rejection: the first assessment still runs on what stage 1 retained
        state.failures.push({ stage: "targeted_search", code: "error", message: e instanceof Error ? e.message.slice(0, 200) : "error" });
        if (diagnostics.targetedSearch?.status === "ran") diagnostics.targetedSearch = { ...diagnostics.targetedSearch, reason: "error" };
      } })();
      reconfirmObservations(observations, officialRecords(state).map((r) => r.text));
      const ownHost = (u: URL) => classifySource(u, scopeOf(state.identity)).class === "official";
      // ---- 4. stage 2: dependent probes, chosen by code from the catalog code built (no model call) ----
      if (!announceAbort()) {
        const texts = officialRecords(state).map((r) => ({ id: r.id, text: r.text }));
        const adv = advertisedCandidates(observations);
        for (const s of adv.skipped) { state.skipped.push(s); events.emit("probe_skipped", `${s.operation}: ${s.reason}`, { reason: s.reason }); }
        const already = ranUrls();
        const offered = [...documentedCandidates(texts, { rules: gov.rules, ownHost }), ...adv.candidates].filter((c) => !already.has(c.url.replace(/\?.*$/, "")));
        const room_ = Math.max(0, limits.probes.maxProbes - observations.length);
        if (offered.length > 0 && room_ > 0) {
          const sel = selectProbes(offered, { maxProbes: room_, maxPerHost: limits.probes.maxPerHost });
          const chosen = new Set(sel.selected.map((s) => s.candidate.id));
          for (const c of offered) if (!chosen.has(c.id)) { state.skipped.push({ operation: `${c.kind} ${safeUrl(c.url)}`, reason: "over_probe_limit" }); events.emit("probe_skipped", `${c.kind} ${safeUrl(c.url)} not run (probe limit)`, { probe: c.id }); }
          await Promise.all(sel.selected.map((s) => runCandidate(s.candidate, s.purpose, "selected by code")));
        } else if (offered.length === 0) {
          state.skipped.push({ operation: "documented probes", reason: "no_documented_endpoint" });
          events.emit("probe_skipped", "No documented OAuth endpoint, console or discovery URL was found in the retained official text; nothing was guessed", { reason: "no_documented_endpoint" });
        }
        reconfirmObservations(observations, officialRecords(state).map((r) => r.text));
      }
      await targeted;
      await designate();
      // ---- 5. assessment: only after probes have settled ----
      // `only`: a focused follow-up reads just the new pages, and never clears an earlier incomplete assessment
      type Ask = { ids: readonly FieldId[]; only?: ResearchPacket["sources"]; timeoutMs?: number; idPrefix?: string; sourceBudget?: number; maxTokens?: number; maxFindings?: number };
      type Answer = { q: Ask; a: Awaited<ReturnType<typeof assessFields>> };
      const ask = async (q: Ask, round: number): Promise<Answer> => {
        const { ids, only, ...size } = q;
        const lookFor = [...fields.values()].flatMap((f) => f.openItems ?? []).map((o) => o.statement).slice(0, 8);
        try {
          return { q, a: await assessFields({ identity: state.identity, sources: only ?? packetSources(store), observations, fields: [...ids], ...size, ...(round > 0 && !only ? { alreadyRead: assessedIds } : {}), ...(opts.who ? { focus: WHO_RESEARCH[opts.who] } : {}), ...(round > 0 && lookFor.length ? { lookFor } : {}) }, llm) };
        } catch (e) {
          // one call's unexpected error never discards what another call found
          fail("assessment", e);
          return { q, a: { fields: ids.map((f) => unassessed(f, "assessment_unavailable:error", "The assessment of this field did not complete.")), llmOk: false, failed: "error" } };
        }
      };
      const reportField = (f: FieldId) => { const x = fields.get(f)!; events.emit("field_assessed", `Preliminary assessment of ${x.title}: ${x.status} (${x.components.filter((c) => c.status !== "missing").length}/${x.components.length} components)`, { field: f, status: x.status }); };
      const notAssessed = (f: FieldId) => !!fields.get(f)?.gap?.reason.startsWith("assessment_unavailable");
      /** Merges what one call, or two run together, found. */
      const absorb = (answers: Answer[], round: number) => {
        for (const { a } of answers) {
          // what this call was shown (ids and counts only), so a later audit can tell "not shown" from "not extracted"
          if (a.selection && (diagnostics.assessments ??= []).length < 6) diagnostics.assessments.push({ round, considered: a.selection.considered, chosen: a.selection.chosen.slice(0, 40), excluded: a.selection.excluded.slice(0, 30) });
          // only a call that answered has read its pages
          if (!a.failed) for (const c of a.selection?.chosen ?? []) if (!c.unread) assessedIds.add(c.id);
          if (a.failed && /abort|timed? ?out/i.test(a.failed)) slowAssessment = true;
          if (!a.llmOk) { state.failures.push({ stage: "assessment", code: "assessment_unavailable", message: `the assessment call did not complete${a.failed ? `: ${redact(a.failed, secrets).slice(0, 100)}` : ""}` }); events.emit("failure", "Field assessment did not complete; affected fields stay unresolved", { stage: "assessment" }); }
          for (const i of a.citationIssues ?? []) {
            events.emit("citation_rejected", `${FIELD_SPECS[i.field].title}: a cited passage could not be matched to the text shown (${i.reason})`, { field: i.field, reason: i.reason });
            // kept for the stored diagnostics with the round it happened in (bounded; the clipped count is kept too)
            if (diagnostics.citationIssues.length < 24) diagnostics.citationIssues.push({ round, ...i, id: i.id.slice(0, 60) });
            else diagnostics.citationIssuesClipped++;
          }
        }
        // each call's own fields go in first; what a call reports about another field (a requirement) is added without
        // ever making that field look assessed
        const touched = new Set<FieldId>();
        for (const own of [true, false]) for (const { q, a } of answers) for (const f of a.fields) {
          if (q.ids.includes(f.field) !== own) continue;
          const prev = fields.get(f.field);
          // a call that returned nothing leaves an earlier assessment as it was
          if (a.failed && prev) continue;
          fields.set(f.field, prev ? mergeField(prev, f, !!q.only || !own) : f);
          touched.add(f.field);
        }
        for (const f of touched) reportField(f);
        const idf = fields.get("application_identity");
        if (idf && state.identity.apiProduct) state.identity.apiProduct.verified = idf.components.find((c) => c.id === "api_product")?.status === "satisfied";
      };
      if (!announceAbort()) {
        for (const f of baseFields(state.identity, composio, packetSources(store).filter((s) => s.classification.class === "official"))) { fields.set(f.field, f); reportField(f.field); }
        // the assessment may run past the research limit, as far as validating and saving the guide still fit
        const latest = opts.cutoffMs === undefined ? limits.deadlineHardMs : researchDeadline({ hardMs: Number.POSITIVE_INFINITY, cutoffMs: opts.cutoffMs }, 2 * NORMALIZATION_BATCH);
        gov.extendDeadline(latest);
        const timeLeft = (until: number) => Math.max(1_000, until - gov.elapsedMs() - 500);
        // two smaller calls side by side, when both can be paid for; they get all the time there is
        const split = room().callsLeft >= 2 && room().usdLeft >= 2 * GROUP_RESERVE_USD;
        const first: Ask[] = split ? [{ ids: SETUP_GROUP }, { ids: LAUNCH_GROUP, idPrefix: "launch" }] : [{ ids: ASSESSED_FIELDS }];
        const answers = await Promise.all(first.map((q) => ask({ ...q, timeoutMs: timeLeft(latest) }, 0)));
        absorb(answers, 0);
        // one smaller retry of the fields a failed call did not reach, only if it can still finish
        const lost = RETRIED.filter(notAssessed);
        if (lost.length && answers.some((x) => !x.a.llmOk) && !announceAbort()) {
          const go = admitted("r0:recovery", { ms: TYPICAL_MS.focusedAssessment, calls: 1, searches: 0, usd: RETRY_RESERVE_USD, requests: 0, findings: 6 }, opts.cutoffMs === undefined ? limits.deadlineHardMs : Number.POSITIVE_INFINITY);
          if (go.ok) {
            gov.extendDeadline(go.deadlineMs);
            events.emit("round_started", `Asking again, with fewer pages, about: ${lost.join(", ")}`, { round: 0, fields: lost.join(",") });
            absorb([await ask({ ids: lost, idPrefix: "retry", ...RETRY_SIZE, timeoutMs: timeLeft(go.deadlineMs) }, 0)], 0);
          }
        }
        const missed = ASSESSED_FIELDS.filter(notAssessed);
        rounds.push({ round: 0, kind: "initial", fields: [...FIELD_IDS], status: !missed.length ? "completed" : missed.length === ASSESSED_FIELDS.length ? "failed" : "partial", ...(missed.length ? { reason: `assessment_unavailable:${missed.join(",")}` } : {}), httpRequests: gov.counters().http.total - t0.http, claudeCalls: cc.calls - t0.calls, durationMs: gov.elapsedMs() });
        // ---- 6. follow-up for open questions, smallest useful step first, while each step still fits ----
        const maxRounds = limits.rounds.targeted + limits.rounds.gap;
        const tried = new Set<string>();
        let lastWasSmall = false;
        for (let n = 1; n <= maxRounds; n++) {
          if (announceAbort()) break;
          const targets = roundTargets(fields, { round: n });
          if (targets.length === 0) break; // adequate: stop early
          const kind = n === 1 ? "targeted" : "gap";
          const skip = (reason: string) => { rounds.push({ round: n, kind, fields: targets, status: "skipped", reason, httpRequests: 0, claudeCalls: 0, durationMs: 0 }); events.emit("round_skipped", `Round ${n} skipped: ${reason}`, { round: n, reason }); };
          // first: pages already read but never assessed (no request needed), and known pages not yet read that speak
          // to the open questions; only those are assessed
          const unassessed = packetSources(store).filter((s) => !assessedIds.has(s.id) && s.classification.class === "official").length;
          const known = unreadCandidates(state, targets, 3).filter((u) => !tried.has(u));
          const small = known.length || unassessed ? admitted(`r${n}:known-pages`, { ms: (known.length ? TYPICAL_MS.fetch : 0) + TYPICAL_MS.focusedAssessment + TYPICAL_MS.perFocusedPage * Math.min(10, known.length + unassessed), calls: 1, searches: 0, usd: FOCUSED_RESERVE_USD, requests: unassessed ? 0 : known.length, findings: 6 }) : null;
          // otherwise: a search, a crawl and an assessment, estimated from this run's own measured durations
          const full = admitted(`r${n}:search`, { ms: measured("official_discovery", TYPICAL_MS.search) + lastCrawlMs + assessmentMs(), calls: 2, searches: 1, usd: SEARCH_RESERVE_USD + ASSESSMENT_RESERVE_USD, requests: 6, findings: 12 });
          if (gov.abortReason()) break;
          if (!small?.ok && !full.ok) { skip(full.reason); if (full.reason !== "no_time") events.emit("limit_reached", `Limit reached: ${full.reason}`, { limit: full.reason }); break; }
          const r0 = { http: gov.counters().http.total, calls: cc.calls, t: gov.elapsedMs() };
          events.emit("round_started", `Round ${n} (${kind}): researching ${targets.join(", ")}`, { round: n, fields: targets.join(",") });
          // reading known pages comes first, but it never crowds out searching: after it, a search runs if one fits
          const useSmall: boolean = !!small?.ok && !(lastWasSmall && full.ok);
          lastWasSmall = useSmall;
          const deadline = useSmall && small?.ok ? small.deadlineMs : full.ok ? full.deadlineMs : limits.deadlineHardMs;
          retrieveBy = readUntil(deadline, useSmall ? TYPICAL_MS.focusedAssessment : assessmentMs());
          let answer: Answer | undefined;
          if (useSmall && small?.ok) {
            for (const u of known) tried.add(u);
            await fetchPages(state, known, `round-${n}`);
            await designate();
            const fresh = packetSources(store).filter((s) => !assessedIds.has(s.id) && s.classification.class === "official");
            // pages no call has read yet may settle any open field, not only the ones that led here
            const open = ASSESSED_FIELDS.filter((f) => fields.get(f)?.status !== "supported");
            // never dispatched with less time than a short assessment takes: it would only be cut off, and still billed
            const time = small.deadlineMs - gov.elapsedMs();
            if (fresh.length && time >= TYPICAL_MS.focusedAssessment) answer = await ask({ ids: [...new Set([...targets, ...open])], only: fresh, timeoutMs: time }, n);
          } else {
            // an official reference that could not be read in full: ask the same search for its published source
            const unread = store.all().some((r) => r.classification.class === "official" && r.httpStatus === 200 && (isShell(r) || r.truncated));
            const topics = [...targets.map((t) => QUERY[t]).filter(Boolean), ...(targets.some((t) => ["production", "time", "cost"].includes(t)) ? [POLICY_TOPIC] : []), ...(unread ? [SPEC_TOPIC] : [])].join("; ");
            const lead = targets.includes("registration") && registrationPathMissing(fields) ? { lead: "registration" } : {};
            await searchOfficial(state, topics, `round-${n}`, { uses: Math.max(1, Math.min(2, limits.claude.maxSearches - cc.searches)), ...lead });
            // the round looks first where its missing fields are usually answered; while consequential evidence is missing,
            // one held-back copy (HTML or Markdown) of a page already read may fill a slot nothing else took
            await crawlOfficial(state, `round-${n}-crawl`, { focus: targets, recover: targets.some((t) => CONSEQUENTIAL.has(t)), ...lead });
            await designate();
            const found = [...documentedCandidates(officialRecords(state).map((r) => ({ id: r.id, text: r.text })), { rules: gov.rules, ownHost }), ...advertisedCandidates(observations).candidates].filter((c) => !ranUrls().has(c.url.replace(/\?.*$/, ""))).slice(0, Math.max(0, limits.probes.maxProbes - observations.length));
            await Promise.all(found.slice(0, 3).map((c) => runCandidate(c, c.purpose, "selected by code (new documented endpoint)")));
            reconfirmObservations(observations, officialRecords(state).map((r) => r.text));
            if (gov.abortReason()) { announceAbort(); break; }
            answer = await ask({ ids: targets, timeoutMs: Math.max(1_000, (full.ok ? full.deadlineMs : limits.deadlineHardMs) - gov.elapsedMs()) }, n);
          }
          if (answer) absorb([answer], n);
          rounds.push({ round: n, kind, fields: targets, status: answer?.a.failed ? "failed" : answer && !answer.a.llmOk ? "partial" : "completed", httpRequests: gov.counters().http.total - r0.http, claudeCalls: cc.calls - r0.calls, durationMs: gov.elapsedMs() - r0.t });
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
  return store.all().filter((r) => r.httpStatus === 200 && r.text.length > 0 && !isShell(r)).map(({ anchors: _anchors, ...r }) => r);
}
function safeUrl(u: string): string { try { const x = new URL(u); return `${x.host}${x.pathname}`; } catch { return "invalid-url"; } }
function unassessed(field: FieldId, reason: string, detail: string): FieldAssessment {
  return { field, title: FIELD_SPECS[field].title, completionCondition: FIELD_SPECS[field].condition, status: "unresolved", provisional: true, checked: false, components: FIELD_SPECS[field].components.map((c) => ({ id: c.id, label: c.label, status: "missing" as const, findingIds: [] })), findings: [], gap: { reason, detail } };
}
void classifySource;
