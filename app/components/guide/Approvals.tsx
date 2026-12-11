// "Who has to say yes?": the actual approval owners and conditions, separated from what you do yourself and from ordinary
// end-user sign-in consent, which is never presented as a formal review.
import { otherIntegrationRules } from "../../../src/lib/guide/present.ts";
import { approvalRows, type ApprovalKind, type ApprovalRow } from "../../../src/lib/guide/view.ts";
import type { GuideCtx } from "./ctx.ts";
import { Evidence } from "./Evidence.tsx";
import { Icon, type IconName } from "./Icon.tsx";

const ICON: Record<ApprovalKind, IconName> = { provider: "building", admin: "user", security: "shield", restriction: "alert", unspecified: "question", prerequisite: "wrench", consent: "user" };
const STRENGTH = { required: "Required", conditional: "Only under a condition", optional: "Optional" } as const;

function Rows({ rows, ctx }: { rows: ApprovalRow[]; ctx: GuideCtx }) {
  return (
    <ul className="g-actors">
      {rows.map((r) => (
        <li key={`${r.claimIds.join()}|${r.kind}`} className={`g-actor g-actor--${r.kind}`}>
          <span className="g-actor-icon"><Icon name={ICON[r.kind]} size={18} /></span>
          <div className="g-actor-body">
            <p className="g-actor-who"><strong>{r.who}</strong><span className={`g-chip g-chip--${r.strength}`}>{STRENGTH[r.strength]}</span></p>
            <p className="g-actor-when">{r.when}</p>
            <p className="g-actor-text">{r.text}</p>
            <Evidence ids={r.claimIds} ctx={ctx} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Approvals({ ctx }: { ctx: GuideCtx }) {
  const r = approvalRows(ctx.guide);
  const otherwise = otherIntegrationRules(ctx.guide);
  return (
    <section id="approvals" className="g-approvals" aria-labelledby="approvals-h">
      <h2 id="approvals-h" className="g-section-title">Who has to say yes?</h2>
      {r.formal.length ? <Rows rows={r.formal} ctx={ctx} /> : <p className="g-empty">No approval requirement has been established. That is not proof that none exists.</p>}
      {r.prerequisites.length ? <><h3 className="g-subhead">What you do yourself</h3><Rows rows={r.prerequisites} ctx={ctx} /></> : null}
      {r.consent.length ? <><h3 className="g-subhead">Ordinary sign-in consent (not a review)</h3><Rows rows={r.consent} ctx={ctx} /></> : null}
      {r.optional.length ? <><h3 className="g-subhead">Optional (not required)</h3><Rows rows={r.optional} ctx={ctx} /></> : null}
      {otherwise.length ? <><h3 className="g-subhead">If your plan is different</h3><ul>{otherwise.map((x) => <li key={x.claimIds.join()}>{x.text}<Evidence ids={x.claimIds} ctx={ctx} /></li>)}</ul></> : null}
    </section>
  );
}
