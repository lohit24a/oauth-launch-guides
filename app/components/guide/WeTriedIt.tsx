// What was actually tried, as a short overview you can scan: who tried what and where it stopped. Each row opens to its full
// log (next step, timing, every statement and its evidence). Safe public requests by code and any recorded human setup
// attempt; never a walkthrough, never a completed OAuth flow. Every observation appears exactly once.
import { observationOverview, observationRows } from "../../../src/lib/guide/view.ts";
import type { GuideCtx } from "./ctx.ts";
import { Evidence } from "./Evidence.tsx";
import { Icon } from "./Icon.tsx";

export function WeTriedIt({ ctx }: { ctx: GuideCtx }) {
  const rows = observationRows(ctx.guide);
  const o = observationOverview(ctx.guide);
  return (
    <section id="tried" className="g-tried" aria-labelledby="tried-h">
      <h2 id="tried-h" className="g-section-title">We tried it</h2>
      <p className="g-section-sub">The agent sends safe public requests only and never signs in or registers an app. Nothing here is a completed OAuth flow.</p>
      {rows.length === 0 ? <p className="g-empty">No setup request produced an observation for this application.</p> : (
        <>
          <p className="g-obs-sum"><strong>{o.line}.</strong> Open a row for its next step, exact time and evidence.</p>
          <ol className="g-obs">
            {rows.map((r) => (
              <li key={r.id} id={`obs-${r.id}`} className={`g-obs-item g-obs-item--${r.who}`}>
                <details className="g-obs-row">
                  <summary>
                    <span className="g-obs-who">{r.who === "code" ? <><Icon name="route" size={14} />Code</> : <><Icon name="user" size={14} />Human</>}</span>
                    {r.who === "code"
                      ? <><span className="g-obs-what"><span className="g-log-target">{r.target}</span> {r.observed}{r.elapsed ? <span className="muted"> in {r.elapsed}</span> : null}</span><span className="g-obs-stop">{r.stoppedAt ? <><strong>Stopped at:</strong> {r.stoppedAt}</> : <span className="muted">No stopping point recorded</span>}</span></>
                      : <><span className="g-obs-what"><strong>Configuration attempt</strong> <span className="muted">{r.atIst.slice(0, 10)}</span></span><span className="g-obs-stop">{r.measured} · {r.confirmed} confirmed by the person{r.described ? ` · ${r.described} described from screenshots` : ""}</span></>}
                    <Icon name="chevron" size={16} className="g-disc-chevron" />
                  </summary>
                  <div className="g-obs-body">
                    {r.who === "code" ? (
                      <>
                        {r.next ? <p><strong>Your next step:</strong> {r.next}</p> : null}
                        <p className="g-small muted">{r.atIst}</p>
                        <Evidence ids={r.claimIds} ctx={ctx} />
                      </>
                    ) : (
                      <>
                        <p className="g-small muted">{r.atIst} · {r.measured}</p>
                        <ul>{r.statements.map((s) => <li key={s.id}>{s.text} <span className="muted">({s.support})</span><Evidence ids={s.claimIds} ctx={ctx} /></li>)}</ul>
                      </>
                    )}
                  </div>
                </details>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
