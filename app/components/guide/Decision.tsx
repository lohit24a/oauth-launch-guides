// The primary decision area: the verdict (stage statements as the headline, qualifications quieter beneath), the biggest
// blocker, the next action, a compact at-a-glance row of timing and, on a wide screen, the approval owners beneath it (on a phone the
// owners come after the scenario instead, see Owners). Everything comes from the validated guide
// for the selected scenario; nothing is recomputed and no sentence is rewritten.
import { displayText, glance, officialLink, scenarioSummary, verdictParts } from "../../../src/lib/guide/view.ts";
import { WHO_CHOICES } from "../../../src/lib/guide/who.ts";
import type { GuideCtx } from "./ctx.ts";
import { Evidence } from "./Evidence.tsx";
import { Owners } from "./Owners.tsx";
import { QuickAnswers } from "./QuickAnswers.tsx";
import { Icon } from "./Icon.tsx";
import { Track } from "./Track.tsx";

const SHORT_PROMPT: Record<string, string> = { capability: "What it needs to do", audience: "Who connects", data: "Data handling", integration: "For" };

export function Decision({ ctx }: { ctx: GuideCtx }) {
  const g = ctx.guide;
  const aud = g.scenario.audience;
  const parts = verdictParts(g.verdict.sentence, g.identity.canonicalName);
  const blocker = g.verdict.biggestBlocker;
  const next = g.verdict.nextAction;
  const link = officialLink(g, ctx.refs, next.claimIds);
  const { questions } = scenarioSummary(g);
  const answered = questions.filter((q) => q.selectedId !== null);
  const at = glance(g);
  // the choice made on the search form is named even when nothing in the evidence turned out to depend on it
  const chosen = g.scenario.integration && !answered.some((q) => q.id === "integration") ? WHO_CHOICES.find((w) => w.id === g.scenario.integration)?.label : undefined;
  const selection = [...(chosen ? [`For: ${chosen}`] : []), ...answered.map((q) => `${SHORT_PROMPT[q.id] ?? q.id}: ${q.selectedLabel}`)];
  return (
    <section id="decision" className="g-decision" aria-labelledby="decision-h">
      <h2 id="decision-h" className="g-eyebrow"><Icon name="route" size={15} />Launch decision{selection.length ? <span className="g-eyebrow-sel">{selection.join(" · ")}</span> : null}</h2>
      <p className={`g-verdict g-verdict--${parts.size}`}>{parts.lead ? <span className={parts.plainLead ? "sr-only" : "g-verdict-lead"}>{parts.lead}</span> : null}{parts.headline}</p>
      {parts.more.length ? <div className="g-verdict-more">{parts.more.map((s, i) => <p key={i}>{s}</p>)}</div> : null}
      {questions.length && answered.length === 0 ? <a className="g-jump" href="#scenario">Personalize this guide<Icon name="arrow" size={14} /></a> : null}
      <QuickAnswers ctx={ctx} />

      <div className="g-facts">
        <div className="g-fact g-fact--blocker">
          <h3 className="g-fact-label"><Icon name="alert" size={15} />Biggest blocker</h3>
          <div className="g-fact-body">
            <p>{blocker ? displayText(blocker.text, aud) : "No blocker was established by validated evidence."}</p>
            {blocker ? <Evidence ids={blocker.claimIds} ctx={ctx} /> : null}
          </div>
        </div>
        <div className="g-fact g-fact--next">
          <h3 className="g-fact-label"><Icon name="arrow" size={15} />Next action</h3>
          <div className="g-fact-body">
            <p>{displayText(next.text, aud)}</p>
            {link ? <p className="g-official"><a href={link.href} rel="noopener noreferrer nofollow" target="_blank"><Icon name="external" size={14} />Official source: {link.label}<span className="sr-only"> (opens in a new tab)</span></a></p> : null}
            <Evidence ids={next.claimIds} ctx={ctx} />
          </div>
        </div>
      </div>

      <div className="g-glance" role="group" aria-label="At a glance: timing">
        {at.stages.map((s) => (
          <div key={s.id} className="g-glance-item">
            <h3 className="g-glance-h">{s.label}</h3>
            <Track hands={s.hands} wait={s.wait} />
            {s.hands.state === "known" || s.wait.state === "known" ? <Evidence ids={s.claimIds} ctx={ctx} /> : null}
          </div>
        ))}
      </div>
      <Owners ctx={ctx} placement="inline" />
    </section>
  );
}
