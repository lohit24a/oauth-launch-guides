// Data contract of the research stage (input to Phase 2B). Zod is the single source of truth; types are inferred.
import { z } from "zod";

// ---- the ten approved evidence-gap fields, with the verbatim master-document §5 completion conditions ----
export const FIELD_IDS = [
  "application_identity", "authentication", "registration", "capabilities", "testing",
  "production", "cost", "time", "managed_oauth", "human_handover",
] as const;
export type FieldId = (typeof FIELD_IDS)[number];

export interface FieldSpec { title: string; condition: string; components: Array<{ id: string; label: string }> }
export const FIELD_SPECS: Record<FieldId, FieldSpec> = {
  application_identity: { title: "Application identity", condition: "Correct provider, domain and API product established", components: [{ id: "provider", label: "provider" }, { id: "domain", label: "domain" }, { id: "api_product", label: "API product" }] },
  authentication: { title: "Authentication", condition: "Supported authentication methods identified or Unknown", components: [{ id: "supported_methods", label: "supported authentication methods" }] },
  registration: { title: "Registration", condition: "Current registration path or documented unavailability; alternative or legacy mechanisms only where material to new developers", components: [{ id: "registration_path", label: "current registration path or documented unavailability" }, { id: "alternative_mechanisms", label: "alternative or legacy mechanisms, only where material to new developers" }] },
  capabilities: { title: "Capabilities", condition: "Evidence-backed candidate scope mappings where possible", components: [{ id: "scope_mappings", label: "evidence-backed candidate scope or permission mappings" }] },
  testing: { title: "Testing", condition: "Test access conditions and blockers", components: [{ id: "test_access", label: "test access conditions" }, { id: "test_blockers", label: "test blockers" }] },
  production: { title: "Production", condition: "Mandatory approval and eligibility gates, including material connection/user caps, certifications and required paid tiers", components: [{ id: "mandatory_approval", label: "mandatory approval" }, { id: "eligibility_gates", label: "eligibility gates" }, { id: "connection_user_caps", label: "material connection or user caps" }, { id: "certifications", label: "certifications or security assessments" }, { id: "paid_tiers", label: "required paid tiers" }] },
  cost: { title: "Cost", condition: "Supported registration/approval costs and mandatory subscription, API usage or commercial access fees where applicable; otherwise Unknown", components: [{ id: "registration_approval_costs", label: "registration or approval costs" }, { id: "mandatory_fees", label: "mandatory subscription, API usage or commercial access fees" }] },
  time: { title: "Time", condition: "Supported effort and waiting ranges or Unknown", components: [{ id: "effort_range", label: "hands-on effort range" }, { id: "waiting_range", label: "provider waiting-time range" }] },
  managed_oauth: { title: "Managed OAuth", condition: "Composio action/trigger coverage, limits and token custody checked or Unknown", components: [{ id: "coverage", label: "Composio action and trigger coverage" }, { id: "limits", label: "limits" }, { id: "token_custody", label: "token custody" }] },
  human_handover: { title: "Human handover", condition: "Observed or sourced stopping points and next action", components: [{ id: "stopping_points", label: "observed or sourced stopping points" }, { id: "next_action", label: "next human action" }] },
};

