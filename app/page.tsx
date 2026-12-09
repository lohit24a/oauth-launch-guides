import { SearchPanel } from "./components/SearchPanel.tsx";
import { productionCurated, reviewDue } from "../src/lib/curated/registry.ts";
import { buildGuide } from "../src/lib/guide/build.ts";
import { timingLine } from "../src/lib/guide/present.ts";

export const dynamic = "force-dynamic";

export default function Page() {
  const today = new Date().toISOString().slice(0, 10);
  const library = productionCurated().list().flatMap((g) => {
    const r = buildGuide(g.ledger, {}, g.evaluationDate, { mode: "curated", reviewed: true });
    return r.kind === "guide" ? [{ g, guide: r.guide }] : [];
  });
  return (
    <div className="narrow">
      <h1>Can you launch your OAuth app, and what will block it?</h1>
      <p>Search an application. You get what you can do today, what stands between you and a public launch, who has to approve it, and the evidence behind each line.</p>
      <SearchPanel />
      <h2>Reviewed guides</h2>
      {library.length ? (
        <ul>{library.map(({ g, guide }) => (
          <li key={g.slug}>
            <a href={`/guides/${g.slug}`}>{guide.identity.canonicalName}</a> <span className="badge">Reviewed</span>{reviewDue(g, today) ? <strong> Review due</strong> : null}
            <div>{guide.verdict.sentence}</div>
            <div className="muted">Testing: {timingLine(guide.timelines.test_ready)}</div>
            <div className="muted">Public launch: {timingLine(guide.timelines.production_ready)}</div>
          </li>
        ))}</ul>
      ) : <p className="muted">No guide has been reviewed by a person yet. Guides you generate are labelled AI-generated.</p>}
    </div>
  );
}
