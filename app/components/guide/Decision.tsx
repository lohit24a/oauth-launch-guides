// The primary decision area: the verdict (stage statements as the headline, qualifications quieter beneath), the biggest
// blocker, the next action, and an at-a-glance row of timing and approval owners. Everything comes from the validated guide
// for the selected scenario; nothing is recomputed and no sentence is rewritten.
import { displayText, glance, officialLink, scenarioSummary, verdictParts } from "../../../src/lib/guide/view.ts";
import type { GuideCtx } from "./ctx.ts";
import { Evidence } from "./Evidence.tsx";
import { Icon } from "./Icon.tsx";
import { Track } from "./Track.tsx";

const SHORT_PROMPT: Record<string, string> = { capability: "What it needs to do", audience: "Who connects", data: "Data handling" };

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
  return (
    <section id="decision" className="g-decision" aria-labelledby="decision-h">
      <h2 id="decision-h" className="g-eyebrow"><Icon name="route" size={15} />Launch decision{answered.length ? <span className="g-eyebrow-sel">{answered.map((q) => `${SHORT_PROMPT[q.id] ?? q.id}: ${q.selectedLabel}`).join(" · ")}</span> : null}</h2>
      <p className={`g-verdict g-verdict--${parts.size}`}>{parts.lead ? <span className={parts.plainLead ? "sr-only" : "g-verdict-lead"}>{parts.lead}</span> : null}{parts.headline}</p>
      {parts.more.length ? <div className="g-verdict-more">{parts.more.map((s, i) => <p key={i}>{s}</p>)}</div> : null}
      {questions.length && answered.length === 0 ? <a className="g-jump" href="#scenario">Personalize this guide<Icon name="arrow" size={14} /></a> : null}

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

      <div className="g-glance" role="group" aria-label="At a glance: timing and approval owners">
        {at.stages.map((s) => (
          <div key={s.id} className="g-glance-item">
            <h3 className="g-glance-h">{s.label}</h3>
            <Track hands={s.hands} wait={s.wait} />
            {s.hands.state === "known" || s.wait.state === "known" ? <Evidence ids={s.claimIds} ctx={ctx} /> : null}
          </div>
        ))}
        <div className="g-glance-item g-glance-item--owners">
          <h3 className="g-glance-h">Who has to say yes</h3>
          {at.owners.length
            ? <ul className="g-owner-list">{at.owners.map((o) => <li key={`${o.who}|${o.when}`}><span className="g-owner-who">{o.who}</span> <span className="g-owner-when">{o.when}</span></li>)}</ul>
            : <p className="g-owner-none">{at.ownersText}</p>}
          <a className="g-more-link" href="#approvals">Details and conditions</a>
        </div>
      </div>
    </section>
  );
}
