"use client";
// Scenario questions as native single-choice radio groups: short options as chips, long ones one per line in full with their
// scopes. Changing an answer navigates to the precomputed result for that scenario (no research, no model call); without
// JavaScript the same form submits as a GET. "Not decided" is a real choice and stays distinct from every answer. Only question
// text crosses to the client, never the guide.
//
// The panel is ONE native <details> whose `open` attribute is the visible state at every width, kept in React state: it renders
// open (so it is complete without JavaScript and hydration matches), collapses once after hydration on a narrow viewport unless the
// visitor has already toggled it, and a toggle the visitor makes is remembered by this instance, which stays mounted while an answer
// navigates to the next precomputed variant. Nothing touches the DOM before hydration.
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { scenarioUrlFor } from "../../../src/lib/guide/scenarioUrl.ts";
import { Icon } from "./Icon.tsx";

export interface PanelOption { id: string; label: string; full: string; scopes: string[] }
export interface PanelQuestion { id: string; prompt: string; reason: string; selectedId: string | null; selectedLabel: string | null; options: PanelOption[]; collapsed: boolean; list: boolean }
type Answers = Record<string, string>;

const SHORT: Record<string, string> = { capability: "Capability", audience: "Audience", integration: "Integration", data: "Data" };

export function ScenarioPanel({ basePath, scenarioKey, questions, resultText }: { basePath: string; scenarioKey: string; questions: PanelQuestion[]; resultText: string }) {
  const router = useRouter();
  const fromServer = (): Answers => Object.fromEntries(questions.flatMap((q) => (q.selectedId ? [[q.id, q.selectedId]] : [])));
  const [state, setState] = useState<{ key: string; answers: Answers }>({ key: scenarioKey, answers: fromServer() });
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(true);
  const touched = useRef(false);
  // Collapse once after hydration on a narrow viewport unless the visitor already chose; a link to #scenario (the "Personalize this
  // guide" jump under the verdict, or a shared address) opens it, so the editor is never hidden behind its own anchor.
  useEffect(() => {
    const targeted = () => window.location.hash === "#scenario";
    const show = () => { touched.current = true; setOpen(true); };
    if (targeted()) touched.current = true;
    else if (window.matchMedia("(max-width: 63.99rem)").matches) setOpen(false);
    const onClick = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.('a[href="#scenario"]')) show(); };
    const onHash = () => { if (targeted()) show(); };
    document.addEventListener("click", onClick);
    window.addEventListener("hashchange", onHash);
    return () => { document.removeEventListener("click", onClick); window.removeEventListener("hashchange", onHash); };
  }, []);
  // the address is the source of truth (back and forward buttons): follow it when it changes
  if (state.key !== scenarioKey) setState({ key: scenarioKey, answers: fromServer() });

  // answers the address carries that no question here asks (the choice made on the search form) are kept
  const kept = Object.fromEntries([...new URLSearchParams(scenarioKey)].filter(([k]) => !questions.some((q) => q.id === k)));
  function choose(id: string, value: string) {
    const answers = { ...state.answers };
    if (value === "") delete answers[id]; else answers[id] = value;
    setState({ key: state.key, answers });
    start(() => router.push(scenarioUrlFor(basePath, { ...kept, ...answers }), { scroll: false }));
  }
  function submit(e: FormEvent) { e.preventDefault(); start(() => router.push(scenarioUrlFor(basePath, { ...kept, ...state.answers }), { scroll: false })); }

  if (questions.length === 0) return null;
  const answered = questions.filter((q) => state.answers[q.id] !== undefined).length;
  const chosen = questions.flatMap((q) => { const o = q.options.find((x) => x.id === state.answers[q.id]); return o ? [`${SHORT[q.id] ?? q.prompt}: ${o.label}`] : []; });
  const summary = answered === 0 ? "Nothing selected: showing the supported range" : `${chosen.join(" · ")}${answered < questions.length ? ` · ${questions.length - answered} not decided` : ""}`;
  return (
    <section id="scenario" className="g-scenario" aria-labelledby="scenario-h" aria-busy={pending}>
      <details open={open} onToggle={(e) => { const now = e.currentTarget.open; if (now !== open) { touched.current = true; setOpen(now); } }}>
        <summary>
          <span className="g-scenario-text"><span id="scenario-h" className="g-scenario-title">Personalize this guide</span><span className="g-scenario-sum">{summary}</span></span>
          <span className="g-scenario-edit">{open ? "Hide" : "Edit scenario"}</span>
          <Icon name="chevron" size={18} className="g-disc-chevron g-scenario-chevron" />
        </summary>
        <form method="get" action={basePath} onSubmit={submit} className="g-scenario-form">
          {Object.entries(kept).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          {questions.map((q) => {
            const current = state.answers[q.id] ?? "";
            const picked = q.options.find((o) => o.id === current);
            const name = (id: string, text: string, scopes: string[], mark: boolean) => (
              <label key={id || "none"} className={mark ? "g-choice" : "g-chip-choice"}>
                <input type="radio" name={q.id} value={id} checked={current === id} onChange={() => choose(q.id, id)} />
                {mark
                  ? <span className="g-choice-body"><span className="g-choice-mark" aria-hidden="true" /><span className="g-choice-text">{text}{scopes.length ? <code className="g-choice-scopes">{scopes.join(", ")}</code> : null}</span></span>
                  : <span className={id === "" ? "g-chip-none" : undefined}>{text}</span>}
              </label>
            );
            const controls = (
              <div className={q.list ? "g-choices" : "g-chips"}>
                {name("", "Not decided", [], false)}
                {q.options.map((o) => name(o.id, o.full, o.scopes, q.list))}
              </div>
            );
            return (
              <fieldset key={q.id} className="g-q">
                <legend>{q.prompt}</legend>
                {q.collapsed
                  ? <details className="g-more"><summary>{picked ? <>Selected: <strong>{picked.full}</strong> · </> : null}Show all {q.options.length} options</summary>{controls}</details>
                  : controls}
              </fieldset>
            );
          })}
          <details className="g-why"><summary>Why we ask</summary><ul>{questions.map((q) => <li key={q.id}><strong>{q.prompt}</strong> {q.reason}</li>)}</ul></details>
          <noscript><button type="submit">Apply choices</button></noscript>
        </form>
      </details>
      <p className="sr-only" role="status" aria-live="polite">{pending ? "Updating the result for your choices" : `Result: ${resultText}`}</p>
    </section>
  );
}
