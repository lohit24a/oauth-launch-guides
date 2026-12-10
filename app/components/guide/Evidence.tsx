// Claim-level evidence, one click away from the assertion it supports. Everything shown is read from the ledger: the label,
// the exact retained quotation, the https source and its retrieval date. Nothing is summarised or generated here.
import { evidenceView, type EvidenceViewModel } from "../../../src/lib/guide/view.ts";
import type { GuideCtx } from "./ctx.ts";
import { Disclosure } from "./Disclosure.tsx";
import { Icon, type IconName } from "./Icon.tsx";

const LABEL_ICON: Record<string, IconName> = { Tested: "flask", Sourced: "file", Reported: "user", Unknown: "question" };
const LABEL_NOTE: Record<string, string> = { Tested: "observed by our own request or setup attempt", Sourced: "stated by a source we retrieved", Reported: "reported by others, not tested by us", Unknown: "not established" };

const short = (u: string) => { try { const x = new URL(u); const t = `${x.host}${x.pathname === "/" ? "" : x.pathname.replace(/\/$/, "")}`; return t.length > 72 ? `${t.slice(0, 71)}…` : t; } catch { return u; } };

/** One claim with its label, exact quotation, source link and retrieval date (also used for the homepage's evidence example). */
export function EvidenceItem({ v }: { v: EvidenceViewModel }) {
  return (
    <div className="g-ev-item">
      <header className="g-ev-head">
        <span className={`g-label g-label--${v.label.toLowerCase()}`} title={LABEL_NOTE[v.label]}><Icon name={LABEL_ICON[v.label] ?? "file"} size={13} />{v.label}</span>
        {v.validated ? null : <span className="g-flag">Not validated</span>}
        <code className="g-id">{v.id}</code>
      </header>
      <p className="g-ev-claim">{v.text}</p>
      {v.gap ? <p className="g-ev-gap">{v.gap}</p> : null}
      {v.items.map((e, i) => e.kind === "observation"
        ? <p key={i} className="g-ev-obs"><Icon name="flask" size={13} /> <a href={`#obs-${e.id}`}>Logged observation {e.id}</a> <span className="muted">({e.relation.replace(/_/g, " ")})</span></p>
        : (
          <figure key={i} className="g-ev-quote">
            <blockquote>{e.quote}</blockquote>
            <figcaption>
              {e.url ? <a href={e.url} rel="noopener noreferrer nofollow" target="_blank"><Icon name="external" size={13} />{short(e.url)}<span className="sr-only"> (opens the source in a new tab)</span></a> : <span className="muted">Source page not available</span>}
              {e.retrieved ? <span className="muted"> · retrieved {e.retrieved}</span> : null}
              <span className="muted">{e.official ? " · official source" : " · not confirmed as an official page"}{e.rendered ? " · rendered copy (the page needs a browser; its text was read through a rendering service)" : ""}</span>
            </figcaption>
          </figure>
        ))}
    </div>
  );
}

/** A compact trigger beside an assertion; opens inline. Renders nothing when no claim is attached. */
export function Evidence({ ids, ctx, label = "Evidence" }: { ids: string[]; ctx: GuideCtx; label?: string }) {
  const views = [...new Set(ids)].flatMap((id) => { const v = evidenceView(ctx.guide, ctx.refs, id); return v ? [v] : []; });
  if (views.length === 0) return null;
  return (
    <Disclosure small summary={<><Icon name="quote" size={14} />{label}</>} meta={String(views.length)}>
      {views.map((v) => <EvidenceItem key={v.id} v={v} />)}
    </Disclosure>
  );
}
