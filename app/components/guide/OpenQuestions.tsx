// What is still open, for any stage whose verdict is Unknown: what is established, what is not, why it matters and the
// next step. Never a bare Unknown.
import { displayText, uncertainties } from "../../../src/lib/guide/view.ts";
import type { GuideCtx } from "./ctx.ts";
import { Evidence } from "./Evidence.tsx";
import { Icon } from "./Icon.tsx";

export function OpenQuestions({ ctx }: { ctx: GuideCtx }) {
  const aud = ctx.guide.scenario.audience;
  const blocks = uncertainties(ctx.guide);
  if (blocks.length === 0) return null;
  return (
    <section id="open" className="g-open" aria-labelledby="open-h">
      <h2 id="open-h" className="g-section-title"><Icon name="question" size={20} />What is still open</h2>
      {blocks.map((u) => (
        <div key={u.stage} className="g-open-block">
          <h3 className="g-open-stage">{u.stage}</h3>
          <div className="g-open-cols">
            <div><h4>Established</h4><ul>{u.established.map((x, i) => <li key={i}>{x.text}<Evidence ids={x.claimIds} ctx={ctx} /></li>)}</ul></div>
            <div><h4>Not established</h4><ul>{u.notEstablished.map((x) => <li key={x}>{displayText(x, aud)}</li>)}</ul></div>
            <div><h4>What to do</h4><p>{u.why}</p><p><strong>Next step:</strong> {displayText(u.nextAction, aud)}</p></div>
          </div>
        </div>
      ))}
    </section>
  );
}
