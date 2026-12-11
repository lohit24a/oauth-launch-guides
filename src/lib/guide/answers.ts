// The first screen's direct answers, the testing and launch checklists, the questions to send the provider and the
// Markdown copy. All read from the stored guide: no new facts, no model call and no decision of their own.
import { gapRoutes } from "../evidence/openItems.ts";
import { matchWhen } from "./scenario.ts";
import { documentedAbsence, formatRange, reviewStages } from "./present.ts";
import { SHORT, launchLabel } from "./render.ts";
import type { Guide, Ref, RouteResult, Verdict } from "./types.ts";
import { displayText, officialLink, type SourceRefLike } from "./view.ts";

export type Tone = "yes" | "conditions" | "no" | "open";
const TONE: Record<Verdict, Tone> = { self_service: "yes", conditional: "conditions", approval_required: "conditions", restricted_access: "no", not_supported: "no", unknown: "open" };
const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export interface Answer { question: string; answer: string; tone: Tone; claimIds: string[] }

const idsOf = (refs: Array<Ref | undefined>) => [...new Set(refs.flatMap((r) => r?.claimIds ?? []))];
const sentence = (t: string) => (/[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);
const joined = (refs: Ref[], max = 3) => `${refs.slice(0, max).map((r) => (r.trigger ? `Only if ${r.trigger}: ${sentence(r.text)}` : sentence(r.text))).join(" ")}${refs.length > max ? ` (${refs.length - max} more below.)` : ""}`;
const uniqueRefs = (refs: Ref[]) => { const seen = new Set<string>(); return refs.filter((r) => { const k = r.claimIds.join(); return !seen.has(k) && !!seen.add(k); }); };

function registration(g: Guide): Answer {
  const question = "Can I register an app?";
  const credential = g.routes[1]!.credential ?? g.routes[0]!.credential;
  if (!credential) return { question, answer: "No way to create app credentials was established from the pages read.", tone: "open", claimIds: [] };
  const publicClient = g.evidence.claims.find((c) => c.id === credential.claimIds[0])?.gate?.mechanism === "public_client";
  // knowing where to register is not the same as being allowed to use it
  const closed = g.routes.slice(0, 2).find((r) => r.verdict === "restricted_access" || r.verdict === "not_supported");
  if (closed) return { question, answer: `${closed.verdict === "restricted_access" ? "Access is restricted (see below)." : "Not for every use: a route is not supported (see below)."} Registration: ${sentence(credential.text)}`, tone: "conditions", claimIds: credential.claimIds };
  return { question, answer: `${publicClient ? "No registration is needed." : "Yes."} ${sentence(credential.text)}`, tone: "yes", claimIds: credential.claimIds };
}

/** What one route's verdict means for the person, with the statements it rests on. */
function stageAnswer(g: Guide, question: string, route: "own_test" | "own_production", r: RouteResult): Answer {
  const say = (answer: string, tone: Tone, refs: Array<Ref | undefined>): Answer => ({ question, answer: displayText(answer, g.scenario.audience), tone, claimIds: idsOf(refs) });
  // the statement that this stage is open, in the sources' own terms (a sandbox, test accounts, anyone may build):
  // only one this route's own verdict rests on, that applies to the selection and opens the route
  const opens = g.evidence.claims.filter((c) => r.claimIds.includes(c.id) && c.validation.outcome === "validated" && c.label !== "Unknown" && c.policy.status === "current"
    && matchWhen(c.conditions?.when, g.scenario) === "match" && !c.gate?.trigger && c.gate?.mechanism !== "personal_token" && c.gate?.mechanism !== "api_key");
  const openUse = opens.find((c) => c.component === "eligibility_gates" && c.componentStatus === "not_applicable");
  const documented = route === "own_test" ? opens.find((c) => c.component === "test_access") ?? openUse : openUse;
  const documentedRef = documented && { text: documented.text, claimIds: [documented.id] };
  // when the answers still decide this stage (reviewed guides), say so exactly as the headline does
  const perAnswer = g.byAnswer?.find((s) => s.stage === (route === "own_test" ? "test_ready" : "production_ready"));
  if (perAnswer) {
    const verdicts = [...new Set(perAnswer.outcomes.map((o) => o.verdict))];
    if (verdicts.length > 1) return say(`Depends on your answers: ${verdicts.map((v) => SHORT[v]).join(", or ")}. Answer the questions to see which applies.`, "conditions", []);
    // only a requirement every answer has is stated; the others belong to particular answers
    const all = uniqueRefs(perAnswer.outcomes.flatMap((o) => o.requirements));
    const always = all.filter((x) => perAnswer.outcomes.every((o) => o.requirements.some((y) => y.claimIds.join() === x.claimIds.join())));
    if (verdicts[0] !== r.verdict) return say(`${upper(SHORT[verdicts[0]!])}${always.length ? `: ${joined(always)}` : "."}${all.length > always.length ? " Other requirements depend on your answers." : ""}`, TONE[verdicts[0]!], always);
  }
  switch (r.verdict) {
    case "self_service": {
      const open = documentedRef ?? r.noApprovalStated ?? r.exemptions?.[0];
      const unless = r.conditional.filter((x) => x.trigger);
      return say(`${open ? `Yes. ${sentence(open.text)}` : "Yes. No approval is identified in the sources."}${unless.length ? ` ${joined(unless, 2)}` : ""}`, "yes", [open, ...unless]);
    }
    case "conditional": {
      const needs = uniqueRefs([...r.prerequisites, ...r.conditional]);
      return say(needs.length ? `Yes, with conditions: ${joined(needs)}` : "Yes, with conditions (see below).", "conditions", needs);
    }
    case "approval_required": return say(r.approvals.length ? `Only after approval: ${joined(r.approvals, 2)}` : "Only after approval (see below).", "conditions", r.approvals);
    case "restricted_access": {
      const gate = r.blockers[0] ?? r.approvals[0];
      return say(gate ? `Only with restricted access: ${sentence(gate.text)}` : "Only with restricted access.", "no", [gate]);
    }
    case "not_supported": return say(r.blockers[0] ? `No. ${sentence(r.blockers[0].text)}` : "No. This route is not supported.", "no", [r.blockers[0]]);
    default: {
      // what is documented, then the specific thing still open: never a bare "unknown"
      const gap = g.evidence.claims.find((c) => c.label === "Unknown" && gapRoutes(c.gap).includes(route));
      const parts = ["Not established yet.", ...(documented ? [`Documented: ${sentence(documented.text)}`] : []), ...(gap ? [`Still open: ${sentence(gap.text)}`] : [])];
      return say(parts.join(" "), "open", [documentedRef, gap && { text: "", claimIds: [gap.id] }]);
    }
  }
}

function usersQuestion(g: Guide): string {
  return g.scenario.integration === "own" || g.scenario.audience === "organization" ? "Can my organisation use it?" : g.scenario.integration === "client" ? "Can my client use it?" : "Can my users connect?";
}

function waiting(g: Guide): Answer {
  const question = "How long will approval take?";
  const known = (["test_ready", "production_ready"] as const).flatMap((k) => {
    const t = g.timelines[k];
    return t.providerWait.status === "range" ? [{ text: `${k === "test_ready" ? "Testing" : launchLabel(g.scenario.audience)}: ${formatRange(t.providerWait.min, t.providerWait.max, t.providerWait.unit)} of external waiting.`, claimIds: t.claimIds }] : [];
  });
  if (known.length) return { question, answer: known.map((k) => k.text).join(" "), tone: "yes", claimIds: idsOf(known) };
  const absent = documentedAbsence(g, "waiting_range");
  if (absent) return { question, answer: sentence(absent.text), tone: "open", claimIds: absent.claimIds };
  const part = reviewStages(g)[0];
  if (part) return { question, answer: `No total review time is stated. One stated stage: ${sentence(part.text)}`, tone: "open", claimIds: part.claimIds };
  return { question, answer: "No review time found in the official pages researched.", tone: "open", claimIds: [] };
}

export function quickAnswers(g: Guide): Answer[] {
  const [test, prod] = [g.routes[0]!, g.routes[1]!];
  const changes = uniqueRefs([...test.conditional, ...prod.conditional]).filter((r) => r.trigger);
  return [
    registration(g),
    stageAnswer(g, "Can I test now?", "own_test", test),
    stageAnswer(g, usersQuestion(g), "own_production", prod),
    ...(changes.length ? [{ question: "What would change this?", answer: displayText(`${changes.slice(0, 3).map((r) => `If ${r.trigger}: ${sentence(r.text)}`).join(" ")}${changes.length > 3 ? ` (${changes.length - 3} more below.)` : ""}`, g.scenario.audience), tone: "conditions" as const, claimIds: idsOf(changes) }] : []),
    waiting(g),
  ];
}

export interface CheckItem { text: string; owner: string; condition?: string; claimIds: string[]; link: { href: string; label: string } | null }
const OWNER_OF: Record<string, string> = { provider: "The provider", customer_admin: "Your customer's administrator", end_user: "Each user" };

/** What has to happen before testing, and before launch, who does it, and the official page that says so. */
export function checklists(g: Guide, refs: SourceRefLike[]): Array<{ stage: string; items: CheckItem[] }> {
  const credential = g.routes[1]!.credential ?? g.routes[0]!.credential;
  return ([["Testing", g.routes[0]!], [launchLabel(g.scenario.audience), g.routes[1]!]] as const).map(([stage, r]) => {
    const rows: Array<[Ref, string]> = [
      ...(credential && stage === "Testing" ? [[credential, "You"] as [Ref, string]] : []),
      ...r.prerequisites.map((x): [Ref, string] => [x, OWNER_OF[x.approver ?? ""] ?? "You"]),
      ...r.blockers.map((x): [Ref, string] => [x, OWNER_OF[x.approver ?? ""] ?? "The provider"]),
      ...r.approvals.map((x): [Ref, string] => [x, OWNER_OF[x.approver ?? ""] ?? "Approver not stated"]),
      ...r.conditional.map((x): [Ref, string] => [x, OWNER_OF[x.approver ?? ""] ?? "You"]),
    ];
    const seen = new Set<string>();
    const items = rows.filter(([x]) => { const k = x.claimIds.join(); return !seen.has(k) && !!seen.add(k); })
      .map(([x, owner]) => ({ text: displayText(x.text, g.scenario.audience), owner, ...(x.trigger ? { condition: x.trigger } : {}), claimIds: x.claimIds, link: officialLink(g, refs, x.claimIds) }));
    return { stage, items };
  });
}

export interface ProviderQuestion { question: string; claimIds: string[] }
const ASK: Record<string, string> = {
  no_route_viability_evidence: "Can we register our own OAuth app for your API, and where do we do it?",
  no_testing_access_statement: "Can a new app be tested with our own account before any review or approval?",
  no_public_use_statement: "Which review or approval does an app need before other people can connect to it?",
  setup_requirements_not_assessed: "Are there any accounts, paid plans or approvals needed before we can register and test an app?",
  prerequisite_without_viability_evidence: "Once the documented prerequisite is met, can a new app use this route?",
};

/** An unverified requirement, asked in the provider's terms (what their page mentions), not in ours. */
function aboutGap(text: string): string {
  const m = text.match(/^(.+?) is mentioned(?: on (https:\/\/\S+))? but could not be verified\.$/);
  if (!m) return "Is there another requirement before launch, and what does it involve?";
  return `Your documentation${m[2] ? ` (${m[2]})` : ""} mentions ${m[1]!.charAt(0).toLowerCase()}${m[1]!.slice(1)}. Does it apply to our app, and what does it involve?`;
}

/** One question for each thing the research could not settle, ready to send. */
export function providerQuestions(g: Guide): ProviderQuestion[] {
  const out: ProviderQuestion[] = [];
  for (const [i, r] of [g.routes[0]!, g.routes[1]!].entries()) {
    // a stage the answers decide is not a question for the provider
    if (r.verdict !== "unknown" || g.byAnswer?.some((s) => s.stage === (i === 0 ? "test_ready" : "production_ready"))) continue;
    const route = i === 0 ? "own_test" : "own_production";
    for (const reason of r.reasons) {
      if (ASK[reason]) out.push({ question: ASK[reason]!, claimIds: [] });
      const scope = reason.match(/^coverage_missing:scope_classification\.(.+)$/)?.[1];
      if (scope) out.push({ question: `Which permission or scope does an app need to ${scope.replace(/_/g, " ")}?`, claimIds: [] });
    }
    for (const gap of g.evidence.claims.filter((c) => c.label === "Unknown" && gapRoutes(c.gap).includes(route))) {
      out.push({ question: aboutGap(gap.text), claimIds: [gap.id] });
    }
  }
  const approvals = [...g.routes[0]!.approvals, ...g.routes[1]!.approvals];
  const timed = (["test_ready", "production_ready"] as const).some((k) => g.timelines[k].providerWait.status === "range");
  if (approvals.length && !timed && !documentedAbsence(g, "waiting_range")) out.push({ question: "How long does your review or approval usually take?", claimIds: idsOf(approvals) });
  const seen = new Set<string>();
  return out.filter((q) => !seen.has(q.question) && !!seen.add(q.question));
}

/** Source text is never allowed to become Markdown of its own (a link, a heading or a new list item). */
const plain = (t: string) => t.replace(/\s+/g, " ").replace(/\\/g, "\\\\").replace(/[[\]]/g, (c) => `\\${c}`).replace(/</g, "&lt;").trim();

export function guideMarkdown(g: Guide, refs: SourceRefLike[]): string {
  const name = plain(g.identity.canonicalName);
  const aud = g.scenario.audience;
  const lines: string[] = [
    `# ${name}: OAuth launch guide`,
    "",
    `Evaluated ${g.evaluationDate}. ${g.reviewStatus === "reviewed" ? "Reviewed by a person." : "AI-generated, not reviewed by a person."}`,
    "",
    plain(g.verdict.sentence),
    "",
    `**Biggest blocker:** ${g.verdict.biggestBlocker ? plain(displayText(g.verdict.biggestBlocker.text, aud)) : "No blocker was established by validated evidence."}`,
    "",
    `**Next action:** ${plain(displayText(g.verdict.nextAction.text, aud))}`,
    "",
    "## Quick answers",
    "",
    ...quickAnswers(g).map((a) => `- **${a.question}** ${plain(a.answer)}`),
  ];
  for (const list of checklists(g, refs)) {
    lines.push("", `## ${list.stage} checklist`, "");
    lines.push(...(list.items.length ? list.items.map((i) => `- [ ] ${plain(i.text)} (${i.owner}${i.condition ? `; only if ${plain(i.condition)}` : ""})${i.link ? ` ${i.link.href}` : ""}`) : ["Nothing was established for this stage."]));
  }
  const questions = providerQuestions(g);
  if (questions.length) lines.push("", `## Questions for ${plain(g.identity.provider ?? g.identity.canonicalName)}`, "", ...questions.map((q, i) => `${i + 1}. ${plain(q.question)}`));
  const cited = new Set(g.evidence.claims.filter((c) => c.validation.outcome === "validated").flatMap((c) => c.evidence.flatMap((e) => (e.kind === "source" ? [e.sourceId] : []))));
  const sources = [...new Set(refs.filter((r) => r.class === "official" && cited.has(r.id) && r.url.startsWith("https://")).map((r) => r.url))];
  if (sources.length) lines.push("", "## Official sources", "", ...sources.map((u) => `- ${u.replace(/\s/g, "%20")}`));
  return `${lines.join("\n")}\n`;
}
