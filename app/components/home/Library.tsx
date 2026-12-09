// The reviewed library: exactly the guides a person has reviewed. Each card's preview is built from the guide's own adaptive
// launch-path stages: an approval is named at the stage it applies to (testing is never described as launch), a verdict
// appears only in full, and when it would not fit a card a descriptive preview replaces it. No timing values on cards.
import type { LibraryCard } from "../../../src/lib/guide/home.ts";
import { Icon } from "../guide/Icon.tsx";

export function Library({ cards }: { cards: LibraryCard[] }) {
  if (cards.length === 0) return <p className="muted">No guide has been reviewed by a person yet. Guides you generate are labelled AI-generated.</p>;
  return (
    <div className="h-lib">
      {cards.map((c) => (
        <article key={c.slug} className="h-guide" aria-labelledby={`lib-${c.slug}`}>
          <div>
            <div className="h-guide-head">
              <span className="g-logo" aria-hidden="true">{c.initials}</span>
              <div>
                <h3 id={`lib-${c.slug}`}>{c.name}</h3>
                <p className="h-guide-meta">
                  <span className="g-status g-status--reviewed"><Icon name="shield-check" size={13} />Reviewed</span>
                  <span>on {c.reviewedAt}</span>
                  {c.reviewDue ? <strong className="g-due">Review due</strong> : null}
                </p>
              </div>
            </div>
          </div>
          <p className="h-guide-statement">{c.statement}</p>
          <div>
            <ul className="h-stages-mini" aria-label={`${c.name}: what the reviewed guide shows at each stage`}>
              {c.stages.map((s) => (
                <li key={s.title}>
                  <h4>{s.title}</h4>
                  <p>{s.detail}</p>
                  {s.gate ? (
                    <p className="h-gate-line"><Icon name="shield" size={14} /><span><strong>{s.gate.title}</strong>{s.gate.owners.length ? <>: {s.gate.owners.join("; ")}</> : null}</span></p>
                  ) : null}
                </li>
              ))}
            </ul>
            {/* The stage rows above already state each stage's verdict word for word; the verdict is added only when it carries
                qualifications the rows cannot, in full, or a descriptive preview stands in for a verdict too long for a card. */}
            {c.verdict && c.verdict.more.length ? (
              <div className="h-guide-verdict" style={{ marginTop: "var(--s-3)" }}>
                <p><strong>{c.verdict.headline}</strong></p>
                {c.verdict.more.map((m) => <p key={m}>{m}</p>)}
              </div>
            ) : c.descriptive ? <p className="h-guide-verdict" style={{ marginTop: "var(--s-3)" }}>{c.descriptive}</p> : null}
          </div>
          <a className="button" href={c.href}>Open the guide<span className="sr-only">: {c.name}</span><Icon name="arrow" size={16} /></a>
        </article>
      ))}
    </div>
  );
}
