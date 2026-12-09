// Research-progress model for the browser (Phase 4B). Pure functions over the existing stream contract (protocol.ts): nothing
// here invents activity, a percentage or an estimate. A stage is shown as succeeded only when the closing event's own
// message says so; every ending that is not a success keeps its own wording. The browser never receives event `data`.
import type { ActivityLine, TerminalLine } from "./protocol.ts";

export type NodeId = "identity" | "research" | "evidence" | "saving";
export type NodeStatus = "waiting" | "active" | "succeeded" | "finished_unresolved" | "finished_problem" | "finished_unclear" | "stopped" | "connection_lost";
export interface ProgressNode { id: NodeId; label: string; status: NodeStatus; note?: string }
export interface Lane { id: "pages" | "failed" | "requests" | "requirements"; label: string; count: number }
export interface Progress { nodes: ProgressNode[]; lanes: Lane[]; pagesNote: string; round: number; gaps: string[]; recent: ActivityLine[] }
export type Ending = TerminalLine | { type: "interrupted" };

const LABEL: Record<NodeId, string> = { identity: "Identifying the application", research: "Researching official documentation and setup requirements", evidence: "Checking every finding against its source", saving: "Saving the guide" };
const IDENTITY = new Set(["run_started", "input_rejected", "identity_resolving", "identity_candidate", "identity_resolved", "identity_ambiguous", "identity_unresolved"]);
const RESEARCH = new Set(["lookup_started", "lookup_finished", "lookup_skipped", "source_retrieved", "source_failed", "source_deduplicated", "probe_selected", "probe_observed", "probe_skipped", "field_assessed", "gap_identified", "citation_rejected", "docs_host_designated", "round_started", "round_finished", "round_skipped", "limit_reached", "failure", "deadline", "cancelled", "run_finished"]);
const EVIDENCE = new Set(["validation_started", "ledger_started", "normalization_finished", "claim_rejected", "semantic_check_finished", "ledger_finished", "guide_built"]);
const STOPPED_RUNS = new Set(["deadline", "cancelled", "identity_unresolved", "identity_ambiguous", "rejected_input"]);
export const PAGES_NOTE = "Retrieved pages are checked before anything is used; not every retrieved page is an official source.";

/** "Production: components_missing:a,b" -> "Production: not yet established: a, b". Wording only; no fact is added. */
export function readableGap(message: string): string {
  const m = message.match(/^(.*?): (.*)$/s);
  if (!m) return message.replace(/_/g, " ");
  const [, title, reasonIn] = m as unknown as [string, string, string];
  const reason = reasonIn.startsWith("components_missing:")
    ? `not yet established: ${reasonIn.slice("components_missing:".length).split(",").map((x) => x.replace(/_/g, " ").trim()).join(", ")}`
    : reasonIn.replace(/_/g, " ").replace(/:(?=\S)/g, ": ");
  return `${title}: ${reason}`;
}

const last = (lines: ActivityLine[], kind: string) => [...lines].reverse().find((l) => l.kind === kind);

export function reduceProgress(lines: ActivityLine[], ending?: Ending): Progress {
  const any = (set: Set<string>) => lines.some((l) => set.has(l.kind));
  const has = (kind: string) => lines.some((l) => l.kind === kind);
  const count = (kind: string) => lines.filter((l) => l.kind === kind).length;

  // identity
  const identity: ProgressNode = { id: "identity", label: LABEL.identity, status: "waiting" };
  if (any(IDENTITY)) identity.status = has("identity_resolved") ? "succeeded" : has("identity_ambiguous") || has("identity_unresolved") || has("input_rejected") ? "stopped" : "active";

  // research: finished only by run_finished, and its own status says how
  const research: ProgressNode = { id: "research", label: LABEL.research, status: "waiting" };
  const runEnd = last(lines, "run_finished");
  if (runEnd) {
    const s = runEnd.message.match(/^Run finished with status (\S+)$/)?.[1];
    research.status = s === "complete" ? "succeeded" : s === "partial" ? "finished_unresolved" : s && STOPPED_RUNS.has(s) ? "stopped" : "finished_unclear";
    research.note = runEnd.message;
  } else if (any(RESEARCH)) research.status = "active";

  // evidence: the ledger being built is not the same as every check succeeding
  const evidence: ProgressNode = { id: "evidence", label: LABEL.evidence, status: "waiting" };
  const ledgerEnd = last(lines, "ledger_finished");
  if (ledgerEnd) {
    const norm = last(lines, "normalization_finished");
    const semantic = last(lines, "semantic_check_finished");
    const nStatus = norm?.message.match(/^Normalization (\w+)/)?.[1];
    const sStatus = semantic?.message.match(/^AI support check (\w+)/)?.[1];
    if (!norm || !semantic || !nStatus || !sStatus) { evidence.status = "finished_unclear"; evidence.note = "The ledger was built, but one of its checks did not report a status."; }
    else if (nStatus !== "ok" || sStatus !== "ok") { evidence.status = "finished_problem"; evidence.note = [nStatus !== "ok" ? norm.message : "", sStatus !== "ok" ? semantic.message : ""].filter(Boolean).join(" · "); }
    else { evidence.status = "succeeded"; evidence.note = ledgerEnd.message; }
  } else if (any(EVIDENCE)) evidence.status = "active";

  // saving: succeeded only by the terminal "complete"
  const saving: ProgressNode = { id: "saving", label: LABEL.saving, status: has("saving") ? "active" : "waiting" };

  const nodes = [identity, research, evidence, saving];
  if (ending?.type === "complete") saving.status = "succeeded";
  else if (ending) {
    const at = nodes.find((n) => n.status === "active");
    // a lost connection says nothing about what the server did next, so it is not "stopped"
    if (at) { at.status = ending.type === "interrupted" ? "connection_lost" : "stopped"; if (ending.type === "interrupted") at.note = "The connection ended here, before the result was confirmed."; }
  }

  const gaps = [...new Set(lines.filter((l) => l.kind === "gap_identified").map((l) => readableGap(l.message)))];
  return {
    nodes,
    lanes: [
      { id: "pages", label: "Pages retrieved so far", count: count("source_retrieved") },
      { id: "failed", label: "Pages that could not be retrieved", count: count("source_failed") },
      { id: "requests", label: "Setup requests made", count: count("probe_observed") },
      { id: "requirements", label: "Preliminary assessments reported", count: count("field_assessed") },
    ],
    pagesNote: PAGES_NOTE,
    round: count("round_started"),
    gaps,
    recent: lines.slice(-4),
  };
}

