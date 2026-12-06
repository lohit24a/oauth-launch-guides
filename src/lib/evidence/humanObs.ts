// Human setup observations (existing template format in experiments/phase1/human-observations/TEMPLATE.md plus an
// explicit `findings` extension). Records are sanitized, narrowly scoped and keep user confirmation distinct from
// screenshot-described findings. Nothing here is inferred, measured or generalized beyond the observed configuration.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { FIELD_IDS } from "../research/types.ts";
import { GateFactSchema, WhenSchema, type Candidate, type ObservationRef } from "./ledger.ts";
import { redact } from "./sanitize.ts";
import { renderObservationText } from "./observations.ts";

const Minutes = z.union([z.number().nonnegative(), z.literal("unknown")]);
export const HumanStepSchema = z.object({
  step: z.string().min(1),
  outcome: z.enum(["completed", "blocked", "skipped", "not-attempted"]),
  support: z.enum(["user_confirmed", "screenshot_described", "none"]),
  activeMinutes: Minutes,
  stoppingPoint: z.string(), providerWait: z.string(), humanNextAction: z.string(), surprises: z.string(),
  evidenceRef: z.string().min(1),
}).strict();

export const HumanFindingSchema = z.object({
  id: z.string().regex(/^HF-\d+$/),
  statement: z.string().min(10).max(500),
  support: z.enum(["user_confirmed", "screenshot_described"]),
  scope: z.string().min(1),
  generalizesTo: z.literal("none"),
  field: z.enum(FIELD_IDS),
  topic: z.enum(["human_step", "gate", "test_access", "registration_path"]),
  component: z.string().optional(),
  componentStatus: z.enum(["satisfied", "not_applicable"]).optional(),
  gate: GateFactSchema.optional(),
  when: WhenSchema.optional(),
}).strict();

export const HumanObservationSchema = z.object({
  id: z.string().regex(/^H-[A-Za-z0-9-]+$/),
  provider: z.string().min(1),
  recordedBy: z.literal("human"),
  account: z.string().min(1),
  identityKeys: z.array(z.string().min(1)).min(1),
  attemptDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  attemptStartIst: z.string(),
  attemptEndIst: z.string(),
  activeMinutes: Minutes,
  providerWaitMinutes: Minutes,
  steps: z.array(HumanStepSchema).min(1),
  findings: z.array(HumanFindingSchema).min(1),
  approvalGatesSeen: z.array(z.string()),
  redactionChecked: z.literal(true),
  provenance: z.string().min(1),
}).strict();
export type HumanObservation = z.infer<typeof HumanObservationSchema>;

export function parseHumanObservation(raw: unknown, secrets: readonly string[] = []): HumanObservation {
  const rec = HumanObservationSchema.parse(raw);
  const text = JSON.stringify(rec);
  if (redact(text, secrets) !== text) throw new Error("human_observation_contains_secret_value");
  if (/(client_secret|access_token|refresh_token|password)\\?["']?\s*[:=]/i.test(text)) throw new Error("human_observation_contains_credential_field"); // text is JSON, so quotes inside values arrive escaped
  return rec;
}

export function loadHumanObservations(dir: string, secrets: readonly string[] = []): HumanObservation[] {
  let names: string[] = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort(); } catch { return []; }
  return names.map((n) => {
    try { return parseHumanObservation(JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")), secrets); }
    catch (e) { throw new Error(`invalid human observation ${n}: ${(e as Error).message.slice(0, 200)}`); }
  });
}

export function matchesIdentity(rec: HumanObservation, id: { canonicalName?: string; provider?: string; officialHosts: string[] }): boolean {
  const have = new Set([id.canonicalName, id.provider, ...id.officialHosts].filter((x): x is string => !!x).map((x) => x.toLowerCase()));
  return rec.identityKeys.some((k) => have.has(k.toLowerCase()));
}

export function refFromHuman(rec: HumanObservation): ObservationRef {
  const supports = new Set(rec.findings.map((f) => f.support));
  return {
    id: rec.id, recordedBy: "human", kind: "human",
    outcome: `Human setup attempt on ${rec.attemptDate}: ${rec.steps.filter((s) => s.outcome === "completed").length} steps completed, ${rec.steps.filter((s) => s.outcome === "not-attempted").length} not attempted. Active time and provider waiting time: ${rec.activeMinutes === "unknown" ? "not measured" : `${rec.activeMinutes} min`}.`,
    atIst: rec.attemptDate, activeMinutes: rec.activeMinutes, providerWaitMinutes: rec.providerWaitMinutes,
    ...(supports.size === 1 ? { support: [...supports][0]! } : {}),
    statements: rec.findings.map((f) => ({ id: f.id, text: f.statement, support: f.support })),
  };
}

/** Candidates whose text is rendered by code from the record; the decision-relevant mapping is validated like any other. */
export function humanCandidates(rec: HumanObservation): Candidate[] {
  const ref = refFromHuman(rec);
  return rec.findings.map((f): Candidate => ({
    key: `human:${rec.id}:${f.id}`, field: f.field, topic: f.topic,
    text: renderObservationText(ref, `statement:${f.id}`)!,
    evidence: [{ kind: "observation", observationId: rec.id, about: "human", relation: `statement:${f.id}` }],
    ...(f.gate ? { gate: f.gate } : {}),
    ...(f.component ? { component: f.component, componentStatus: f.componentStatus ?? "satisfied" } : {}),
    conditions: { appliesTo: f.scope, ...(f.when ? { when: f.when } : {}) },
    origin: "human_record", findingId: f.id, support: f.support, observedScope: f.scope,
  }));
}
