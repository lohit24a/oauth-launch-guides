// Who has to say yes: the owners, when each applies, and where the conditions are. Rendered in two placements from the same data:
// "inline" under the timing summaries in the desktop decision column (shown from 64rem), and "stacked" after the scenario on a
// phone (shown below 64rem), so the managed-OAuth and scenario panels are not pushed down by it. Only one is displayed at any
// width (the other is display: none, so assistive technology meets it once); both carry exactly the same content.
import { glance } from "../../../src/lib/guide/view.ts";
import type { GuideCtx } from "./ctx.ts";

export function Owners({ ctx, placement }: { ctx: GuideCtx; placement: "inline" | "stacked" }) {
  const at = glance(ctx.guide);
  const headId = `owners-h-${placement}`;
  const Heading = placement === "inline" ? "h3" : "h2";
  return (
    <section {...(placement === "stacked" ? { id: "owners" } : {})} className={`g-owners g-owners--${placement}`} aria-labelledby={headId}>
      <Heading id={headId} className="g-glance-h">Who has to say yes</Heading>
      {at.owners.length
        ? <ul className="g-owner-list">{at.owners.map((o) => <li key={`${o.who}|${o.when}`}><span className="g-owner-who">{o.who}</span> <span className="g-owner-when">{o.when}</span></li>)}</ul>
        : <p className="g-owner-none">{at.ownersText}</p>}
      <a className="g-more-link" href="#approvals">Details and conditions</a>
    </section>
  );
}
