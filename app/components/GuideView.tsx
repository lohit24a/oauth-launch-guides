// The verdict-first guide: decision, managed suitability, upcoming changes, what was tried, then expandable detail.
// Everything is read from the stored guide and ledger; nothing is written or inferred here.
import type { ReactNode } from "react";
import type { Snapshot } from "../../src/lib/persist/snapshot.ts";
import type { Guide, Ref } from "../../src/lib/guide/types.ts";
import { alternativeNotes, costClaims, documentedLimits, effortText, managedSummary, permissionsLine, reviewStages, safeSourceUrl, timingLine, uncertainties, uniqueClaimIds, waitText, whoHasToSayYes } from "../../src/lib/guide/present.ts";
import { VERDICT_NAMES } from "../../src/lib/guide/types.ts";
import { launchLabel, routeLabel } from "../../src/lib/guide/render.ts";
import { ShareButton } from "./ShareButton.tsx";

interface Props { guide: Guide; snapshot: Snapshot; scenarioKey: string; basePath: string; curatedSlug?: string; reviewDue?: boolean }

function Evidence({ ids, guide, snapshot }: { ids: string[]; guide: Guide; snapshot: Snapshot }) {
  const claims = [...new Set(ids)].flatMap((id) => guide.evidence.claims.filter((c) => c.id === id));
  if (claims.length === 0) return null;
  return (
    <details>
      <summary>Evidence ({claims.length})</summary>
      <ul>
        {claims.map((c) => (
          <li key={c.id}>
            <strong>{c.label}</strong>{c.validation.outcome === "unvalidated" ? " (not validated)" : ""}: {c.text} <span className="muted">[{c.id}]</span>
            {c.gap ? <div className="muted">{c.gap}</div> : null}
            {c.evidence.map((e, i) => {
              if (e.kind === "observation") return <div key={i} className="muted">Logged observation {e.observationId}</div>;
              const url = safeSourceUrl(e.sourceId, snapshot.ledger.sourceRefs);
              return (
                <div key={i}>
                  <blockquote>{e.quote}</blockquote>
                  {url ? <a href={url} rel="noopener noreferrer nofollow" target="_blank">{url}</a> : <span className="muted">source {e.sourceId}</span>}
                  {e.retrievedAt ? <span className="muted"> · retrieved {e.retrievedAt.slice(0, 10)}</span> : null}
                </div>
              );
            })}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Refs({ title, items, guide, snapshot }: { title: string; items: Ref[]; guide: Guide; snapshot: Snapshot }) {
  if (items.length === 0) return null;
  return (
    <>
      <h3>{title}</h3>
      <ul>{items.map((r) => <li key={r.claimIds.join()}>{r.text}{r.trigger ? <em> (only if {r.trigger})</em> : null}<Evidence ids={r.claimIds} guide={guide} snapshot={snapshot} /></li>)}</ul>
    </>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <details><summary>{title}</summary>{children}</details>
);

export function GuideView({ guide, snapshot, scenarioKey, basePath, curatedSlug, reviewDue }: Props) {
  const date = snapshot.createdAt.slice(0, 10);
  const who = whoHasToSayYes(guide);
  const managed = managedSummary(guide);
  const ev = (ids: string[]) => <Evidence ids={ids} guide={guide} snapshot={snapshot} />;
  const selected = new URLSearchParams(scenarioKey);
  const link = (key: string, value: string | null) => {
    const p = new URLSearchParams(scenarioKey);
    if (value === null) p.delete(key); else p.set(key, value);
    const ordered = ["capability", "audience", "data"].flatMap((k) => (p.has(k) ? [`${k}=${encodeURIComponent(p.get(k)!)}`] : [])).join("&");
    return ordered ? `${basePath}?${ordered}` : basePath;
  };
  const costs = costClaims(guide);
  const others = alternativeNotes(guide);
  const stages = reviewStages(guide);
  const limits = documentedLimits(guide);
  const launch = launchLabel(guide.scenario.audience);

  return (
    <article>
      {/* A. the launch decision */}
      <h1>{guide.identity.canonicalName}</h1>
      <p>
        <span className="badge">{snapshot.reviewStatus === "reviewed" ? "Reviewed" : "AI-generated"}</span>{" "}
        {snapshot.reviewStatus === "reviewed" && snapshot.review
          ? <span className="muted">Reviewed by {snapshot.review.reviewer} on {snapshot.review.reviewedAt} against listed sources. Next check due {snapshot.review.recheckAt}.{reviewDue ? <strong> Review due.</strong> : null}</span>
          : <span className="muted">Researched by an agent on {date}. Automatically checked, not yet reviewed by a person. Confirm reported or unknown claims before committing to a launch date.</span>}
      </p>
      {guide.identity.homepageUrl ? <p className="muted">Application: {guide.identity.provider ?? guide.identity.canonicalName} · {guide.identity.officialHosts.join(", ")} · evaluated {guide.evaluationDate}</p> : null}

      {guide.questions.map((q) => (
        <div key={q.id} className="box">
          <h2>{q.prompt}</h2>
          <div className="choices">
            <a className={`button ${selected.has(q.id) ? "secondary" : ""}`} href={link(q.id, null)} aria-current={selected.has(q.id) ? undefined : "true"}>Not decided</a>
            {q.options.map((o) => <a key={o.id} className={`button ${selected.get(q.id) === o.id ? "" : "secondary"}`} href={link(q.id, o.id)} aria-current={selected.get(q.id) === o.id ? "true" : undefined}>{o.label}</a>)}
          </div>
        </div>
      ))}
      {guide.capabilities.selected ? <p>Showing: <strong>{guide.questions.find((q) => q.id === "capability")?.options.find((o) => o.id === guide.capabilities.selected)?.label ?? guide.capabilities.selected.replace(/_/g, " ")}</strong>{permissionsLine(guide) ? <> · {permissionsLine(guide)}</> : null}</p> : null}

      <p className="verdict">{guide.verdict.sentence}</p>
      <dl>
        <dt>Biggest blocker</dt>
        <dd>{guide.verdict.biggestBlocker ? <>{guide.verdict.biggestBlocker.text}{ev(guide.verdict.biggestBlocker.claimIds)}</> : "No blocker was established by validated evidence."}</dd>
        <dt>Testing</dt>
        <dd>{timingLine(guide.timelines.test_ready)}{ev(guide.timelines.test_ready.claimIds)}</dd>
        <dt>{launch}</dt>
        <dd>
          {timingLine(guide.timelines.production_ready)}{ev(guide.timelines.production_ready.claimIds)}
          {stages.length ? <><div className="muted">Documented waiting notes (no total is stated):</div><ul>{stages.map((s) => <li key={s.claimIds.join()}>{s.text}{ev(s.claimIds)}</li>)}</ul></> : null}
        </dd>
        <dt>Next action</dt>
        <dd>{guide.verdict.nextAction.text}{ev(guide.verdict.nextAction.claimIds)}</dd>
      </dl>

      {guide.byAnswer?.map((stage) => (
        <div key={stage.stage} className="box">
          <h2>{stage.stage === "test_ready" ? "Testing" : launch}, by answer</h2>
          <ul>{stage.outcomes.map((o) => (
            <li key={o.answers}>
              <strong>{o.answers}</strong>: {VERDICT_NAMES[o.verdict]}. {effortText(o)} · {waitText(o)}
              {o.requirements.length ? <ul>{o.requirements.map((r) => <li key={r.claimIds.join()}>{r.trigger ? <em>If {r.trigger}: </em> : null}{r.text}{ev(r.claimIds)}</li>)}</ul> : null}
            </li>
          ))}</ul>
          {stage.fastest ? <p>Fastest on the documented figures: {stage.fastest}.</p> : null}
        </div>
      ))}

      <h2>Who has to say yes?</h2>
      {who.length
        ? <ul>{who.map((w) => <li key={w.claimIds.join()}><strong>{w.who}</strong>, {w.when}: {w.text}{ev(w.claimIds)}</li>)}</ul>
        : <p>No approval requirement has been established. That is not proof that none exists.</p>}

      {uncertainties(guide).map((u) => (
        <div key={u.stage} className="box warn">
          <h2>{u.stage}: what is still open</h2>
          <h3>What is established</h3>
          <ul>{u.established.map((x, i) => <li key={i}>{x.text}{ev(x.claimIds)}</li>)}</ul>
          <h3>What is not established</h3>
          <ul>{u.notEstablished.map((x) => <li key={x}>{x}</li>)}</ul>
          <p><strong>Why it matters:</strong> {u.why}</p>
          <p><strong>Next step:</strong> {u.nextAction}</p>
        </div>
      ))}

      {/* B. managed OAuth suitability */}
      <div className="box">
        <h2>Can Composio&rsquo;s managed app do this today?</h2>
        <p><strong>{managed.headline}</strong></p>
        <dl>{managed.checks.map((c) => <div key={c.question} style={{ display: "contents" }}><dt>{c.question}</dt><dd>{c.answer}{ev(c.claimIds)}</dd></div>)}</dl>
        <Section title="The six distinctions behind this answer">
          <ul>{guide.managed.properties.map((p) => <li key={p.n}>{p.name}: {p.state.replace("_", " ")}</li>)}</ul>
          <p className="muted">Other integration platforms were not checked.</p>
        </Section>
      </div>

      {/* C. upcoming changes: omitted when none is established */}
      {guide.upcomingPolicy?.length ? (
        <div className="box warn">
          <h2>Heads-up before your launch</h2>
          <ul>{guide.upcomingPolicy.map((u) => <li key={u.claimId}><strong>{u.effectiveAt}</strong>: {u.text}<div>{u.nextAction}</div>{ev([u.claimId])}</li>)}</ul>
        </div>
      ) : null}

      {/* D. what was actually tried */}
      <h2>We tried it</h2>
      <p className="muted">The agent sends safe public requests only and never signs in or registers an app. Nothing here is a completed OAuth flow.</p>
      {guide.observations.code.length ? (
        <ul>{guide.observations.code.map((o) => (
          <li key={o.id}>Agent request to {o.target} returned {String(o.status)}{o.elapsedMs !== undefined ? ` in ${o.elapsedMs} ms` : ""}.{o.stoppingPoint ? ` Stopped at: ${o.stoppingPoint}.` : ""}{o.nextHumanAction ? ` Your next step: ${o.nextHumanAction}` : ""}{ev(o.claimIds)}</li>
        ))}</ul>
      ) : <p>No setup request produced an observation for this application.</p>}
      {guide.observations.human.map((h) => (
        <div key={h.id}>
          <h3>Human configuration attempt, {h.atIst} ({h.measuredActiveMinutes === null ? "time not measured" : `${h.measuredActiveMinutes} active minutes`})</h3>
          <ul>{h.statements.map((s) => <li key={s.id}>{s.text} <span className="muted">({s.support === "user_confirmed" ? "confirmed by the person" : "described from screenshots"})</span>{ev(s.claimIds)}</li>)}</ul>
        </div>
      ))}

      {/* E. supporting detail, on demand */}
      <h2>Details</h2>
      <Section title="Scopes and permissions">
        {guide.capabilities.options.length
          ? <><ul>{guide.capabilities.options.map((o) => <li key={o.id}><strong>{o.scopes.join(", ")}</strong>: {guide.evidence.claims.find((c) => c.id === o.claimIds[0])?.text.replace(/^Scope \S+: /, "") ?? o.id.replace(/_/g, " ")}{ev(o.claimIds)}</li>)}</ul><p className="muted">A listed scope is documented as available; it is not approval to use it.</p></>
          : <p>No capability-to-scope mapping was established.</p>}
      </Section>
      <Section title="Approval gates and prerequisites">
        {guide.routes.map((r) => (
          <div key={r.route}>
            <h3>{routeLabel(r.route)}</h3>
            <Refs title="Required approvals" items={r.approvals} guide={guide} snapshot={snapshot} />
            <Refs title="Prerequisites" items={r.prerequisites} guide={guide} snapshot={snapshot} />
            <Refs title="Only under a documented condition" items={r.conditional} guide={guide} snapshot={snapshot} />
            <Refs title="Optional (not required)" items={r.optionalGates} guide={guide} snapshot={snapshot} />
            <Refs title="Ordinary user consent" items={r.userConsent} guide={guide} snapshot={snapshot} />
            {r.approvals.length + r.prerequisites.length + r.conditional.length + r.optionalGates.length + r.userConsent.length === 0 ? <p className="muted">Nothing established for this route.</p> : null}
          </div>
        ))}
      </Section>
      <Section title="Route comparison">
        <table>
          <thead><tr><th scope="col">Route</th><th scope="col">Category</th><th scope="col">Effort and waiting</th></tr></thead>
          <tbody>{guide.routes.map((r) => (
            <tr key={r.route}>
              <th scope="row">{routeLabel(r.route)}</th>
              <td>{VERDICT_NAMES[r.verdict]}</td>
              <td>{r.route === "own_test" ? timingLine(guide.timelines.test_ready) : r.route === "own_production" ? timingLine(guide.timelines.production_ready) : "not estimated"}</td>
            </tr>
          ))}</tbody>
        </table>
      </Section>
      <Section title="Ordered steps">
        {guide.steps.length
          ? <ol>{guide.steps.map((s) => <li key={s.order}><strong>{s.owner === "agent" ? "Agent (done)" : "You"}</strong>: {s.text}{ev(s.claimIds)}</li>)}</ol>
          : <p>No step was established from the evidence.</p>}
      </Section>
      {others.length ? (
        <Section title="Other ways to connect (not assessed here)">
          <ul>{others.map((o) => <li key={o.claimIds.join()}>{o.text}{ev(o.claimIds)}</li>)}</ul>
        </Section>
      ) : null}
      <Section title="Limits and caps">
        {limits.length ? <ul>{limits.map((l) => <li key={l.claimIds.join()}>{l.text}{ev(l.claimIds)}</li>)}</ul> : <p>No user cap or rate limit was established. That is not proof that none applies.</p>}
      </Section>
      <Section title="Costs">
        {costs.length ? <ul>{costs.map((c) => <li key={c.claimIds.join()}>{c.text}{ev(c.claimIds)}</li>)}</ul> : <p>Required costs are not established.</p>}
      </Section>
      <Section title="What is not established">
        <ul>{guide.evidence.unresolvedGaps.map((g) => <li key={`${g.field}.${g.component}`}>{g.field.replace(/_/g, " ")}: {g.component.replace(/_/g, " ")}</li>)}</ul>
      </Section>
      <Section title="All evidence">{ev(uniqueClaimIds(guide.evidence.claims.filter((c) => c.label !== "Unknown")))}</Section>
      <Section title="Assumptions">
        <ul>{guide.assumptions.map((a) => <li key={a.id}>{a.text}</li>)}</ul>
      </Section>

      <ShareButton {...(curatedSlug ? { curatedSlug } : {})} />
      <footer>Automated checks include one fallible AI support check; they are not human review or proof.</footer>
    </article>
  );
}