// ---- identity ----
export const ClassificationSchema = z.object({ class: z.enum(["official", "third-party", "unverified"]), basis: z.string() });
export const CandidateSchema = z.object({
  name: z.string(), homepageUrl: z.string(), entityKey: z.string(), verified: z.boolean(),
  matchStrength: z.enum(["exact", "partial"]), reason: z.string(),
  /** The search model's own label for the candidate (primary, plausible, unlikely), when it gave one. */
  likelihood: z.enum(["primary", "plausible", "unlikely"]).optional(),
});
export const IdentitySchema = z.object({
  status: z.enum(["resolved", "ambiguous", "unresolved", "rejected"]),
  input: z.object({ raw: z.string(), kind: z.enum(["name", "url"]).nullable() }),
  canonicalName: z.string().optional(),
  provider: z.string().optional(),
  apiProduct: z.object({ value: z.string(), verified: z.boolean() }).optional(),
  homepageUrl: z.string().optional(),
  entityKey: z.string().optional(),
  officialHosts: z.array(z.string()),
  officialApexes: z.array(z.string()),
  officialPathPrefixes: z.array(z.object({ host: z.string(), prefix: z.string() })),
  oauthEvidence: z.enum(["found", "not_found", "unknown"]),
  assumptions: z.array(z.string()),
  candidates: z.array(CandidateSchema),
  discarded: z.array(CandidateSchema),
  evidence: z.array(z.string()),
  reason: z.string().optional(),
});
export type Identity = z.infer<typeof IdentitySchema>;
export type IdentityCandidate = z.infer<typeof CandidateSchema>;

// ---- sources ----
export const SourceSchema = z.object({
  id: z.string(), url: z.string(), finalUrl: z.string(), aliases: z.array(z.string()),
  classification: ClassificationSchema,
  sourceType: z.enum(["html", "json", "markdown", "text", "other"]),
  httpStatus: z.number(), contentType: z.string(),
  retrievedAt: z.string(), retrievedAtIst: z.string(), publishedAt: z.string().optional(),
  text: z.string(), textSha256: z.string(), textBytes: z.number(), bodyBytes: z.number(), truncated: z.boolean(),
  links: z.array(z.string()),
  pageMeta: z.object({ title: z.string().optional(), siteName: z.string().optional(), h1: z.string().optional(), canonical: z.string().optional() }),
  retention: z.object({ purpose: z.literal("verification"), republish: z.literal("review-required"), restricted: z.boolean() }),
  provenance: z.object({ method: z.literal("direct-fetch"), requestedBy: z.string(), elapsedMs: z.number(), redirectChain: z.array(z.string()), framedBy: z.string().optional(), pdf: z.object({ pagesRead: z.number().optional(), totalPages: z.number().optional(), failed: z.string().optional() }).optional(), recovery: z.object({ method: z.enum(["embedded_page_data", "rendered_reader"]).optional(), via: z.string().optional(), shellBodyBytes: z.number().optional(), shellTextBytes: z.number().optional(), failed: z.string().optional(), skipped: z.string().optional(), originalStatus: z.number().optional() }).optional() }),
});
export type PacketSource = z.infer<typeof SourceSchema>;

export const LeadSchema = z.object({ id: z.string(), url: z.string(), via: z.enum(["native-search", "native-fetch"]), note: z.string(), validated: z.literal(false) });

// ---- probes / observations ----
export const IssuerStatusSchema = z.enum(["documented", "candidate-origin", "confirmed", "unconfirmed", "not_applicable"]);
export const ProbeKindSchema = z.enum(["rfc8414", "oidc", "rfc9728", "authorize-dummy", "console"]);
export type ProbeKind = z.infer<typeof ProbeKindSchema>;
export interface ProbeCandidate {
  id: string; kind: ProbeKind; url: string; purpose: string;
  basis: "derived-from-candidate-origin" | "derived-from-documented-issuer" | "documented-in-source" | "advertised-by-confirmed-metadata";
  documentedIn?: string;
  issuer?: string;
  issuerStatus: z.infer<typeof IssuerStatusSchema>;
}
export const ObservationSchema = z.object({
  id: z.string(), candidateId: z.string(), kind: ProbeKindSchema, target: z.string(), method: z.literal("GET"),
  basis: z.string(), documentedIn: z.string().optional(),
  issuerStatus: IssuerStatusSchema,
  issuer: z.string().optional(),
  sanitizedInputs: z.record(z.string(), z.string()),
  timestampUtc: z.string(), timestampIst: z.string(), elapsedMs: z.number(),
  status: z.union([z.number(), z.string()]),
  responseExcerpt: z.string(), outcome: z.string(), stoppingPoint: z.string(), nextHumanAction: z.string(),
  finalUrl: z.string().optional(), redirectChain: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  purpose: z.string().optional(),
});
export type ProbeObservation = z.infer<typeof ObservationSchema>;

