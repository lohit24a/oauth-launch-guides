// A shared guide: renders the stored snapshot only. No model call, no research, no recomputation by newer code.
// A recorded correction for a known misleading share is shown above it; the snapshot itself is never changed.
import { notFound } from "next/navigation";
import { snapshotStore } from "../../../src/lib/app/compose.ts";
import { correctionFor } from "../../../src/lib/persist/corrections.ts";
import { guideFromSnapshot } from "../../../src/lib/persist/snapshot.ts";
import { isShareId } from "../../../src/lib/persist/store.ts";
import { CorrectionNotice } from "../../components/CorrectionNotice.tsx";
import { GuideView } from "../../components/GuideView.tsx";
import { UnsupportedScenario } from "../../components/ScenarioNotice.tsx";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shared launch guide — OAuth Launch Guides", robots: { index: false, follow: false } };

type Search = Record<string, string | string[] | undefined>;
const first = (s: Search) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : v]));

export default async function Page({ params, searchParams }: { params: Promise<{ shareId: string }>; searchParams: Promise<Search> }) {
  const { shareId } = await params;
  if (!isShareId(shareId)) notFound();
  let snapshot;
  try { snapshot = await snapshotStore(process.env).get(shareId); }
  catch { return <div className="narrow"><p>The saved guide could not be loaded right now. Nothing has been changed; please try again.</p></div>; }
  if (!snapshot) notFound();
  const basePath = `/g/${shareId}`;
  const correction = correctionFor(shareId);
  const notice = correction ? <CorrectionNotice correction={correction} /> : null;
  const view = guideFromSnapshot(snapshot, first(await searchParams));
  if (view.kind === "unsupported") return <>{notice}<UnsupportedScenario requested={view.requested} supported={view.supported} basePath={basePath} /></>;
  const due = snapshot.review ? new Date().toISOString().slice(0, 10) > snapshot.review.recheckAt : false;
  return <>{notice}<GuideView guide={view.guide} snapshot={snapshot} scenarioKey={view.scenarioKey} basePath={basePath} reviewDue={due} /></>;
}
