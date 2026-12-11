"use client";
// Discovery: the search, every way a search can end, and the research workspace. It speaks the existing /api/generate stream
// and adds no endpoint. Stages and outcomes are read from real events only (src/lib/app/progress.ts); nothing here estimates
// progress, shows model reasoning or claims a guide exists before the stream says so. A stream that ends with no result is
// reported as unconfirmed, never as "no guide".
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { readEventStream, type ActivityLine } from "../../../src/lib/app/protocol.ts";
import { canStart, connection, describeOutcome, reduceProgress, type NodeStatus, type Outcome } from "../../../src/lib/app/progress.ts";
import { WHO_CHOICES, type Who } from "../../../src/lib/guide/who.ts";
import { Disclosure } from "../guide/Disclosure.tsx";
import { Icon, type IconName } from "../guide/Icon.tsx";

type Phase = "idle" | "running" | "ended";
const internal = (path: string) => path.startsWith("/g/") || path.startsWith("/guides/");
const CANCELLED: Outcome = { type: "cancelled", message: "You cancelled. No result was received, so nothing is shown as saved." };
const WORD: Record<NodeStatus, string> = { waiting: "Waiting", active: "In progress", succeeded: "Done", finished_unresolved: "Finished with some questions unresolved", finished_problem: "Finished with a problem", finished_unclear: "Finished, outcome unclear", stopped: "Stopped", connection_lost: "Connection ended here; what happened next is unknown" };
const DOT: Record<NodeStatus, IconName> = { waiting: "minus", active: "clock", succeeded: "check", finished_unresolved: "alert", finished_problem: "alert", finished_unclear: "question", stopped: "alert", connection_lost: "question" };
const TONE_ICON: Record<"success" | "info" | "warning" | "error", IconName> = { success: "check", info: "question", warning: "alert", error: "alert" };
const STAGE_LABEL: Record<ActivityLine["stage"], string> = { search: "Search", research: "Research", evidence: "Validation", persist: "Saving" };

const mmss = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const runNote = (note?: string) => {
  const s = note?.match(/status (\S+)$/)?.[1];
  return s === "complete" ? "The research run finished." : s === "partial" ? "The research run finished, but some questions stayed open." : s ? `The research run ended with status "${s}".` : undefined;
};

export interface DiscoverProps { copy: ReactNode; visual: ReactNode; researchEnabled: boolean; reviewedQueries: string[]; quick: Array<{ name: string; href: string }> }

