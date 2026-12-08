// Factual activity events for the streaming layer (Phase 2D). Emitted only at real execution points; sanitized.
import { redact } from "../evidence/sanitize.ts";

export type EventKind =
  | "run_started" | "input_rejected"
  | "identity_resolving" | "identity_candidate" | "identity_resolved" | "identity_ambiguous" | "identity_unresolved"
  | "lookup_started" | "lookup_finished" | "lookup_skipped"
  | "source_retrieved" | "source_failed" | "source_deduplicated"
  | "probe_selected" | "probe_observed" | "probe_skipped"
  | "field_assessed" | "gap_identified" | "citation_rejected" | "docs_host_designated"
  | "round_started" | "round_finished" | "round_skipped"
  | "limit_reached" | "cancelled" | "deadline" | "failure" | "run_finished"
  | "ledger_started" | "normalization_finished" | "claim_rejected" | "semantic_check_finished" | "ledger_finished" | "guide_built";

export type EventData = Record<string, string | number | boolean | null>;
export interface ActivityEvent { seq: number; atMs: number; at: string; kind: EventKind; message: string; data?: EventData }

export interface SinkOptions { now?: () => number; secrets?: readonly string[]; onEvent?: (e: ActivityEvent) => void }

const MAX_MESSAGE = 300;
const MAX_VALUE = 200;

export class EventSink {
  private readonly list: ActivityEvent[] = [];
  private readonly now: () => number;
  private readonly started: number;
  private readonly secrets: readonly string[];
  private readonly onEvent?: (e: ActivityEvent) => void;

  constructor(o: SinkOptions = {}) {
    this.now = o.now ?? (() => performance.now());
    this.started = this.now();
    this.secrets = o.secrets ?? [];
    this.onEvent = o.onEvent;
  }

  emit(kind: EventKind, message: string, data?: EventData): ActivityEvent {
    const clean = (s: string, max: number) => { const r = redact(s, this.secrets); return r.length > max ? `${r.slice(0, max)}…` : r; };
    let d: EventData | undefined;
    if (data) {
      d = {};
      for (const [k, v] of Object.entries(data)) d[k] = typeof v === "string" ? clean(v, MAX_VALUE) : v;
    }
    const e: ActivityEvent = { seq: this.list.length + 1, atMs: Math.round(this.now() - this.started), at: new Date().toISOString(), kind, message: clean(message, MAX_MESSAGE), ...(d ? { data: d } : {}) };
    this.list.push(e);
    try { this.onEvent?.(e); } catch { /* a consumer bug must never break research */ }
    return e;
  }

  events(): ActivityEvent[] { return this.list.map((e) => ({ ...e })); }
}
