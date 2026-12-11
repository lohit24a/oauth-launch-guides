// Supporting detail, on demand: permissions, gates, route comparison, ordered steps, limits, costs, gaps and the full
// evidence list. One disclosure pattern, at most two levels deep (a section, then an evidence trigger inside it).
import { alternativeNotes, authorizationFacts, costClaims, documentedAbsence, documentedLimits, permissionsLine, reviewStages, timingLine, uniqueClaimIds } from "../../../src/lib/guide/present.ts";
import { routeLabel } from "../../../src/lib/guide/render.ts";
import { VERDICT_NAMES, type Ref } from "../../../src/lib/guide/types.ts";
import { displayText } from "../../../src/lib/guide/view.ts";
import type { GuideCtx } from "./ctx.ts";
import { Disclosure } from "./Disclosure.tsx";
import { Evidence } from "./Evidence.tsx";

function Refs({ title, items, ctx }: { title: string; items: Ref[]; ctx: GuideCtx }) {
  if (items.length === 0) return null;
  return (
    <>
      <h4 className="g-h4">{title}</h4>
      <ul>{items.map((r) => <li key={r.claimIds.join()}>{r.text}{r.trigger ? <em> (only if {r.trigger})</em> : null}<Evidence ids={r.claimIds} ctx={ctx} /></li>)}</ul>
    </>
  );
}

const list = (items: Ref[], ctx: GuideCtx) => <ul>{items.map((l) => <li key={l.claimIds.join()}>{l.text}<Evidence ids={l.claimIds} ctx={ctx} /></li>)}</ul>;

export function Details({ ctx }: { ctx: GuideCtx }) {
  const g = ctx.guide;
  const aud = g.scenario.audience;
  const costs = costClaims(g);
  const others = alternativeNotes(g);
  const limits = documentedLimits(g);
  const stages = reviewStages(g);
  const signIn = authorizationFacts(g);
  const noScopes = documentedAbsence(g, "scope_mappings");
  return (
    <section id="details" className="g-details" aria-labelledby="details-h">
      <h2 id="details-h" className="g-section-title">Details</h2>
      {signIn.length ? <Disclosure summary="How authorization works" meta={String(signIn.length)}>{list(signIn, ctx)}</Disclosure> : null}
      <Disclosure summary="Scopes and permissions" meta={permissionsLine(g) ? "selected" : String(g.capabilities.options.length)}>
        {g.capabilities.options.length
          ? <><ul>{g.capabilities.options.map((o) => <li key={o.id}><code className="g-scope">{o.scopes.join(", ")}</code>: {g.evidence.claims.find((c) => c.id === o.claimIds[0])?.text.replace(/^Scope \S+: /, "") ?? o.id.replace(/_/g, " ")}<Evidence ids={o.claimIds} ctx={ctx} /></li>)}</ul><p className="muted g-small">A listed scope is documented as available; it is not approval to use it.</p></>
          : noScopes ? list([noScopes], ctx) : <p>No capability-to-scope mapping was established.</p>}
      </Disclosure>
      <Disclosure summary="Approval gates and prerequisites, by route">
        {g.routes.map((r) => (
          <div key={r.route}>
            <h3 className="g-h3">{routeLabel(r.route)}</h3>
            <Refs title="Required approvals" items={r.approvals} ctx={ctx} />
            <Refs title="Prerequisites" items={r.prerequisites} ctx={ctx} />
            <Refs title="Only under a documented condition" items={r.conditional} ctx={ctx} />
            <Refs title="Optional (not required)" items={r.optionalGates} ctx={ctx} />
            <Refs title="Ordinary user consent" items={r.userConsent} ctx={ctx} />
            {r.approvals.length + r.prerequisites.length + r.conditional.length + r.optionalGates.length + r.userConsent.length === 0 ? <p className="muted">Nothing established for this route.</p> : null}
          </div>
        ))}
      </Disclosure>
      <Disclosure summary="Route comparison">
        <table className="g-table">
          <thead><tr><th scope="col">Route</th><th scope="col">Category</th><th scope="col">Effort and waiting</th></tr></thead>
          <tbody>{g.routes.map((r) => (
            <tr key={r.route}>
              <th scope="row">{routeLabel(r.route)}</th>
              <td data-label="Category">{VERDICT_NAMES[r.verdict]}</td>
              <td data-label="Effort and waiting">{r.route === "own_test" ? timingLine(g.timelines.test_ready) : r.route === "own_production" ? timingLine(g.timelines.production_ready) : "not estimated"}</td>
            </tr>
          ))}</tbody>
        </table>
        {stages.length ? <><p className="muted g-small">Documented waiting notes (no total is stated):</p>{list(stages, ctx)}</> : null}
      </Disclosure>
      <Disclosure summary="Ordered steps" meta={String(g.steps.length)}>
        {g.steps.length
          ? <ol>{g.steps.map((s) => <li key={s.order}><strong>{s.owner === "agent" ? "Agent (done)" : "You"}</strong>: {displayText(s.text, aud)}<Evidence ids={s.claimIds} ctx={ctx} /></li>)}</ol>
          : <p>No step was established from the evidence.</p>}
      </Disclosure>
      {others.length ? <Disclosure summary="Other ways to connect (not assessed here)">{list(others, ctx)}</Disclosure> : null}
      <Disclosure summary="Limits and operations" meta={limits.length ? String(limits.length) : undefined}>
        {limits.length ? list(limits, ctx) : <p>No user cap or rate limit was established. That is not proof that none applies.</p>}
      </Disclosure>
      <Disclosure summary="Costs">
        {costs.length ? list(costs, ctx) : <p>Required costs are not established.</p>}
      </Disclosure>
      <Disclosure summary="What is not established" meta={String(g.evidence.unresolvedGaps.length)}>
        <ul>{g.evidence.unresolvedGaps.map((x) => <li key={`${x.field}.${x.component}`}>{x.field.replace(/_/g, " ")}: {x.component.replace(/_/g, " ")}</li>)}</ul>
      </Disclosure>
      <Disclosure summary="All evidence">
        <Evidence ids={uniqueClaimIds(g.evidence.claims.filter((c) => c.label !== "Unknown"))} ctx={ctx} label="Show every claim and quotation" />
      </Disclosure>
      <Disclosure summary="Assumptions">
        <ul>{g.assumptions.map((a) => <li key={a.id}>{a.text}</li>)}</ul>
      </Disclosure>
    </section>
  );
}
