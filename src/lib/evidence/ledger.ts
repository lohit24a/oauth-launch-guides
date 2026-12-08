// The single typed evidence ledger (master document §5). Zod is the source of truth; types are inferred.
// The ledger REFERENCES the research packet's sources and observations (the packet stays the one source store);
// frozen snapshots embed the short validated quotes, never the retained page text.
import { z } from "zod";
import { FIELD_IDS, FIELD_SPECS, ComposioStatusSchema, type FieldId } from "../research/types.ts";

export const LABELS = ["Tested", "Sourced", "Reported", "Unknown"] as const;
export type Label = (typeof LABELS)[number];
export const ROUTES = ["own_test", "own_production", "managed"] as const;
export type Route = (typeof ROUTES)[number];
export const GATE_ROUTES = [...ROUTES, "any"] as const;
export const GATE_KINDS = [
  "route_available", "no_approval_required", "prerequisite", "mandatory_approval", "security_assessment", "restricted_access", "route_unavailable",
  "wait_time", "effort_time", "cost", "paid_tier", "scope_mapping", "managed_property", "managed_limits", "managed_custody",
] as const;
export type GateKind = (typeof GATE_KINDS)[number];
export const TOPICS = [
  "identity", "auth_method", "registration_path", "test_access", "descriptive", "policy_change", "probe_result", "human_step", "unknown_gap", "recommendation",
  "gate", "timeline", "cost", "scope_mapping", "managed_property",
] as const;
export type Topic = (typeof TOPICS)[number];
/** Topics whose claims carry a typed decision input, and the gate kinds each may carry. */
export const GATE_TOPIC_KINDS: Partial<Record<Topic, readonly GateKind[]>> = {
  gate: ["route_available", "no_approval_required", "prerequisite", "mandatory_approval", "security_assessment", "restricted_access", "route_unavailable"],
  timeline: ["wait_time", "effort_time"],
  cost: ["cost", "paid_tier"],
  scope_mapping: ["scope_mapping"],
  managed_property: ["managed_property", "managed_limits", "managed_custody"],
};
export const UNITS = ["minutes", "hours", "days", "business_days", "weeks", "usd"] as const;
export const APPROVERS = ["provider", "customer_admin", "end_user"] as const;
export const MECHANISMS = ["oauth_app", "public_client", "personal_token", "api_key"] as const;
export const AUDIENCES = ["developer", "organization", "public"] as const;
export const DATA_MODES = ["server", "client_only"] as const;
export const PROBE_ABOUT = ["rfc8414", "oidc", "rfc9728", "authorize-dummy", "console", "human"] as const;
export const POLICY_STATUSES = ["current", "upcoming", "legacy", "superseded", "conflicted"] as const;

export const WhenSchema = z.object({
  capability: z.array(z.string()).optional(),
  audience: z.array(z.enum(AUDIENCES)).optional(),
  data: z.array(z.enum(DATA_MODES)).optional(),
}).strict();
export type When = z.infer<typeof WhenSchema>;

export const GateFactSchema = z.object({
  kind: z.enum(GATE_KINDS),
  route: z.enum(GATE_ROUTES),
  requirement: z.string().min(1).optional(),
  optional: z.boolean().optional(),
  stage: z.enum(["test_ready", "production_ready"]).optional(),
  total: z.boolean().optional(),
  /** No `min` means an upper bound only ("up to N"): it is never read or shown as "0 to N". */
  range: z.object({ min: z.number().nonnegative().optional(), max: z.number().nonnegative(), unit: z.enum(UNITS) }).strict().optional(),
  capabilityId: z.string().min(1).optional(),
  scopes: z.array(z.string().min(1)).optional(),
  property: z.number().int().min(1).max(6).optional(),
  value: z.enum(["yes", "no"]).optional(),
  /** The documented condition under which the requirement applies ("only if ..."). Absent means the source states none. */
  trigger: z.string().min(1).max(200).optional(),
  /** Who has to say yes. `end_user` is ordinary authorization (consent), never a formal approval. */
  approver: z.enum(APPROVERS).optional(),
  /** How credentials are obtained. A personal token or API key is access to one's own account, not an OAuth app route. */
  mechanism: z.enum(MECHANISMS).optional(),
  /** Reviewed guides: answers for which this conditional requirement lies beside the route (an organization's data while
   *  testing on a personal account). It is stated there, and does not change that verdict. */
  asideFor: z.array(z.enum(AUDIENCES)).min(1).optional(),
}).strict();
export type GateFact = z.infer<typeof GateFactSchema>;

export const SourceEvidenceSchema = z.object({ kind: z.literal("source"), sourceId: z.string().min(1), quote: z.string().min(1), retrievedAt: z.string().optional() }).strict();
export const ObservationEvidenceSchema = z.object({ kind: z.literal("observation"), observationId: z.string().min(1), about: z.enum(PROBE_ABOUT), relation: z.string().min(1) }).strict();
export const EvidenceSchema = z.discriminatedUnion("kind", [SourceEvidenceSchema, ObservationEvidenceSchema]);
export type Evidence = z.infer<typeof EvidenceSchema>;