/** How recently ANY line (activity, heartbeat or other) was received. Not an estimate of completion. */
export function connection(lastSeenMs: number | null, nowMs: number, quietAfterS = 25): { state: "waiting" | "live" | "quiet"; seconds: number } {
  if (lastSeenMs === null) return { state: "waiting", seconds: 0 };
  const seconds = Math.max(0, Math.round((nowMs - lastSeenMs) / 1000));
  return { state: seconds >= quietAfterS ? "quiet" : "live", seconds };
}

export const canStart = (phase: "idle" | "running" | "ended") => phase !== "running";

export type Outcome = TerminalLine | { type: "interrupted" } | { type: "request_failed"; message: string; reachable: boolean };
export interface OutcomeView { tone: "success" | "info" | "warning" | "error"; title: string; body: string }

const REFUSED_TITLE: Record<string, string> = {
  generation_disabled: "Live research is switched off", disabled: "Live research is switched off",
  limits_unavailable: "The usage limits couldn't be checked",
  visitor_hour_limit: "Research limit reached", visitor_day_limit: "Research limit reached", concurrency_limit: "Research limit reached",
  daily_budget: "The research budget is used up", total_budget: "The research budget is used up",
};
const ERROR_TITLE: Record<string, string> = { persistence_failed: "The guide couldn't be saved", deadline: "The time limit was reached", unpublishable: "The result didn't pass the publication checks" };
const NO_GUIDE_TITLE: Record<string, string> = { rejected_input: "That input can't be researched", not_verified: "We couldn't verify that application", lookup_failed: "The lookup didn't complete", site_unreachable: "A website was found but couldn't be retrieved" };

/** The headline for each way a run can end. Server messages are kept as the body; only the title and tone are chosen here. */
export function describeOutcome(o: Outcome): OutcomeView {
  switch (o.type) {
    case "complete": return { tone: "success", title: "Guide saved", body: "Opening your guide." };
    case "curated": return { tone: "success", title: "A reviewed guide exists", body: `Opening the ${o.name} guide.` };
    case "disambiguation": return { tone: "info", title: "Which one do you mean?", body: o.message };
    case "no_guide": return { tone: o.category === "rejected_input" ? "warning" : "info", title: NO_GUIDE_TITLE[o.category] ?? "No guide was made", body: o.message };
    case "refused": return { tone: "warning", title: REFUSED_TITLE[o.reason] ?? "Research was not started", body: o.message };
    case "cancelled": return { tone: "info", title: "Research cancelled", body: o.message };
    case "error": return { tone: "error", title: ERROR_TITLE[o.code] ?? "The run failed", body: o.message };
    case "interrupted": return { tone: "warning", title: "The result couldn't be confirmed", body: "The connection ended before the research reported a result, so we can't tell whether a guide was saved. No link was received and the activity shown is unconfirmed. Starting again begins a new research run." };
    case "request_failed": return o.reachable ? { tone: "warning", title: "The request wasn't accepted", body: o.message } : { tone: "warning", title: "Couldn't reach the service", body: o.message };
  }
}
