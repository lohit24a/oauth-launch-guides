// The current version of a reviewed guide from the repository. Sharing saves a frozen copy (see ShareButton).
import { notFound } from "next/navigation";
import { productionCurated, reviewDue } from "../../../src/lib/curated/registry.ts";
import { buildSnapshot, guideFromSnapshot } from "../../../src/lib/persist/snapshot.ts";
import { GuideView } from "../../components/GuideView.tsx";
import { UnsupportedScenario } from "../../components/ScenarioNotice.tsx";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const first = (s: Search) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : v]));

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Search> }) {
  const { slug } = await params;
  const guide = productionCurated().latest(slug);
  if (!guide) notFound();
  const built = buildSnapshot(guide.ledger, { reviewStatus: "reviewed", evaluationDate: guide.evaluationDate, now: new Date(`${guide.review.reviewedAt}T00:00:00Z`), pipeline: {}, curated: { slug: guide.slug, version: guide.version }, review: guide.review });
  if (built.kind !== "snapshot") notFound();
  const basePath = `/guides/${slug}`;
  const view = guideFromSnapshot(built.snapshot, first(await searchParams));
  if (view.kind === "unsupported") return <UnsupportedScenario requested={view.requested} supported={view.supported} basePath={basePath} />;
  return <GuideView guide={view.guide} snapshot={built.snapshot} scenarioKey={view.scenarioKey} basePath={basePath} curatedSlug={slug} reviewDue={reviewDue(guide, new Date().toISOString().slice(0, 10))} />;
}
