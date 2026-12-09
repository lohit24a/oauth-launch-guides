// The launch path: only tiles that validated route data supports. Credentials, testing and launch; an approval or restriction
// that applies at a stage is docked on that stage, never drawn as a step between stages. Dashed means not established, and no
// tile, colour or gate means a setup step has been completed.
import { effortText, waitText } from "../../../src/lib/guide/present.ts";
import { VERDICT_NAMES } from "../../../src/lib/guide/types.ts";
import { launchLabel } from "../../../src/lib/guide/render.ts";
import { displayText, launchPath, stageTrack, type NodeState } from "../../../src/lib/guide/view.ts";
import type { GuideCtx } from "./ctx.ts";
import { Disclosure } from "./Disclosure.tsx";
import { Evidence } from "./Evidence.tsx";
import { Icon } from "./Icon.tsx";
import { LaunchTile, LegendMark, TileDefs } from "./LaunchTile.tsx";
import { Track } from "./Track.tsx";

const UNCERTAIN: ReadonlySet<NodeState> = new Set(["not_established", "depends"]);

export function LaunchPath({ ctx }: { ctx: GuideCtx }) {
  const g = ctx.guide;
  const aud = g.scenario.audience;
  const p = launchPath(g);
  const track = { test: stageTrack(g.timelines.test_ready), launch: stageTrack(g.timelines.production_ready) };
  return (
    <section id="path" className="g-path" aria-labelledby="path-h">
      <TileDefs />
      <h2 id="path-h" className="g-section-title">Launch path</h2>
      <p className="g-section-sub">Drawn only from what the sources established. An approval or restriction is shown at the stage it applies to, not as a step between stages. No tile indicates that any setup step has been completed.</p>
      <div className="g-path-frame">
        <ol className="g-path-list">
          {p.nodes.map((n, i) => {
            const next = p.nodes[i + 1];
            const dashed = UNCERTAIN.has(n.state) || (next ? UNCERTAIN.has(next.state) : false);
            return (
              <li key={n.id} className={`g-node g-node--${n.state}${dashed ? " g-node--dashed" : ""}${next ? "" : " g-node--last"}`}>
                <div className="g-node-tile"><LaunchTile state={n.state} icon={n.icon} gate={n.gate?.state} /></div>
                <div className="g-node-body">
                  <h3 className="g-node-title">{n.title}</h3>
                  <p className={`g-node-detail${n.id === "credentials" ? " g-node-detail--text" : ""}`}>{displayText(n.detail, aud)}</p>
                  {n.id === "test" ? <Track {...track.test} /> : null}
                  {n.id === "launch" ? <Track {...track.launch} /> : null}
                  {n.gate ? (
                    <div className={`g-gate g-gate--${n.gate.state}`}>
                      <p className="g-gate-title"><Icon name="shield" size={15} />{n.gate.title}</p>
                      <p className="g-gate-at">Applies at {n.title}</p>
                      {n.gate.detail && n.gate.detail !== n.detail ? <p className="g-gate-detail">{displayText(n.gate.detail, aud)}</p> : null}
                      {n.gate.owners.length ? <ul className="g-gate-owners">{n.gate.owners.map((o) => <li key={o}>{o}</li>)}</ul> : null}
                      <Evidence ids={n.gate.claimIds} ctx={ctx} />
                    </div>
                  ) : null}
                  <Evidence ids={n.claimIds} ctx={ctx} />
                </div>
              </li>
            );
          })}
        </ol>
        {p.ended ? <p className="g-path-end"><Icon name="alert" size={15} />A route that is not supported ends the path; nothing beyond it is drawn as available.</p> : null}
        <ul className="g-legend" aria-label="How to read the launch path">
          <li><LegendMark state="established" />Established by the sources</li>
          <li><LegendMark state="conditions" />Conditions apply</li>
          <li><LegendMark state="not_established" />Not established, or depends on your answers</li>
          <li><LegendMark state="established" gate />A gate that applies at that stage only</li>
          <li className="g-legend-note"><Icon name="alert" size={14} />No tile, colour or gate means a setup step has been completed. This graphic does not track your progress.</li>
        </ul>
      </div>
      {p.notes.length || p.optional.length ? (
        <ul className="g-path-notes">
          {p.notes.map((n) => <li key={n.claimIds.join()}><Icon name="file" size={14} />{n.text}<Evidence ids={n.claimIds} ctx={ctx} /></li>)}
          {p.optional.map((o) => <li key={o.claimIds.join()} className="g-path-optional"><span className="g-chip g-chip--optional">Optional, not on the path</span>{o.text}<Evidence ids={o.claimIds} ctx={ctx} /></li>)}
        </ul>
      ) : null}
      {g.byAnswer?.length ? (
        <div className="g-byanswer">
          <h3 className="g-subhead">How your answers change it</h3>
          {g.byAnswer.map((stage) => {
            const label = stage.stage === "test_ready" ? "Testing" : launchLabel(aud);
            return (
              <Disclosure key={stage.stage} summary={`${label}, by answer`} meta={`${stage.outcomes.length}`}>
                <ul className="g-outcomes">
                  {stage.outcomes.map((o) => (
                    <li key={o.answers}>
                      <p className="g-outcome-head"><strong>{o.answers}</strong>: {VERDICT_NAMES[o.verdict]}. <span className="muted">{effortText(o)} · {waitText(o)}</span></p>
                      {o.requirements.length ? <ul>{o.requirements.map((r) => <li key={r.claimIds.join()}>{r.trigger ? <em>If {displayText(r.trigger, aud)}: </em> : null}{r.text}<Evidence ids={r.claimIds} ctx={ctx} /></li>)}</ul> : null}
                    </li>
                  ))}
                </ul>
                {stage.fastest ? <p className="g-small">Fastest on the documented figures: {stage.fastest}.</p> : null}
              </Disclosure>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