// ---- field assessment (preliminary; provisional until Phase 2B validation) ----
export const FindingSchema = z.object({
  id: z.string(), text: z.string(),
  evidence: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("source"), sourceId: z.string(), quote: z.string() }),
    z.object({ kind: z.literal("observation"), observationId: z.string() }),
  ]),
  publishedAt: z.string().optional(), effectiveAt: z.string().optional(), appliesTo: z.string().optional(),
});
export type Finding = z.infer<typeof FindingSchema>;
/** Which routes a rejected statement concerns, and what kind of restriction it could hide. */
export const REQUIREMENT_STAGES = ["registration", "testing", "production"] as const;
export const OPEN_KINDS = ["approval", "security_review", "prerequisite", "paid", "restriction", "cap"] as const;
export const OwnRouteSchema = z.enum(["own_test", "own_production"]);
/**
 * A statement code had to reject (its citation could not be matched) that could restrict a route. It is never shown and
 * never counts as evidence; the route stays open until separately validated evidence establishes the same requirement.
 */
export const OpenItemSchema = z.object({
  id: z.string(), routes: z.array(OwnRouteSchema).min(1), kind: z.enum(OPEN_KINDS),
  statement: z.string().max(300), sourceId: z.string().optional(), appliesTo: z.string().max(160).optional(),
}).strict();
export type OpenItem = z.infer<typeof OpenItemSchema>;
export const FieldSchema = z.object({
  field: z.enum(FIELD_IDS), title: z.string(), completionCondition: z.string(),
  status: z.enum(["supported", "partial", "unresolved"]),
  provisional: z.literal(true),
  checked: z.boolean(),
  components: z.array(z.object({ id: z.string(), label: z.string(), status: z.enum(["satisfied", "not_applicable", "missing"]), findingIds: z.array(z.string()) })),
  findings: z.array(FindingSchema),
  gap: z.object({ reason: z.string(), detail: z.string() }).optional(),
  openItems: z.array(OpenItemSchema).optional(),
});
export type FieldAssessment = z.infer<typeof FieldSchema>;

export const GapSchema = z.object({ field: z.enum(FIELD_IDS), reason: z.string(), consequential: z.boolean(), attempted: z.boolean() });
/** Text-free diagnostics of one model reply, as the provider reported them (never reply or refusal text). */
export const ReplyDiagnosticsSchema = z.object({ status: z.string().max(80).optional(), incompleteReason: z.string().max(80).optional(), servedModel: z.string().max(80).optional(), reasoningTokens: z.number().optional(), refusedByModel: z.boolean().optional() }).strict();
export const RoundSchema = z.object({ round: z.number(), kind: z.enum(["initial", "targeted", "gap"]), fields: z.array(z.string()), status: z.enum(["completed", "partial", "failed", "skipped"]), reason: z.string().optional(), httpRequests: z.number(), claudeCalls: z.number(), durationMs: z.number() });
export const PolicyItemSchema = z.object({ topic: z.string(), publishedAt: z.string().optional(), effectiveAt: z.string().optional(), appliesTo: z.string().optional(), sourceId: z.string(), quote: z.string() });

