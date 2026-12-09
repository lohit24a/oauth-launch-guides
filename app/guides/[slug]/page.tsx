// The current version of a reviewed guide from the repository. Sharing saves a frozen copy (see ShareButton).
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pageMetadata } from "../../../src/lib/app/site.ts";
import { productionCurated, reviewDue } from "../../../src/lib/curated/registry.ts";
import { buildGuide } from "../../../src/lib/guide/build.ts";
import { buildSnapshot, guideFromSnapshot } from "../../../src/lib/persist/snapshot.ts";
import { GuideView } from "../../components/GuideView.tsx";
import { UnsupportedScenario } from "../../components/ScenarioNotice.tsx";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const first = (s: Search) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : v]));

// The title and description name the application and what a guide covers; they never state a verdict (the verdict depends on the
// reader's scenario). A known guide opts in to indexing only on the production deployment, with the bare path as its canonical URL
// (scenario query strings canonicalise to it); an unknown slug inherits the layout's noindex (src/lib/app/site.ts).
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const guide = productionCurated().latest(slug);
  if (!guide) return { title: "Guide not found" };
  const built = buildGuide(guide.ledger, {}, guide.evaluationDate, { mode: "curated", reviewed: true });
  const name = built.kind === "guide" ? built.guide.identity.canonicalName : slug;
  return pageMetadata(process.env, {
    path: `/guides/${guide.slug}`,
    title: `${name} OAuth launch guide (reviewed)`,
    description: `What you can test, what needs approval and what blocks launch for ${name} OAuth, from a guide a person reviewed, with the evidence behind each claim.`,
  });
}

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
