// Officially announced future changes, in date order and apart from today's requirements. Omitted when none is established.
import { upcomingView } from "../../../src/lib/guide/view.ts";
import type { GuideCtx } from "./ctx.ts";
import { Evidence } from "./Evidence.tsx";
import { Icon } from "./Icon.tsx";

export function HeadsUp({ ctx, today }: { ctx: GuideCtx; today: string }) {
  const items = upcomingView(ctx.guide, today);
  if (items.length === 0) return null;
  return (
    <section id="headsup" className="g-headsup" aria-labelledby="headsup-h">
      <h2 id="headsup-h" className="g-section-title">Heads-up before your launch</h2>
      <ol className="g-notices">
        {items.map((u) => (
          <li key={u.claimId} className="g-notice">
            <div className="g-notice-date"><Icon name="calendar" size={16} />{/^\d{4}-\d{2}-\d{2}$/.test(u.dateKey) ? <time dateTime={u.dateKey}>{u.dateText}</time> : <span>{u.dateText}</span>}</div>
            <div className="g-notice-body">
              <p>{u.text}</p>
              {u.appliesTo ? <p className="g-small muted">Applies to: {u.appliesTo}</p> : null}
              <p className="g-notice-next">{u.nextAction}</p>
              {u.passed ? <p className="g-passed">This date has passed since this guide was evaluated. Check the current requirement.</p> : null}
              <Evidence ids={[u.claimId]} ctx={ctx} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
