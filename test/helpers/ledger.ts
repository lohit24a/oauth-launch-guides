// Ledger builder for the decision-engine tests (claims are supplied already validated; no model, no network).
import { deriveFields } from "../../src/lib/evidence/fields.ts";
import type { Claim, Ledger, ObservationRef, Rejected } from "../../src/lib/evidence/ledger.ts";
import { SEMANTIC_DISCLAIMER } from "../../src/lib/evidence/ledger.ts";
import type { ResearchPacket } from "../../src/lib/research/types.ts";
import { mkClaim } from "./claims.ts";

export function mkLedger(claims: Claim[], over: { rejected?: Rejected[]; conflicts?: Ledger["conflicts"]; observationRefs?: ObservationRef[]; composio?: ResearchPacket["structured"]["composio"]; identity?: Partial<Ledger["identity"]> } = {}): Ledger {
  return {
    schemaVersion: 1, ledgerId: "L-test", packetRunId: "run-test", packetStatus: "partial", builtAt: "2026-12-06T10:00:00.000Z", builtAtIst: "2026-12-06 15:30 IST", evaluationDate: "2026-12-06",
    identity: { status: "resolved", canonicalName: "Acme", provider: "Acme Inc", homepageUrl: "https://acme.test/", entityKey: "acme.test", officialHosts: ["acme.test"], candidates: [], ...over.identity },
    claims, rejected: over.rejected ?? [], conflicts: over.conflicts ?? [], sourceRefs: [], observationRefs: over.observationRefs ?? [],
    fields: deriveFields(claims), lookups: { composio: over.composio ?? { status: "disabled", reason: "disabled_by_default_reuse_rights_unresolved" } },
    pipeline: {
      normalization: { status: "ok", model: "test", elapsedMs: 1, inputTokens: 1, outputTokens: 1, usd: 0 },
      semantic: { status: "ok", checked: claims.length, method: "ai_batch_check", disclaimer: SEMANTIC_DISCLAIMER, elapsedMs: 1, inputTokens: 1, outputTokens: 1, usd: 0 },
    },
  };
}

/** A validated descriptive claim that covers one field component. */
export function cover(field: Claim["field"], component: string, text = `Established: ${component}.`): Claim {
  return mkClaim({ field, topic: field === "testing" ? "test_access" : "descriptive", critical: false, text, component, componentStatus: "satisfied" });
}

/** The two testing-field components, so the own_test route has critical-field coverage. */
export const testingCoverage = (): Claim[] => [cover("testing", "test_access"), cover("testing", "test_blockers")];
