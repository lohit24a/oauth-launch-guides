// A scripted model for the ledger pipeline: normalization returns model-shaped claims; the semantic check judges by claim id.
import type { LlmCall, LlmReply } from "../../src/lib/claude/port.ts";
import { FakeLlm, cite, reply } from "./llm.ts";
import { SRC, T } from "./packet.ts";

/**
 * Claims written with readable quotes, turned into what a careful model now returns: the ids of the passages the
 * prompt showed for each quote. A quote the prompt never showed becomes an empty citation (and is rejected by code).
 */
export function asCited(user: string, claims: unknown[]): unknown[] {
  return claims.map((c) => {
    const o = c as { evidence?: Array<{ sourceId?: string; quote?: string; passages?: string[] }> };
    if (!Array.isArray(o.evidence)) return c;
    return { ...o, evidence: o.evidence.map((e) => (Array.isArray(e.passages) ? e : { passages: cite(user, e.sourceId ?? "", e.quote ?? "") })) };
  });
}

export const NONE_GATE = { kind: "none", route: "any", requirement: "", optional: false, stage: "none", total: false, rangeMin: 0, rangeMax: 0, rangeUnit: "none", capabilityId: "", scopes: [] as string[], property: 0, value: "none" };
export const gate = (over: Record<string, unknown>) => ({ ...NONE_GATE, ...over });

export function mc(over: Record<string, unknown> = {}) {
  return { key: "n", field: "production", topic: "descriptive", text: "x", evidence: [{ kind: "source", sourceId: SRC.official, quote: T.review }], gate: NONE_GATE, component: "", componentStatus: "satisfied", appliesTo: "", when: { capability: [], audience: [], data: [] }, policy: { status: "current", publishedAt: "", effectiveAt: "", supersededByKey: "" }, findingId: "", ...over };
}
const q = (quote: string) => [{ kind: "source", sourceId: SRC.official, quote }];

/** A realistic set of model-normalized claims over the synthetic provider text. */
export function standardClaims() {
  return [
    mc({ key: "appr", field: "production", topic: "gate", text: "A mandatory review by the provider precedes production launch.", evidence: q(T.review), gate: gate({ kind: "mandatory_approval", route: "own_production" }), component: "mandatory_approval" }),
    mc({ key: "wait", field: "time", topic: "timeline", text: "The review usually takes 5 to 10 business days.", evidence: q(T.wait), gate: gate({ kind: "wait_time", route: "own_production", stage: "production_ready", total: true, rangeMin: 5, rangeMax: 10, rangeUnit: "business_days" }), component: "waiting_range" }),
    mc({ key: "elig", field: "production", topic: "descriptive", text: "No eligibility restrictions apply to public apps.", evidence: q(T.eligibility), component: "eligibility_gates", componentStatus: "not_applicable" }),
    mc({ key: "send", field: "capabilities", topic: "scope_mapping", text: "Sending mail uses the mail.send scope.", evidence: q(T.scopes), gate: gate({ kind: "scope_mapping", route: "any", capabilityId: "send", scopes: ["mail.send"] }), component: "scope_mappings" }),
    mc({ key: "read", field: "capabilities", topic: "scope_mapping", text: "Reading mail uses the mail.read scope.", evidence: q(T.scopes), gate: gate({ kind: "scope_mapping", route: "any", capabilityId: "read", scopes: ["mail.read"] }), component: "scope_mappings" }),
    mc({ key: "reg", field: "registration", topic: "registration_path", text: "Create an application in the developer console to get a client id.", evidence: q(T.register), component: "registration_path" }),
    mc({ key: "t-av", field: "testing", topic: "gate", text: "An app can be created in the console and used in test mode.", evidence: q(T.register), gate: gate({ kind: "route_available", route: "own_test" }) }),
    mc({ key: "t-na", field: "testing", topic: "gate", text: "Apps in test mode need no review.", evidence: q(T.noReview), gate: gate({ kind: "no_approval_required", route: "own_test" }), component: "test_blockers" }),
    mc({ key: "t-acc", field: "testing", topic: "test_access", text: "Test access only needs an app created in the console.", evidence: q(T.register), component: "test_access" }),
    mc({ key: "pre", field: "production", topic: "gate", text: "A privacy policy URL is required before review.", evidence: q(T.prereq), gate: gate({ kind: "prerequisite", route: "own_production", requirement: "privacy_policy" }) }),
    mc({ key: "p-av", field: "production", topic: "gate", text: "Production apps are created in the same developer console.", evidence: q(T.register), gate: gate({ kind: "route_available", route: "own_production" }) }),
    mc({ key: "fut", field: "production", topic: "gate", text: "New apps must complete a security assessment from March 3, 2027.", evidence: q(T.future), gate: gate({ kind: "security_assessment", route: "own_production" }), policy: { status: "upcoming", publishedAt: "", effectiveAt: "March 3, 2027", supersededByKey: "" } }),
  ];
}

export interface ModelScript {
  claims?: unknown[];
  normalize?: "ok" | "fail" | "garbage";
  semantic?: "pass" | "fail" | "garbage" | ((claimId: string, block: string) => Partial<Record<string, string>>);
}
export const ids = (user: string) => [...user.matchAll(/^CLAIM (C-[0-9a-f]{8})/gm)].map((m) => m[1]!);

export function ledgerModel(s: ModelScript = {}) {
  return new FakeLlm((c: LlmCall): LlmReply => {
    if (c.purpose === "normalization") {
      if (s.normalize === "fail") return reply({ ok: false, text: "", error: "boom" });
      if (s.normalize === "garbage") return reply({ text: "not json" });
      return reply({ text: JSON.stringify({ claims: asCited(c.user, s.claims ?? standardClaims()) }), usage: { inputTokens: 9000, outputTokens: 2500, searches: 0, fetches: 0 }, usd: 0.003, elapsedMs: 4000 });
    }
    if (c.purpose === "semantic_check") {
      if (s.semantic === "fail") return reply({ ok: false, text: "", error: "timeout" });
      if (s.semantic === "garbage") return reply({ text: "nope" });
      const blocks = c.user.split(/\n\n(?=CLAIM )/);
      const results = ids(c.user).map((id, i) => {
        const custom = typeof s.semantic === "function" ? s.semantic(id, blocks[i] ?? "") : {};
        return { claimId: id, textSupported: "yes", structureSupported: "yes", applicability: "ok", dates: "ok", note: "", ...custom };
      });
      const pairs = [...c.user.matchAll(/^PAIR (P\d+)/gm)].map((m) => ({ pairId: m[1]!, sameRequirement: "yes" }));
      return reply({ text: JSON.stringify({ results, pairs }), usage: { inputTokens: 12000, outputTokens: 1500, searches: 0, fetches: 0 }, usd: 0.002, elapsedMs: 3000 });
    }
    return reply({ ok: false, text: "", error: `unexpected purpose ${c.purpose}` });
  });
}
