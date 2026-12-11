// What to do before testing and before launch: each step with who does it, its condition and the official page.
import { checklists } from "../../../src/lib/guide/answers.ts";
import type { GuideCtx } from "./ctx.ts";
import { Evidence } from "./Evidence.tsx";

export function Checklists({ ctx }: { ctx: GuideCtx }) {
  return (
    <section id="checklist" className="g-checklists" aria-labelledby="checklist-h">
      <h2 id="checklist-h" className="g-section-title">What to do</h2>
      <div className="g-checklist-cols">
        {checklists(ctx.guide, ctx.refs).map((list) => (
          <div key={list.stage} className="g-checklist">
            <h3 className="g-h3">{list.stage}</h3>
            {list.items.length ? (
              <ol>
                {list.items.map((i) => (
                  <li key={i.claimIds.join()}>
                    <p>{i.text}</p>
                    <p className="g-checklist-meta">
                      <strong>{i.owner}</strong>
                      {i.condition ? <span>only if {i.condition}</span> : null}
                      {i.link ? <a href={i.link.href} rel="noopener noreferrer nofollow" target="_blank">{i.link.label}<span className="sr-only"> (opens in a new tab)</span></a> : null}
                    </p>
                    <Evidence ids={i.claimIds} ctx={ctx} />
                  </li>
                ))}
              </ol>
            ) : <p className="muted">Nothing was established for this stage.</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
