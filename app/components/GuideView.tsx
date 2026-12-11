// The verdict-first guide, composed from shared components for every guide type (reviewed, generated, shared). Everything is
// read from the stored guide and ledger; nothing is written, inferred or recomputed here.
import type { Snapshot } from "../../src/lib/persist/snapshot.ts";
import type { Guide } from "../../src/lib/guide/types.ts";
import { scenarioSummary } from "../../src/lib/guide/view.ts";
import { guideMarkdown } from "../../src/lib/guide/answers.ts";
import "./guide/guide.css";
import type { GuideCtx } from "./guide/ctx.ts";
import { Approvals } from "./guide/Approvals.tsx";
import { Checklists } from "./guide/Checklists.tsx";
import { ProviderQuestions } from "./guide/ProviderQuestions.tsx";
import { Decision } from "./guide/Decision.tsx";
import { Details } from "./guide/Details.tsx";
import { GuideHeader } from "./guide/GuideHeader.tsx";
import { HeadsUp } from "./guide/HeadsUp.tsx";
import { LaunchPath } from "./guide/LaunchPath.tsx";
import { Managed } from "./guide/Managed.tsx";
import { OpenQuestions } from "./guide/OpenQuestions.tsx";
import { Owners } from "./guide/Owners.tsx";
import { ScenarioPanel } from "./guide/ScenarioPanel.tsx";
import { WeTriedIt } from "./guide/WeTriedIt.tsx";
import { Icon } from "./guide/Icon.tsx";

interface Props { guide: Guide; snapshot: Snapshot; scenarioKey: string; basePath: string; curatedSlug?: string; reviewDue?: boolean }

export function GuideView({ guide, snapshot, scenarioKey, basePath, curatedSlug, reviewDue }: Props) {
  const ctx: GuideCtx = { guide, refs: snapshot.ledger.sourceRefs.map((r) => ({ id: r.id, url: r.url, class: r.class, ...(r.retrieval ? { retrieval: r.retrieval } : {}) })) };
  const today = new Date().toISOString().slice(0, 10);
  const { questions } = scenarioSummary(guide);
  const hasHeadsUp = (guide.upcomingPolicy?.length ?? 0) > 0;
  return (
    <div className="g-page">
      <article className="g-wrap g-root">
        <p className="g-back"><a href="/"><Icon name="arrow" size={14} />Check another application</a></p>
        <GuideHeader guide={guide} snapshot={snapshot} markdown={guideMarkdown(guide, ctx.refs)} {...(curatedSlug ? { curatedSlug } : {})} {...(reviewDue !== undefined ? { reviewDue } : {})} />
        <nav className="g-nav" aria-label="On this guide">
          <a href="#decision">Decision</a><a href="#path">Launch path</a><a href="#checklist">What to do</a><a href="#approvals">Who has to say yes</a><a href="#managed">Managed OAuth</a><a href="#tried">We tried it</a><a href="#details">Details</a>
        </nav>

        <div className="g-top">
          <Decision ctx={ctx} />
          <ScenarioPanel basePath={basePath} scenarioKey={scenarioKey} questions={questions} resultText={guide.verdict.sentence} />
          <Owners ctx={ctx} placement="stacked" />
        </div>

        <LaunchPath ctx={ctx} />
        <Checklists ctx={ctx} />
        <OpenQuestions ctx={ctx} />
        <ProviderQuestions ctx={ctx} />
        <div className={`g-row${hasHeadsUp ? " g-row--two" : ""}`}>
          <Approvals ctx={ctx} />
          {hasHeadsUp ? <HeadsUp ctx={ctx} today={today} /> : null}
        </div>
        <Managed ctx={ctx} />
        <WeTriedIt ctx={ctx} />
        <Details ctx={ctx} />
        <footer className="g-foot">Automated checks include one fallible AI support check; they are not human review or proof.</footer>
      </article>
    </div>
  );
}
