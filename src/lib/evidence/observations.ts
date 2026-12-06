// Observation references (code probes and human records) and the CODE rendering of Tested claim text. The model
// never writes Tested prose: the text of an observation-backed claim is rendered here from the logged record, so a
// claim can say exactly what the record establishes and nothing more.
import type { ObservationRef } from "./ledger.ts";
import type { ProbeObservation } from "../research/types.ts";

const SUPPORT_LABEL = {
  user_confirmed: "user-confirmed",
  screenshot_described: "screenshot-described by the user (screenshots are not retained in the repository and were not inspected by the agent)",
} as const;

const hostPath = (u: string): string => { try { const x = new URL(u); return `${x.host}${x.pathname}`; } catch { return "invalid-url"; } };

export function refFromProbe(o: ProbeObservation): ObservationRef {
  return {
    id: o.id, recordedBy: "code", kind: o.kind, target: hostPath(o.target), status: o.status, outcome: o.outcome,
    stoppingPoint: o.stoppingPoint, nextHumanAction: o.nextHumanAction, atIst: o.timestampIst, elapsedMs: o.elapsedMs,
    issuerStatus: o.issuerStatus,
  };
}

export const CODE_RELATIONS = ["response", "stopping_point", "next_action"] as const;

/** The only text a Tested claim may carry for this observation and relation; null if the relation is not valid for it. */
export function renderObservationText(ref: ObservationRef, relation: string): string | null {
  if (ref.recordedBy === "code") {
    if (relation === "response") return `Probe ${ref.id} (GET ${ref.target ?? "unknown"}) at ${ref.atIst}: ${ref.outcome} This establishes only this response.`;
    if (relation === "stopping_point" && ref.stoppingPoint) return `Probe ${ref.id} stopping point: ${ref.stoppingPoint}`;
    if (relation === "next_action" && ref.nextHumanAction) return `Next human action after probe ${ref.id}: ${ref.nextHumanAction}`;
    return null;
  }
  const m = /^statement:(HF-\d+)$/.exec(relation);
  const st = m ? ref.statements?.find((s) => s.id === m[1]) : undefined;
  if (!st) return null;
  return `Observed by the user on ${ref.atIst} (${SUPPORT_LABEL[st.support]}): ${st.text}`;
}