/** Bounded research diagnostics (no page text, no reply text): rejected citations and discovery decisions per stage. */
export const DiscoveryStageSchema = z.object({
  stage: z.string().max(40),
  offered: z.number(), recorded: z.number(), clipped: z.number(),
  /** Links or results dropped before ranking, by reason (already requested, in flight, not official, …). */
  dropped: z.record(z.string(), z.number()),
  entries: z.array(z.object({ url: z.string().max(160), decision: z.string().max(40), topic: z.string().max(20).optional(), score: z.number().optional(), outcome: z.string().max(40).optional(), sourceId: z.string().max(40).optional(), state: z.string().max(50).optional() })).max(30),
});
export const DiagnosticsSchema = z.object({
  citationIssues: z.array(z.object({ round: z.number(), field: z.string(), id: z.string().max(60), reason: z.string().max(60), component: z.string().max(80).optional(), sourceId: z.string().max(40).optional(), passages: z.array(z.string()).max(6).optional() })).max(24),
  citationIssuesClipped: z.number(),
  discovery: z.array(DiscoveryStageSchema).max(12),
  /** The one targeted search before the first assessment: ran (for which open questions) or skipped (why). */
  targetedSearch: z.object({ status: z.enum(["ran", "skipped"]), reason: z.string().max(40).optional(), topics: z.array(z.string().max(20)).max(6) }).optional(),
  /** What each assessment call was shown: sources considered, chosen (passages shown of total) and excluded. */
  assessments: z.array(z.object({
    round: z.number(), considered: z.number(),
    chosen: z.array(z.object({ id: z.string().max(40), chars: z.number(), shown: z.number(), total: z.number(), cut: z.boolean(), ids: z.string().max(400).optional() })).max(40),
    excluded: z.array(z.object({ id: z.string().max(40), reason: z.string().max(30) })).max(30),
  })).max(6).optional(),
  /** Each optional step considered: its estimated duration, when it was considered, and why it was refused if it was. */
  admissions: z.array(z.object({ step: z.string().max(20), ok: z.boolean(), reason: z.string().max(30).optional(), estMs: z.number(), atMs: z.number() })).max(12).optional(),
});
export type Diagnostics = z.infer<typeof DiagnosticsSchema>;
export type DiscoveryStage = z.infer<typeof DiscoveryStageSchema>;
export const MetricsSchema = z.object({
  elapsedMs: z.number(),
  http: z.object({ total: z.number(), retries: z.number(), byHost: z.record(z.string(), z.number()), maxInFlight: z.number(), dedupHits: z.number() }),
  claude: z.object({ calls: z.number(), searches: z.number(), nativeFetches: z.number(), inputTokens: z.number(), outputTokens: z.number(), estimatedUsd: z.number(), refused: z.number(), replies: z.array(ReplyDiagnosticsSchema.extend({ purpose: z.string().max(60) })).max(24).optional() }),
  composioRequests: z.number(),
  limits: z.record(z.string(), z.union([z.number(), z.string()])),
  diagnostics: DiagnosticsSchema.optional(),
});

export const EventSchema = z.object({ seq: z.number(), atMs: z.number(), at: z.string(), kind: z.string(), message: z.string(), data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional() });

export const ComposioStatusSchema = z.object({ status: z.enum(["disabled", "skipped", "ok", "failed"]), reason: z.string(), found: z.boolean().optional(), toolsCount: z.number().optional(), triggersCount: z.number().optional(), authSchemes: z.array(z.string()).optional() });

export const ResearchPacketSchema = z.object({
  schemaVersion: z.literal(1),
  runId: z.string(),
  status: z.enum(["complete", "partial", "identity_unresolved", "identity_ambiguous", "rejected_input", "cancelled", "deadline"]),
  provisional: z.literal(true),
  startedAt: z.string(), startedAtIst: z.string(), finishedAt: z.string(),
  identity: IdentitySchema,
  sources: z.array(SourceSchema),
  leads: z.array(LeadSchema),
  observations: z.array(ObservationSchema),
  structured: z.object({
    composio: ComposioStatusSchema,
    agentReadable: z.array(z.object({ url: z.string(), kind: z.enum(["llms.txt", "auth.md"]), found: z.boolean(), sourceId: z.string().optional() })),
  }),
  fields: z.array(FieldSchema).length(10),
  gaps: z.array(GapSchema),
  failures: z.array(z.object({ stage: z.string(), code: z.string(), message: z.string() })),
  skipped: z.array(z.object({ operation: z.string(), reason: z.string() })),
  rounds: z.array(RoundSchema),
  policy: z.array(PolicyItemSchema),
  metrics: MetricsSchema,
  events: z.array(EventSchema),
});
export type ResearchPacket = z.infer<typeof ResearchPacketSchema>;
