// The verdict-first guide data contract consumed by Phase 2D. Every value traces to ledger claim ids; nothing here is an
// independent narrative fact. Plain JSON: no HTML, no rendering concerns.
import { z } from "zod";
import { APPROVERS, ClaimSchema, ConflictSchema, ObservationRefSchema, RejectedSchema, ROUTES } from "../evidence/ledger.ts";
import { ScenarioSchema } from "./scenario.ts";

export const VERDICTS = ["self_service", "conditional", "approval_required", "restricted_access", "not_supported", "unknown"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const VERDICT_NAMES: Record<Verdict, string> = { self_service: "Self-service", conditional: "Conditional", approval_required: "Approval required", restricted_access: "Restricted access", not_supported: "Not supported", unknown: "Unknown" };

const Ref = z.object({ text: z.string(), claimIds: z.array(z.string()), approver: z.enum(APPROVERS).optional(), trigger: z.string().optional() }).strict();
export type Ref = z.infer<typeof Ref>;

export const RangeOutSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("range"), min: z.number().optional(), max: z.number(), unit: z.string(), claimIds: z.array(z.string()).min(1) }).strict(),
  z.object({ status: z.literal("unknown"), reason: z.string() }).strict(),
  z.object({ status: z.literal("not_applicable"), reason: z.string() }).strict(),
]);
export type RangeOut = z.infer<typeof RangeOutSchema>;

export const RouteResultSchema = z.object({
  route: z.enum(ROUTES), verdict: z.enum(VERDICTS), verdictName: z.string(),
  reasons: z.array(z.string()),
  prerequisites: z.array(Ref), approvals: z.array(Ref), optionalGates: z.array(Ref), blockers: z.array(Ref),
  /** Requirements that apply only under a documented condition whose applicability is not resolved. */
  conditional: z.array(Ref),
  /** Ordinary end-user authorization (consent), distinct from provider or administrator approval. */
  userConsent: z.array(Ref),
  unresolved: z.array(z.object({ reason: z.string(), claimIds: z.array(z.string()) }).strict()),
  nextAction: Ref, claimIds: z.array(z.string()),
  /** The documented way to obtain credentials for the developer's own app (never a personal token). */
  credential: Ref.optional(),
  /** Specific exemptions ("certification is not required"), shown as themselves and never generalised. */
  exemptions: z.array(Ref).optional(),
  /** Only when a source says no review or approval of any kind is needed on this route. */
  noApprovalStated: Ref.optional(),
}).strict();
export type RouteResult = z.infer<typeof RouteResultSchema>;

export const TimelineSchema = z.object({
  stage: z.enum(["test_ready", "production_ready"]), route: z.enum(ROUTES), verdict: z.enum(VERDICTS),
  handsOn: RangeOutSchema, providerWait: RangeOutSchema,
  prerequisites: z.array(Ref), approvals: z.array(Ref), blockers: z.array(Ref), nextAction: Ref, claimIds: z.array(z.string()),
  measured: z.object({ humanActiveMinutes: z.number().nullable(), humanProviderWaitMinutes: z.number().nullable(), probeElapsedMs: z.array(z.number()) }).strict(),
}).strict();
export type Timeline = z.infer<typeof TimelineSchema>;

export const PROPERTY_NAMES = ["Application available", "Action available", "Scope identified", "Managed authentication available", "Managed scope approved", "Custom OAuth required"] as const;
const PropState = z.enum(["yes", "no", "unknown", "not_checked"]);
export const ManagedSchema = z.object({
  verdict: z.enum(VERDICTS),
  properties: z.array(z.object({ n: z.number().int().min(1).max(6), name: z.enum(PROPERTY_NAMES), state: PropState, reason: z.string(), claimIds: z.array(z.string()) }).strict()).length(6),
  checks: z.array(z.object({ id: z.enum(["coverage", "limits", "custody"]), question: z.string(), state: z.enum(["supported", "not_available", "unknown", "not_checked"]), reason: z.string(), claimIds: z.array(z.string()) }).strict()).length(3),
}).strict();
export type Managed = z.infer<typeof ManagedSchema>;

