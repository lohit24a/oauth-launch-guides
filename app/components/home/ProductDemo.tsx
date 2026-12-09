"use client";
// "See how one choice changes your launch": a miniature of the reviewed Gmail guide. Every variant was computed on the server
// from the reviewed guide with the same code the guide page uses (verdict, qualifications, adaptive launch path with gates at
// the stage they apply to); this island only swaps which precomputed variant is shown. No model call, no research, no saved
// snapshot, and the default (nothing selected) is the guide's own unanswered result, so the page works without JavaScript.
import { useState } from "react";
import type { DemoModel, DemoNode } from "../../../src/lib/guide/home.ts";
import { demoKey } from "../../../src/lib/guide/demoKey.ts";
import { Icon } from "../guide/Icon.tsx";
import { LaunchTile } from "../guide/LaunchTile.tsx";

const upperFirst = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

function MiniNode({ n }: { n: DemoNode }) {
  return (
    <li className={`h-mini-node h-mini-node--${n.state}`}>
      <LaunchTile state={n.state} icon={n.icon} gate={n.gate?.state} />
      <div>
        <h4 className="h-mini-title">{n.title}</h4>
        <p className="h-mini-detail">{n.detail}</p>
        {n.gate ? (
          <div className={`g-gate g-gate--${n.gate.state}`}>
            <p className="g-gate-title"><Icon name="shield" size={14} />{n.gate.title}</p>
            <p className="g-gate-at">Applies at {n.title}</p>
            {n.gate.detail && n.gate.detail !== n.detail ? <p className="g-gate-detail">{n.gate.detail}</p> : null}
            {n.gate.owners.length ? <ul className="g-gate-owners">{n.gate.owners.map((o) => <li key={o}>{o}</li>)}</ul> : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function ProductDemo({ model, reviewedAt }: { model: DemoModel; reviewedAt: string }) {
  const [cap, setCap] = useState("");
  const [aud, setAud] = useState("");
  const v = model.variants[demoKey(cap || undefined, aud || undefined)] ?? model.variants[model.defaultKey]!;
  const capLabel = model.capability.find((o) => o.id === cap)?.label;
  const audLabel = model.audience.find((o) => o.id === aud)?.label;
  return (
    <div className="h-demo">
      <div className="h-demo-controls">
        <fieldset>
          <legend>What your app needs to do</legend>
          <div className="g-choices">
            {[{ id: "", label: "Not decided" }, ...model.capability].map((o) => (
              <label key={o.id || "none"} className="g-choice">
                <input type="radio" name="demo-capability" value={o.id} checked={cap === o.id} onChange={() => setCap(o.id)} />
                <span className="g-choice-body"><span className="g-choice-mark" aria-hidden="true" /><span className="g-choice-text">{o.label}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Who will connect</legend>
          <div className="g-chips">
            {[{ id: "", label: "Not decided" }, ...model.audience].map((o) => (
              <label key={o.id || "none"} className="g-chip-choice">
                <input type="radio" name="demo-audience" value={o.id} checked={aud === o.id} onChange={() => setAud(o.id)} />
                <span className={o.id === "" ? "g-chip-none" : undefined}>{o.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="h-demo-note">Data handling is a third question in the full guide. It stays undecided here, and the result says so.</p>
      </div>

      <div className="h-demo-preview">
        <p className="sr-only" role="status" aria-live="polite">{`${v.headline} ${v.more.join(" ")}`}</p>
        <p className="h-demo-ctx">{model.name} · {capLabel ?? "capability not selected"} · {audLabel ?? "audience not selected"}</p>
        <p className="g-verdict">{v.headline}</p>
        {v.more.length ? <div className="g-verdict-more">{v.more.map((s, i) => <p key={i}>{s}</p>)}</div> : null}
        <div className="h-demo-facts">
          <div className="h-demo-fact"><h3><Icon name="alert" size={14} />Biggest blocker</h3><p>{v.blocker ?? "No blocker was established by validated evidence."}</p></div>
          <div className="h-demo-fact"><h3><Icon name="arrow" size={14} />Next action</h3><p>{upperFirst(v.next)}</p></div>
        </div>
        <ol className="h-mini" aria-label="Launch path for this choice">{v.nodes.map((n) => <MiniNode key={n.id} n={n} />)}</ol>
        {v.notes.length || v.optional.length ? (
          <ul className="h-mini-notes">
            {v.notes.map((t) => <li key={t}><Icon name="file" size={14} />{t}</li>)}
            {v.optional.map((t) => <li key={t}><span className="g-chip g-chip--optional">Optional, not on the path</span>{t}</li>)}
          </ul>
        ) : null}
        {v.assumptions.length ? <div className="h-demo-assume">{v.assumptions.map((a) => <p key={a}>{a}</p>)}</div> : null}
        <div className="h-demo-foot">
          <span>Based on the reviewed {model.name} guide, reviewed {reviewedAt}. No tile means any setup step is complete.</span>
          <a className="button" href={v.href}>Explore the full {model.name} guide<Icon name="arrow" size={16} /></a>
        </div>
      </div>
    </div>
  );
}