export const PolicySchema = z.object({
  status: z.enum(POLICY_STATUSES),
  publishedAt: z.string().optional(),
  effectiveAt: z.string().optional(),
  supersededBy: z.string().optional(),
  conflictsWith: z.array(z.string()).optional(),
}).strict();
export type Policy = z.infer<typeof PolicySchema>;

export const ConditionsSchema = z.object({ appliesTo: z.string().max(200).optional(), when: WhenSchema.optional() }).strict();

/** What a proposer (model, fallback or human record) hands to validation. No id, label, criticality or validation state. */
export const CandidateSchema = z.object({
  key: z.string().min(1),
  field: z.enum(FIELD_IDS),
  topic: z.enum(TOPICS),
  text: z.string().min(1).max(600),
  evidence: z.array(EvidenceSchema),
  gate: GateFactSchema.optional(),
  component: z.string().optional(),
  componentStatus: z.enum(["satisfied", "not_applicable"]).optional(),
  conditions: ConditionsSchema.optional(),
  policy: z.object({ status: z.enum(POLICY_STATUSES).optional(), publishedAt: z.string().optional(), effectiveAt: z.string().optional(), supersededByKey: z.string().optional() }).strict().optional(),
  gap: z.string().optional(),
  origin: z.enum(["phase2a_finding", "normalization", "code_rendered", "human_record", "code_gap", "authored"]).default("normalization"),
  findingId: z.string().optional(),
  support: z.enum(["user_confirmed", "screenshot_described"]).optional(),
  observedScope: z.string().optional(),
  reviewed: z.boolean().optional(),
}).strict();
export type Candidate = z.infer<typeof CandidateSchema>;

const LayerState = z.enum(["pass", "fail", "n/a", "not_run"]);
export const ValidationSchema = z.object({
  layers: z.object({ schema: LayerState, source: LayerState, quote_numeric: LayerState, observation: LayerState, semantic: LayerState }).strict(),
  outcome: z.enum(["validated", "rejected", "unvalidated"]),
  reasons: z.array(z.string()),
}).strict();
export type Validation = z.infer<typeof ValidationSchema>;

export const ClaimSchema = z.object({
  id: z.string().regex(/^C-[0-9a-f]{8}$/),
  key: z.string().min(1),
  field: z.enum(FIELD_IDS),
  topic: z.enum(TOPICS),
  text: z.string().min(1),
  label: z.enum(LABELS),
  evidence: z.array(EvidenceSchema),
  gate: GateFactSchema.optional(),
  component: z.string().optional(),
  componentStatus: z.enum(["satisfied", "not_applicable"]).optional(),
  conditions: ConditionsSchema.optional(),
  policy: PolicySchema,
  gap: z.string().optional(),
  critical: z.boolean(),
  reviewed: z.boolean().optional(),
  support: z.enum(["user_confirmed", "screenshot_described"]).optional(),
  observedScope: z.string().optional(),
  provenance: z.object({ origin: z.enum(["phase2a_finding", "normalization", "code_rendered", "human_record", "code_gap", "authored"]), findingId: z.string().optional() }).strict(),
  validation: ValidationSchema,
}).strict();
export type Claim = z.infer<typeof ClaimSchema>;

export const RejectedSchema = z.object({
  key: z.string(), field: z.enum(FIELD_IDS).optional(), topic: z.enum(TOPICS).optional(), text: z.string(),
  gate: z.object({ route: z.enum(GATE_ROUTES), kind: z.enum(GATE_KINDS), capabilityId: z.string().optional(), requirement: z.string().optional(), mechanism: z.enum(MECHANISMS).optional(), trigger: z.string().optional(), approver: z.enum(APPROVERS).optional() }).optional(),
  conditions: ConditionsSchema.optional(),
  critical: z.boolean(), layer: z.number().int().min(1).max(5), reasons: z.array(z.string()),
}).strict();
export type Rejected = z.infer<typeof RejectedSchema>;

const REQUIREMENT_GATES: ReadonlySet<string> = new Set(["prerequisite", "paid_tier", "mandatory_approval", "security_assessment", "restricted_access", "route_unavailable"]);

/** A reply item that claims a requirement but cannot be parsed stays an unresolved requirement, never a silent loss. */
export function unparsedRequirement(raw: unknown): Pick<Rejected, "gate" | "critical"> {
  const g = (raw as { gate?: { kind?: unknown; route?: unknown } } | null)?.gate;
  const kind = String(g?.kind ?? "");
  if (!REQUIREMENT_GATES.has(kind)) return { critical: false };
  const route = (GATE_ROUTES as readonly string[]).includes(String(g?.route)) ? (g!.route as (typeof GATE_ROUTES)[number]) : "any";
  return { critical: true, gate: { kind: kind as (typeof GATE_KINDS)[number], route } };
}
export const isRequirementGate = (kind: string | undefined) => REQUIREMENT_GATES.has(kind ?? "");

