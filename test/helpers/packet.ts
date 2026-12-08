// Synthetic research packets for the evidence/decision tests. No network, no model. The provider is fictional.
import { createHash } from "node:crypto";
import { FIELD_IDS, FIELD_SPECS, ResearchPacketSchema, type FieldAssessment, type Identity, type PacketSource, type ProbeObservation, type ResearchPacket } from "../../src/lib/research/types.ts";

export const T = {
  review: "Production apps require a mandatory review by the Acme team before launch.",
  wait: "The review usually takes 5 to 10 business days.",
  eligibility: "There are no eligibility restrictions for public apps.",
  free: "Registration is free and the API has no usage fees.",
  scopes: "Scopes include mail.send and mail.read.",
  future: "Starting March 3, 2027 all new apps must complete a security assessment.",
  noReview: "Apps in test mode do not require any review.",
  register: "Create an application in the developer console to receive a client id.",
  partner: "Access to the Partner API is restricted to approved partners.",
  gone: "The legacy sign-in route is not available for new apps.",
  pkce: "Public clients use the authorization code flow with PKCE.",
  prereq: "You must publish a privacy policy URL before submitting for review.",
  paid: "Production access requires the Team plan at $25 per month.",
  third: "Acme reviews reportedly took about 3 weeks (blog post, 2026-08-01).",
};
export const OFFICIAL_TEXT = [T.review, T.wait, T.eligibility, T.free, T.scopes, T.future, T.noReview, T.register, T.partner, T.gone, T.pkce, T.prereq, T.paid].join(" ");

export function mkSource(id: string, text: string, cls: PacketSource["classification"]["class"] = "official", url = `https://acme.test/docs/${id}`): PacketSource {
  return {
    id, url, finalUrl: url, aliases: [], classification: { class: cls, basis: "test" }, sourceType: "html", httpStatus: 200, contentType: "text/html",
    retrievedAt: "2026-12-06T10:00:00.000Z", retrievedAtIst: "2026-12-06 15:30 IST", text, textSha256: createHash("sha256").update(text).digest("hex"),
    textBytes: text.length, bodyBytes: text.length, truncated: false, links: [], pageMeta: {},
    retention: { purpose: "verification", republish: "review-required", restricted: false },
    provenance: { method: "direct-fetch", requestedBy: "test", elapsedMs: 10, redirectChain: [] },
  };
}

export function mkObservation(id: string, kind: ProbeObservation["kind"], status: number | string, target: string, over: Partial<ProbeObservation> = {}): ProbeObservation {
  return {
    id, candidateId: `cand-${id}`, kind, target, method: "GET", basis: "derived-from-candidate-origin", issuerStatus: "unconfirmed", sanitizedInputs: {},
    timestampUtc: "2026-12-06T10:01:00.000Z", timestampIst: "2026-12-06 15:31 IST", elapsedMs: 120, status,
    responseExcerpt: "", outcome: `observed: HTTP ${status}; no parseable metadata. Absence of metadata is not evidence that OAuth is unsupported.`,
    stoppingPoint: "No metadata at the probed URL.", nextHumanAction: "Rely on provider documentation for endpoints.", ...over,
  };
}

export function unresolvedField(field: (typeof FIELD_IDS)[number], reason = "no_supported_evidence"): FieldAssessment {
  const s = FIELD_SPECS[field];
  return { field, title: s.title, completionCondition: s.condition, status: "unresolved", provisional: true, checked: true, components: s.components.map((c) => ({ id: c.id, label: c.label, status: "missing" as const, findingIds: [] })), findings: [], gap: { reason, detail: `No supported evidence for: ${s.condition}.` } };
}

export const SRC = { official: "src_aaaaaaaaaaaa", other: "src_bbbbbbbbbbbb", third: "src_cccccccccccc", unverified: "src_dddddddddddd" } as const;

export function mkIdentity(over: Partial<Identity> = {}): Identity {
  return { status: "resolved", input: { raw: "Acme", kind: "name" }, canonicalName: "Acme", provider: "Acme Inc", homepageUrl: "https://acme.test/", entityKey: "acme.test", officialHosts: ["acme.test"], officialApexes: ["acme.test"], officialPathPrefixes: [], oauthEvidence: "found", assumptions: [], candidates: [], discarded: [], evidence: [SRC.official], ...over };
}

/**
 * The default provider's official sentences and the third-party report as research findings, as a real assessment would
 * hand them on: normalization cites only passages it was shown (KB-GROUND-01), so the fixture must show them.
 */
function evidenceFindings(sources: PacketSource[]): FieldAssessment {
  const f = unresolvedField("human_handover");
  let n = 0;
  const findings = sources.filter((s) => s.classification.class !== "unverified" && s.id !== SRC.other).flatMap((s) => s.text.split(/(?<=\.)\s+(?=[A-Z])/).filter(Boolean).map((q) => ({ id: `E${++n}`, text: q, evidence: { kind: "source" as const, sourceId: s.id, quote: q } })));
  return { ...f, status: "partial", findings, gap: { reason: "components_missing:stopping_points,next_action", detail: "Not yet established: stopping points; next action." } };
}

export function makePacket(over: { status?: ResearchPacket["status"]; identity?: Partial<Identity>; sources?: PacketSource[]; observations?: ProbeObservation[]; composio?: ResearchPacket["structured"]["composio"]; elapsedMs?: number; claudeCalls?: number } = {}): ResearchPacket {
  const sources = over.sources ?? [mkSource(SRC.official, OFFICIAL_TEXT), mkSource(SRC.other, "Unrelated page about billing and invoices for enterprise customers only."), mkSource(SRC.third, T.third, "third-party", "https://blog.example/acme-review"), mkSource(SRC.unverified, "Some unverified page says Acme needs no review at all.", "unverified", "https://forum.example/acme")];
  const fields = FIELD_IDS.map((f) => (f === "human_handover" && !over.sources ? evidenceFindings(sources) : unresolvedField(f)));
  const packet = {
    schemaVersion: 1 as const, runId: "run-test", status: over.status ?? "partial", provisional: true as const,
    startedAt: "2026-12-06T10:00:00.000Z", startedAtIst: "2026-12-06 15:30 IST", finishedAt: "2026-12-06T10:02:00.000Z",
    identity: mkIdentity(over.identity), sources, leads: [],
    observations: over.observations ?? [mkObservation("O-1", "rfc8414", 404, "https://acme.test/.well-known/oauth-authorization-server"), mkObservation("O-2", "oidc", 404, "https://acme.test/.well-known/openid-configuration")],
    structured: { composio: over.composio ?? { status: "disabled" as const, reason: "disabled_by_default_reuse_rights_unresolved" }, agentReadable: [] },
    fields, gaps: [], failures: [], skipped: [], rounds: [], policy: [],
    metrics: { elapsedMs: over.elapsedMs ?? 60_000, http: { total: 10, retries: 0, byHost: {}, maxInFlight: 2, dedupHits: 0 }, claude: { calls: over.claudeCalls ?? 6, searches: 5, nativeFetches: 0, inputTokens: 1, outputTokens: 1, estimatedUsd: 0.05, refused: 0 }, composioRequests: 0, limits: {} },
    events: [],
  };
  return ResearchPacketSchema.parse(packet);
}
