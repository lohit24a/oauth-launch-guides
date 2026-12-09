// "Can Composio's managed app do this today?": three plain checks, compact, with the full questions and the six distinctions
// on demand. While Composio is off every check says "Not assessed": never a cross that implies unsupported, never a tick that
// implies managed approval.
import { managedView, type ManagedState } from "../../../src/lib/guide/view.ts";
import type { GuideCtx } from "./ctx.ts";
import { Disclosure } from "./Disclosure.tsx";
import { Evidence } from "./Evidence.tsx";
import { Icon, type IconName } from "./Icon.tsx";

const CHECK_ICON: Record<ManagedState, IconName> = { not_assessed: "minus", covered: "check", not_covered: "minus", unknown: "question" };
const CHECK_WORD: Record<ManagedState, string> = { not_assessed: "Not assessed", covered: "Covered", not_covered: "Not covered, per the cited evidence", unknown: "Not established" };

export function Managed({ ctx }: { ctx: GuideCtx }) {
  const m = managedView(ctx.guide);
  return (
    <section id="managed" className={`g-managed${m.notAssessed ? " g-managed--off" : ""}`} aria-labelledby="managed-h">
      <h2 id="managed-h" className="g-panel-title">Can Composio&rsquo;s managed app do this today?</h2>
      <p className={`g-managed-head${m.notAssessed ? " g-managed-head--off" : ""}`}>{m.headline}</p>
      <ul className="g-checks">
        {m.checks.map((c) => (
          <li key={c.id} className={`g-check g-check--${c.state}`}>
            <span className="g-check-icon"><Icon name={CHECK_ICON[c.state]} size={13} /></span>
            <span className="g-check-short">{c.short}</span>
            <span className="g-check-word">{CHECK_WORD[c.state]}</span>
            {c.state === "covered" ? <p className="g-check-a">{c.answer}</p> : null}
            <Evidence ids={c.claimIds} ctx={ctx} />
          </li>
        ))}
      </ul>
      <Disclosure small summary="What each check asks, and the six distinctions">
        <ul className="g-asks">{m.checks.map((c) => <li key={c.id}><strong>{c.short}:</strong> {c.question}</li>)}</ul>
        <ul className="g-six">{m.distinctions.map((d) => <li key={d.n}><span>{d.name}</span><span className={`g-six-state g-six-state--${d.state}`}>{d.text}</span></li>)}</ul>
        <p className="muted g-small">Other integration platforms were not checked.</p>
      </Disclosure>
    </section>
  );
}
