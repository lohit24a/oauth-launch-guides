// Homepage builders (Phase 4B). Server-side and pure: the demonstration and the library cards are computed from the reviewed
// guides with the existing buildGuide, launchPath and verdictParts. They add no rules, no claims and no wording of their
// own about a provider; they only choose which existing results to show. No ledger or quotation crosses to the browser
// except the one evidence example, and only because it is meant to be read.
import type { CuratedGuide } from "../curated/registry.ts";
import { reviewDue } from "../curated/registry.ts";
import { buildGuide } from "./build.ts";
import { demoKey } from "./demoKey.ts";
import { scenarioUrlFor } from "./scenarioUrl.ts";
import type { Guide } from "./types.ts";
import { displayText, evidenceView, initials, launchPath, scenarioSummary, verdictParts, type EvidenceViewModel, type NodeState, type PathNode } from "./view.ts";

const buildFor = (c: CuratedGuide, scenario: Record<string, string>): Guide | null => {
  const r = buildGuide(c.ledger, scenario, c.evaluationDate, { mode: "curated", reviewed: true });
  return r.kind === "guide" ? r.guide : null;
};

// ---------- the demonstration ----------
export interface DemoGate { state: NodeState; title: string; owners: string[]; detail?: string }
export interface DemoNode { id: PathNode["id"]; state: NodeState; title: string; detail: string; icon: PathNode["icon"]; gate?: DemoGate }
export interface DemoVariant { key: string; headline: string; more: string[]; blocker: string | null; next: string; nodes: DemoNode[]; notes: string[]; optional: string[]; assumptions: string[]; href: string; ended: boolean }
export interface DemoOption { id: string; label: string }
export interface DemoModel { slug: string; name: string; reviewedAt: string; capability: DemoOption[]; audience: DemoOption[]; variants: Record<string, DemoVariant>; defaultKey: string }

export { demoKey };

/** Every supported capability × audience variant of one reviewed guide (data handling stays undecided, as in the guide). */
export function demoModel(c: CuratedGuide): DemoModel | null {
  const base = buildFor(c, {});
  if (!base) return null;
  const qs = scenarioSummary(base).questions;
  const cap = qs.find((q) => q.id === "capability");
  const aud = qs.find((q) => q.id === "audience");
  if (!cap || !aud) return null;
  const variants: Record<string, DemoVariant> = {};
  for (const capability of [undefined, ...cap.options.map((o) => o.id)]) for (const audience of [undefined, ...aud.options.map((o) => o.id)]) {
    const scenario = { ...(capability ? { capability } : {}), ...(audience ? { audience } : {}) };
    const g = buildFor(c, scenario);
    if (!g) continue;
    const parts = verdictParts(g.verdict.sentence, g.identity.canonicalName);
    const path = launchPath(g);
    const key = demoKey(capability, audience);
    variants[key] = {
      key, headline: parts.headline, more: parts.more,
      blocker: g.verdict.biggestBlocker ? displayText(g.verdict.biggestBlocker.text, audience) : null,
      next: displayText(g.verdict.nextAction.text, audience),
      nodes: path.nodes.map((n) => ({ id: n.id, state: n.state, title: n.title, detail: displayText(n.detail, audience), icon: n.icon, ...(n.gate ? { gate: { state: n.gate.state, title: n.gate.title, owners: n.gate.owners, ...(n.gate.detail ? { detail: displayText(n.gate.detail, audience) } : {}) } } : {}) })),
      notes: path.notes.map((n) => n.text), optional: path.optional.map((o) => o.text),
      assumptions: g.assumptions.filter((a) => a.id.endsWith("_unanswered")).map((a) => a.text),
      href: scenarioUrlFor(`/guides/${c.slug}`, scenario), ended: path.ended,
    };
  }
  return { slug: c.slug, name: base.identity.canonicalName, reviewedAt: c.review.reviewedAt, capability: cap.options.map((o) => ({ id: o.id, label: o.full })), audience: aud.options.map((o) => ({ id: o.id, label: o.full })), variants, defaultKey: demoKey() };
}

// ---------- the library ----------
export const CARD_VERDICT_MAX = 240;
const ASKS: Record<string, string> = { capability: "what your agent needs to do", audience: "who connects", data: "how data is handled" };
export interface LibraryStage { title: string; state: NodeState; detail: string; gate?: { title: string; owners: string[] } }
export interface LibraryCard { slug: string; name: string; initials: string; reviewedAt: string; reviewDue: boolean; statement: string; stages: LibraryStage[]; verdict: { headline: string; more: string[] } | null; descriptive: string | null; href: string }

/** The verdict in full, or (when it is too long for a card) a descriptive preview. Never a shortened verdict. */
export function cardVerdict(sentence: string, name: string, questionIds: string[]): { verdict: { headline: string; more: string[] } | null; descriptive: string | null } {
  const p = verdictParts(sentence, name);
  const full = [p.headline, ...p.more].join(" ");
  if (full.length <= CARD_VERDICT_MAX) return { verdict: { headline: p.headline, more: p.more }, descriptive: null };
  const asks = questionIds.map((id) => ASKS[id]).filter(Boolean);
  const list = asks.length > 1 ? `${asks.slice(0, -1).join(", ")} and ${asks[asks.length - 1]}` : asks[0] ?? "the choices you make";
  return { verdict: null, descriptive: `The result depends on ${list}; open the guide for the decision and its conditions.` };
}

export function libraryCard(c: CuratedGuide, today: string): LibraryCard | null {
  const g = buildFor(c, {});
  if (!g) return null;
  const qs = scenarioSummary(g).questions;
  const noun = (id: string, n: number) => (id === "capability" ? `${n} capabilities` : id === "audience" ? `${n} audiences` : "data handling");
  const parts = qs.map((q) => noun(q.id, q.options.length));
  const joined = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] ?? "your choices";
  const path = launchPath(g);
  const stages = path.nodes.filter((n) => n.id !== "credentials").map((n): LibraryStage => ({ title: n.title, state: n.state, detail: displayText(n.detail, g.scenario.audience), ...(n.gate ? { gate: { title: n.gate.title, owners: n.gate.owners } } : {}) }));
  return {
    slug: c.slug, name: g.identity.canonicalName, initials: initials(g.identity.canonicalName), reviewedAt: c.review.reviewedAt, reviewDue: reviewDue(c, today),
    statement: `Shows how ${joined} change what you can test, what needs approval and what blocks launch.`,
    stages, ...cardVerdict(g.verdict.sentence, g.identity.canonicalName, qs.map((q) => q.id)), href: `/guides/${c.slug}`,
  };
}

// ---------- the evidence example ----------
export interface EvidenceExample { slug: string; name: string; view: EvidenceViewModel; href: string }
/** One real quotation behind the guide's biggest blocker, read through the same evidence view the guide uses. */
export function evidenceExample(c: CuratedGuide): EvidenceExample | null {
  const g = buildFor(c, {});
  if (!g) return null;
  const refs = c.ledger.sourceRefs.map((r) => ({ id: r.id, url: r.url, class: r.class }));
  for (const id of g.verdict.biggestBlocker?.claimIds ?? []) {
    const view = evidenceView({ ...g, evidence: { ...g.evidence, claims: g.evidence.claims } }, refs, id);
    if (view && view.items.some((i) => i.kind === "quote" && i.url)) return { slug: c.slug, name: g.identity.canonicalName, view, href: `/guides/${c.slug}#decision` };
  }
  return null;
}