export function Discover({ copy, visual, researchEnabled, reviewedQueries, quick }: DiscoverProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [lines, setLines] = useState<ActivityLine[]>([]);
  const [startedAt, setStartedAt] = useState(0);
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const [lastSeen, setLastSeen] = useState<number | null>(null);
  const [empty, setEmpty] = useState(false);
  const [who, setWho] = useState<Who | "">("");
  const busy = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function run(q: string) {
    if (busy.current || !canStart(phase)) return; // one run at a time, even for a double click
    busy.current = true;
    const ac = new AbortController();
    abort.current = ac;
    setQuery(q); setAsked(q); setLines([]); setOutcome(null); setEmpty(false); setEndedAt(null); setLastSeen(null);
    setStartedAt(Date.now()); setPhase("running");
    let end: Outcome;
    try {
      const res = await fetch("/api/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: q, ...(who ? { who } : {}) }), signal: ac.signal });
      if (!res.ok || !res.body) end = { type: "request_failed", reachable: true, message: `The request wasn't accepted (HTTP ${res.status}). Check the application name or website and try again.` };
      else {
        const r = await readEventStream(res.body, (l) => { setLastSeen(Date.now()); if (l.type === "activity") setLines((prev) => [...prev, l]); });
        end = r.kind === "terminal" ? r.event : ac.signal.aborted ? CANCELLED : { type: "interrupted" };
      }
    } catch {
      end = ac.signal.aborted ? CANCELLED : { type: "request_failed", reachable: false, message: "The request didn't reach the service. Check your connection and try again." };
    }
    abort.current = null;
    busy.current = false;
    setEndedAt(Date.now());
    setOutcome(end);
    setPhase("ended");
    if ((end.type === "complete" || end.type === "curated") && internal(end.path)) router.push(end.path);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) { setEmpty(true); input.current?.focus(); return; }
    void run(q);
  }

  const running = phase === "running";
  const view = outcome ? describeOutcome(outcome) : null;
  const o = outcome;
  const reviewed = new Set(reviewedQueries);
  const retryable = o && (o.type === "request_failed" || o.type === "error" || (o.type === "no_guide" && (o.category === "lookup_failed" || o.category === "site_unreachable")));
  return (
    <section className="h-hero" aria-labelledby="hero-h">
      <div className="h-wrap">
        <div className="h-hero-grid">
          <div className="h-hero-main">
            {copy}
            <form className="h-search" onSubmit={submit} noValidate role="search" aria-label="Find a launch guide">
              <label className="h-label" htmlFor="q">Application name or website</label>
              <div className="h-row">
                <div className="h-field">
                  <Icon name="search" size={20} />
                  <input ref={input} id="q" name="q" type="text" value={query} onChange={(e) => { setQuery(e.target.value); if (empty) setEmpty(false); }} maxLength={200} placeholder="Any application name or its website" autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" aria-invalid={empty} aria-describedby={empty ? "q-error q-hint" : "q-hint"} disabled={running} />
                </div>
                <button type="submit" className="h-go" disabled={running}>{running ? "Researching…" : <>Get launch guide<Icon name="arrow" size={18} /></>}</button>
              </div>
              {empty ? <p id="q-error" className="h-field-error" role="alert"><Icon name="alert" size={16} />Enter an application name or website to continue.</p> : null}
              <div className="h-who">
                <label htmlFor="who">Who will connect? <span className="muted">(optional)</span></label>
                <select id="who" name="who" value={who} onChange={(e) => setWho(e.target.value as Who | "")} disabled={running}>
                  {WHO_CHOICES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </div>
              <p id="q-hint" className="h-hint">Press Enter to search. A website is checked against the application it names.</p>
            </form>
            <div className="h-quick" role="group" aria-label="Open a reviewed guide">
              <span>Reviewed guides:</span>
              {quick.map((q) => <a key={q.href} href={q.href}>{q.name}</a>)}
            </div>
            <p className="h-honest">Three guides are reviewed by a person. Any other application is researched live from its public documentation and labelled AI-generated: it is not reviewed, and what could not be established is shown as Unknown.</p>
            {researchEnabled ? null : <p className="h-notice" role="note"><Icon name="alert" size={16} />Live research isn&apos;t configured on this deployment, so only the reviewed guides open here.</p>}
          </div>
          <div className="h-hero-visual">{visual}</div>
        </div>

        {phase !== "idle" ? (
          <div className="h-work">
            {running && lines.length === 0 ? <p className="h-prov" role="status">Working on it. Waiting for the first update from the service.</p> : null}
            {/* the result comes first: after a long run it must not sit below the whole activity record */}
            {o && view ? (
              <div className={`h-outcome h-outcome--${view.tone}`} role={view.tone === "error" ? "alert" : "status"}>
                <Icon name={TONE_ICON[view.tone]} size={22} />
                <div>
                  <h2>{view.title}</h2>
                  <p>{view.body}</p>
                  {o.type === "complete" || o.type === "curated" ? <div className="h-actions"><a className="button" href={o.path}>Open the guide</a></div> : null}
                  {o.type === "disambiguation" ? (
                    o.choices.length ? (
                      <div className="h-choices">
                        {o.choices.map((c) => {
                          const m = c.label.match(/^(.*?) \((.+)\)$/);
                          const isReviewed = reviewed.has(c.query.trim().toLowerCase());
                          return (
                            <button key={c.query} type="button" className="secondary h-choice" onClick={() => void run(c.query)}>
                              <span className="h-choice-name">{m ? m[1] : c.label}</span>
                              {m ? <span className="h-choice-host">{m[2]}</span> : null}
                              {isReviewed ? <span className="g-status g-status--reviewed"><Icon name="shield-check" size={13} />Reviewed guide</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : <p>Enter the official website instead.</p>
                  ) : null}
                  {o.type === "error" && o.summary ? (
                    <div className="h-unsaved"><h3>Unsaved summary (provisional, not a guide)</h3><p>{o.summary.sentence}</p><p>Biggest blocker: {o.summary.blocker}</p><p>Next action: {o.summary.nextAction}</p></div>
                  ) : null}
                  {retryable ? <div className="h-actions"><button type="button" onClick={() => void run(asked)}>Try again</button><span className="muted">This starts a new request.</span></div> : null}
                  {o.type === "interrupted" ? <div className="h-actions"><button type="button" onClick={() => void run(asked)}>Start again</button></div> : null}
                </div>
              </div>
            ) : null}
            {lines.length > 0 ? <Workspace lines={lines} outcome={outcome} running={running} startedAt={startedAt} endedAt={endedAt} lastSeen={lastSeen} query={asked} onCancel={() => abort.current?.abort()} /> : running ? <div><button type="button" className="secondary" onClick={() => abort.current?.abort()}>Cancel</button></div> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Workspace({ lines, outcome, running, startedAt, endedAt, lastSeen, query, onCancel }: { lines: ActivityLine[]; outcome: Outcome | null; running: boolean; startedAt: number; endedAt: number | null; lastSeen: number | null; query: string; onCancel: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const ending = outcome && outcome.type !== "request_failed" ? outcome : undefined;
  const p = reduceProgress(lines, ending);
  const conn = connection(lastSeen, now);
  const active = p.nodes.find((n) => n.status === "active");
  const unconfirmed = outcome?.type === "interrupted";
  return (
    <section className="h-card" aria-labelledby="run-h">
      <div className="h-run-head">
        <div>
          <h2 id="run-h">{running ? "Researching" : "Research activity"}: {query}</h2>
          <p className="h-run-meta">
            <span>{running ? "Elapsed" : "Ran for"} <strong>{mmss((running ? now : endedAt ?? now) - startedAt)}</strong></span>
            {running ? <span>{conn.state === "quiet" ? `No update for ${conn.seconds} s. The connection may have stalled; you can cancel and start again.` : conn.state === "live" ? `Last update ${conn.seconds} s ago` : "Waiting for the first update"}</span> : null}
          </p>
        </div>
        {running ? <button type="button" className="secondary" onClick={onCancel}>Cancel</button> : null}
      </div>
      {outcome?.type === "complete"
        ? <p className="h-prov">This is the record of what the run did. The saved guide carries its own evidence for every claim.</p>
        : <p className="h-prov"><strong>Provisional.</strong> Nothing here is a finished result until the guide is saved. No estimate of time remaining is shown because none is known.</p>}
      <p className="sr-only" role="status" aria-live="polite">{active ? `${active.label}: in progress` : ""}</p>
      <ol className="h-stages" aria-label="Research stages">
        {p.nodes.map((n) => (
          <li key={n.id} className={`h-stage h-stage--${n.status}`}>
            <span className="h-dot" aria-hidden="true"><Icon name={DOT[n.status]} size={16} /></span>
            <div>
              <h3 className="h-stage-title">{n.label}</h3>
              <p className="h-stage-word"><span className="sr-only">Status: </span>{n.id === "saving" && n.status === "succeeded" ? "Saved" : WORD[n.status]}</p>
              {(n.id === "research" ? runNote(n.note) : n.note) ? <p className="h-stage-note">{n.id === "research" ? runNote(n.note) : n.note}</p> : null}
              {n.id === "research" && n.status !== "waiting" ? (
                <>
                  <ul className="h-lanes" aria-label="Counts reported so far">
                    {p.lanes.map((l) => <li key={l.id} className="h-lane"><strong>{l.count}</strong>{l.label.toLowerCase()}</li>)}
                    {p.round > 0 ? <li className="h-lane"><strong>{p.round}</strong>research round{p.round === 1 ? "" : "s"} started</li> : null}
                  </ul>
                  <p className="h-stage-note">{p.pagesNote}</p>
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      {p.gaps.length ? <div className="h-gaps"><h3>Open questions so far (provisional)</h3><ul>{p.gaps.map((g) => <li key={g}>{g}</li>)}</ul></div> : null}
      <ul className="h-recent" aria-label="Latest activity">{p.recent.map((l) => <li key={l.seq}>{l.message}</li>)}</ul>
      {unconfirmed ? <p className="h-prov">These lines are unconfirmed: the connection ended before a result arrived.</p> : null}
      <div className="h-tech">
        <Disclosure small summary="Technical activity" meta={String(lines.length)}>
          <ol>{lines.map((l) => <li key={l.seq}><span className="muted">{STAGE_LABEL[l.stage]} · {(l.atMs / 1000).toFixed(1)} s</span>: {l.message}</li>)}</ol>
        </Disclosure>
      </div>
    </section>
  );
}