export const StepSchema = z.object({ order: z.number().int().positive(), text: z.string(), owner: z.enum(["agent", "human"]), stage: z.enum(["test_ready", "production_ready", "any"]), claimIds: z.array(z.string()).min(1) }).strict();
export const QuestionSchema = z.object({
  id: z.enum(["capability", "audience", "integration", "data"]), prompt: z.string(), reason: z.string(),
  options: z.array(z.object({ id: z.string(), label: z.string(), claimIds: z.array(z.string()) }).strict()).min(2),
}).strict();

/** Reviewed guides only: what each stage looks like under each answer, when the selection leaves it open. */
export const ByAnswerSchema = z.object({
  stage: z.enum(["test_ready", "production_ready"]),
  outcomes: z.array(z.object({ answers: z.string(), verdict: z.enum(VERDICTS), handsOn: RangeOutSchema, providerWait: RangeOutSchema, requirements: z.array(Ref) }).strict()).min(1),
  fastest: z.string().optional(),
}).strict();
export type ByAnswer = z.infer<typeof ByAnswerSchema>;

export const GuideSchema = z.object({
  schemaVersion: z.literal(1), ledgerId: z.string(), evaluationDate: z.string(),
  identity: z.object({ canonicalName: z.string(), provider: z.string().optional(), homepageUrl: z.string().optional(), officialHosts: z.array(z.string()) }).strict(),
  reviewStatus: z.enum(["ai_generated", "reviewed"]),
  scenario: ScenarioSchema, assumptions: z.array(z.object({ id: z.string(), text: z.string() }).strict()),
  verdict: z.object({ sentence: z.string(), biggestBlocker: Ref.nullable(), nextAction: Ref }).strict(),
  routes: z.array(RouteResultSchema).length(3),
  byAnswer: z.array(ByAnswerSchema).optional(),
  timelines: z.object({ test_ready: TimelineSchema, production_ready: TimelineSchema }).strict(),
  managed: ManagedSchema,
  capabilities: z.object({ selected: z.string().optional(), options: z.array(z.object({ id: z.string(), scopes: z.array(z.string()), claimIds: z.array(z.string()) }).strict()) }).strict(),
  upcomingPolicy: z.array(z.object({ claimId: z.string(), text: z.string(), effectiveAt: z.string(), appliesTo: z.string().optional(), nextAction: z.string() }).strict()).optional(),
  observations: z.object({
    code: z.array(z.object({ id: z.string(), kind: z.string(), target: z.string().optional(), status: z.union([z.number(), z.string()]).optional(), atIst: z.string(), elapsedMs: z.number().optional(), stoppingPoint: z.string().optional(), nextHumanAction: z.string().optional(), claimIds: z.array(z.string()) }).strict()),
    human: z.array(z.object({ id: z.string(), atIst: z.string(), measuredActiveMinutes: z.number().nullable(), statements: z.array(z.object({ id: z.string(), text: z.string(), support: z.enum(["user_confirmed", "screenshot_described"]), claimIds: z.array(z.string()) }).strict()) }).strict()),
    stoppingPoints: z.array(Ref),
  }).strict(),
  steps: z.array(StepSchema), questions: z.array(QuestionSchema),
  alternatives: z.array(z.object({ route: z.enum(ROUTES), verdict: z.enum(VERDICTS), claimIds: z.array(z.string()) }).strict()),
  evidence: z.object({
    claims: z.array(ClaimSchema), rejected: z.array(RejectedSchema), conflicts: z.array(ConflictSchema), observationRefs: z.array(ObservationRefSchema),
    unresolvedGaps: z.array(z.object({ field: z.string(), component: z.string(), reason: z.string(), claimIds: z.array(z.string()) }).strict()),
  }).strict(),
}).strict();
export type Guide = z.infer<typeof GuideSchema>;

export const NoGuideSchema = z.object({ reason: z.string(), identityStatus: z.string(), candidates: z.array(z.string()), message: z.string() }).strict();
export type GuideResult = { kind: "guide"; guide: Guide } | { kind: "no_guide"; noGuide: z.infer<typeof NoGuideSchema> };
