"use client";
// Search and live research activity. Activity is factual server events and stays PROVISIONAL until the completion
// event arrives; a stream that ends without one is reported as interrupted, whatever the HTTP status.
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { readEventStream, type ActivityLine, type TerminalLine } from "../../src/lib/app/protocol.ts";

type State =
  | { phase: "idle" }
  | { phase: "running" }
  | { phase: "ended"; result: TerminalLine | { type: "interrupted" } | { type: "request_failed"; message: string } };

const STAGE: Record<ActivityLine["stage"], string> = { search: "Search", research: "Research", evidence: "Validation", persist: "Saving" };
const internal = (path: string) => path.startsWith("/g/") || path.startsWith("/guides/");

export function SearchPanel() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<State>({ phase: "idle" });
  const [lines, setLines] = useState<ActivityLine[]>([]);
  const abort = useRef<AbortController | null>(null);

  async function run(q: string) {
    const ac = new AbortController();
    abort.current = ac;
    setQuery(q);
    setLines([]);
    setState({ phase: "running" });
    try {
      const res = await fetch("/api/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: q }), signal: ac.signal });
      if (!res.ok || !res.body) { setState({ phase: "ended", result: { type: "request_failed", message: "The request was not accepted. Enter an application name or website." } }); return; }
      const outcome = await readEventStream(res.body, (l) => { if (l.type === "activity") setLines((prev) => [...prev, l]); });
      if (outcome.kind === "interrupted") { setState({ phase: "ended", result: ac.signal.aborted ? { type: "cancelled", message: "Cancelled. Nothing was saved." } : { type: "interrupted" } }); return; }
      const t = outcome.event;
      setState({ phase: "ended", result: t });
      if ((t.type === "complete" || t.type === "curated") && internal(t.path)) router.push(t.path);
    } catch {
      setState({ phase: "ended", result: ac.signal.aborted ? { type: "cancelled", message: "Cancelled. Nothing was saved." } : { type: "interrupted" } });
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (query.trim() && state.phase !== "running") void run(query.trim());
  }

  const result = state.phase === "ended" ? state.result : null;
  return (
    <section aria-label="Find a launch guide">
      <form className="search" onSubmit={submit}>
        <label htmlFor="q">Application name or website
          <input id="q" name="q" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={200} placeholder="For example: Todoist or https://todoist.com" autoComplete="off" required />
        </label>
        <button type="submit" disabled={state.phase === "running"}>{state.phase === "running" ? "Researching…" : "Get launch guide"}</button>
        {state.phase === "running" ? <button type="button" className="secondary" onClick={() => abort.current?.abort()}>Cancel</button> : null}
      </form>

      <div role="status" aria-live="polite">
        {state.phase === "running" ? <p>Researching. A new guide usually takes a couple of minutes. Findings below are <strong>provisional</strong> until the guide is complete.</p> : null}
        {result?.type === "complete" ? <p>Guide saved. <a href={result.path}>Open the guide</a>.</p> : null}
        {result?.type === "curated" ? <p>A reviewed guide exists. <a href={result.path}>Open the {result.name} guide</a>.</p> : null}
        {result?.type === "no_guide" ? <p><strong>No guide.</strong> {result.message}</p> : null}
        {result?.type === "refused" ? <p><strong>Research not started.</strong> {result.message}</p> : null}
        {result?.type === "cancelled" ? <p>{result.message}</p> : null}
        {result?.type === "request_failed" ? <p>{result.message}</p> : null}
        {result?.type === "interrupted" ? <p><strong>The research was interrupted</strong> before it finished, so there is no guide and no share link. The lines below are unconfirmed. <button type="button" onClick={() => void run(query)}>Try again</button></p> : null}
        {result?.type === "error" ? (
          <div>
            <p><strong>Not completed.</strong> {result.message}</p>
            {result.summary ? <div className="box warn"><h3>Unsaved summary</h3><p>{result.summary.sentence}</p><p>Biggest blocker: {result.summary.blocker}</p><p>Next action: {result.summary.nextAction}</p></div> : null}
          </div>
        ) : null}
      </div>

      {result?.type === "disambiguation" ? (
        <div>
          <p>{result.message}</p>
          <div className="choices">{result.choices.map((c) => <button key={c.query} type="button" className="secondary" onClick={() => void run(c.query)}>{c.label}</button>)}</div>
          {result.choices.length === 0 ? <p>Enter the official website instead.</p> : null}
        </div>
      ) : null}

      {lines.length ? (
        <div className="activity">
          <h2>What the agent is doing</h2>
          <ol>{lines.map((l) => <li key={l.seq}><span className="muted">{STAGE[l.stage]} · {(l.atMs / 1000).toFixed(1)}s</span> — {l.message}</li>)}</ol>
        </div>
      ) : null}
    </section>
  );
}