/** What a rejected claim asserted and under which conditions: enough to tell a duplicate from a different claim. */
export function assertedBy(c: { gate?: GateFact | undefined; conditions?: z.infer<typeof ConditionsSchema> | undefined }): Pick<Rejected, "gate" | "conditions"> {
  const g = c.gate;
  return {
    ...(g ? { gate: { route: g.route, kind: g.kind, ...(g.capabilityId ? { capabilityId: g.capabilityId } : {}), ...(g.requirement ? { requirement: g.requirement } : {}), ...(g.mechanism ? { mechanism: g.mechanism } : {}), ...(g.trigger ? { trigger: g.trigger } : {}), ...(g.approver ? { approver: g.approver } : {}) } } : {}),
    ...(c.conditions ? { conditions: c.conditions } : {}),
  };
}

export const ObservationRefSchema = z.object({
  id: z.string(), recordedBy: z.enum(["code", "human"]), kind: z.enum(PROBE_ABOUT),
  target: z.string().optional(), status: z.union([z.number(), z.string()]).optional(), outcome: z.string(),
  stoppingPoint: z.string().optional(), nextHumanAction: z.string().optional(),
  atIst: z.string(), elapsedMs: z.number().optional(), issuerStatus: z.string().optional(),
  /** Measured human hands-on minutes (null/absent = not measured). Never an estimate. */
  activeMinutes: z.union([z.number(), z.literal("unknown")]).optional(), providerWaitMinutes: z.union([z.number(), z.literal("unknown")]).optional(),
  support: z.enum(["user_confirmed", "screenshot_described"]).optional(), observedScope: z.string().optional(),
  statements: z.array(z.object({ id: z.string(), text: z.string(), support: z.enum(["user_confirmed", "screenshot_described"]) })).optional(),
}).strict();
export type ObservationRef = z.infer<typeof ObservationRefSchema>;

export const SourceRefSchema = z.object({
  id: z.string(), url: z.string(), class: z.enum(["official", "third-party", "unverified"]),
  retrievedAt: z.string(), sha256: z.string(), lastModifiedHeader: z.string().optional(),
}).strict();

export const ConflictSchema = z.object({ requirement: z.string(), claimIds: z.array(z.string()).min(2), status: z.enum(["conflicted", "unresolved_applicability"]) }).strict();

export const LedgerFieldSchema = z.object({
  field: z.enum(FIELD_IDS), title: z.string(), completionCondition: z.string(),
  status: z.enum(["supported", "partial", "unresolved"]),
  components: z.array(z.object({ id: z.string(), label: z.string(), status: z.enum(["satisfied", "not_applicable", "missing"]), claimIds: z.array(z.string()) })),
  claimIds: z.array(z.string()),
  phase2aStatus: z.enum(["supported", "partial", "unresolved"]).optional(),
}).strict();

export const LedgerSchema = z.object({
  schemaVersion: z.literal(1),
  ledgerId: z.string(),
  packetRunId: z.string(),
  packetStatus: z.string(),
  builtAt: z.string(), builtAtIst: z.string(),
  evaluationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  identity: z.object({ status: z.enum(["resolved", "ambiguous", "unresolved", "rejected"]), canonicalName: z.string().optional(), provider: z.string().optional(), homepageUrl: z.string().optional(), entityKey: z.string().optional(), officialHosts: z.array(z.string()), candidates: z.array(z.string()) }).strict(),
  claims: z.array(ClaimSchema),
  rejected: z.array(RejectedSchema),
  conflicts: z.array(ConflictSchema),
  sourceRefs: z.array(SourceRefSchema),
  observationRefs: z.array(ObservationRefSchema),
  fields: z.array(LedgerFieldSchema).length(10),
  lookups: z.object({ composio: ComposioStatusSchema }).strict(),
  pipeline: z.object({
    normalization: z.object({ status: z.enum(["ok", "fallback", "skipped"]), reason: z.string().optional(), model: z.string().optional(), elapsedMs: z.number(), inputTokens: z.number(), outputTokens: z.number(), usd: z.number() }).strict(),
    semantic: z.object({ status: z.enum(["ok", "failed", "skipped", "not_needed"]), reason: z.string().optional(), checked: z.number(), method: z.literal("ai_batch_check"), disclaimer: z.string(), elapsedMs: z.number(), inputTokens: z.number(), outputTokens: z.number(), usd: z.number() }).strict(),
  }).strict(),
}).strict();
export type Ledger = z.infer<typeof LedgerSchema>;
export type LedgerField = z.infer<typeof LedgerFieldSchema>;

export const SEMANTIC_DISCLAIMER = "One batched, fallible AI support check of claim entailment, applicability and policy dates. It is not human review and not proof of truth.";

/** The ten fields' component ids, used to validate a claim's `component`. */
export function componentIds(field: FieldId): string[] { return FIELD_SPECS[field].components.map((c) => c.id); }

/** Severity order used by the verdict logic (high to low). */
export const SEVERITY: readonly GateKind[] = ["route_unavailable", "restricted_access", "mandatory_approval", "security_assessment", "prerequisite"];
