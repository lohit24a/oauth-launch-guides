// The homepage: what the product does, where to type, how one choice changes a launch, the reviewed library and how far to
// trust it. Server composition only: the demonstration, the cards and the evidence example are computed from the reviewed
// guides by src/lib/guide/home.ts (no model call). The client receives only small view data, never a ledger.
import "./components/guide/guide.css";
import "./components/home/home.css";
import { CATALOG } from "../src/lib/curated/catalog.ts";
import { productionCurated } from "../src/lib/curated/registry.ts";
import { demoModel, evidenceExample, libraryCard } from "../src/lib/guide/home.ts";
import { pageMetadata, SITE_DESCRIPTION, webApplicationJsonLd } from "../src/lib/app/site.ts";
import { TileDefs } from "./components/guide/LaunchTile.tsx";
import { Icon } from "./components/guide/Icon.tsx";
import { Discover } from "./components/home/Discover.tsx";
import { HeroVisual } from "./components/home/HeroVisual.tsx";
import { HowItWorks } from "./components/home/HowItWorks.tsx";
import { Library } from "./components/home/Library.tsx";
import { ProductDemo } from "./components/home/ProductDemo.tsx";

export const dynamic = "force-dynamic";

// Indexable only on the production deployment (canonical and Open Graph are absolute; see src/lib/app/site.ts).
export const metadata = pageMetadata(process.env, { path: "/", description: SITE_DESCRIPTION });

const ORDER = ["gmail", "github-oauth-apps", "slack"];
// One minimal, accurate description of the site; the url is added only when the production origin is known.
const JSON_LD = JSON.stringify(webApplicationJsonLd(process.env)).replace(/</g, "\\u003c");;

export default function Page() {
  const today = new Date().toISOString().slice(0, 10);
  const guides = productionCurated().list().sort((a, b) => (ORDER.indexOf(a.slug) + 1 || 99) - (ORDER.indexOf(b.slug) + 1 || 99));
  const cards = guides.flatMap((g) => { const c = libraryCard(g, today); return c ? [c] : []; });
  const gmail = guides.find((g) => g.slug === "gmail");
  const demo = gmail ? demoModel(gmail) : null;
  const example = gmail ? evidenceExample(gmail) : null;
  const slugs = new Set(guides.map((g) => g.slug));
  const reviewedQueries = CATALOG.filter((e) => slugs.has(e.id)).flatMap((e) => [e.name, ...e.aliases]).map((s) => s.toLowerCase());
  return (
    <div className="h-page">
      <TileDefs />
      <Discover
        researchEnabled={process.env.GENERATION_ENABLED === "true"}
        reviewedQueries={reviewedQueries}
        quick={cards.map((c) => ({ name: c.name, href: c.href }))}
        visual={<HeroVisual />}
        copy={(
          <>
            <p className="h-kicker"><Icon name="route" size={16} />OAuth launch intelligence for developers</p>
            <h1 id="hero-h" className="h-title">Know what it takes to <em>launch.</em></h1>
            <p className="h-lead">Find out what you can test today, what needs approval and what stands between your OAuth integration and production. Reviewed guides open instantly; type any other application and it is researched live.</p>
          </>
        )}
      />

      {demo && gmail ? (
        <section className="h-sec h-wrap" aria-labelledby="demo-h">
          <div className="h-sec-head">
            <p className="h-kicker">See it work</p>
            <h2 id="demo-h">See how one choice changes your launch</h2>
            <p>This is the reviewed {demo.name} guide. Change what your app needs to do or who will connect, and the decision, the approvals and the launch path change with it.</p>
          </div>
          <ProductDemo model={demo} reviewedAt={gmail.review.reviewedAt} />
        </section>
      ) : null}

      <section id="guides" className="h-sec h-wrap" aria-labelledby="guides-h">
        <div className="h-sec-head">
          <p className="h-kicker">Reviewed guides</p>
          <h2 id="guides-h">Guides a person has reviewed</h2>
          <p>Each one was read against its sources by a reviewer. Open one to personalize it and to see the evidence behind every line.</p>
        </div>
        <Library cards={cards} />
      </section>

      <section id="how-it-works" className="h-sec h-wrap" aria-labelledby="how-h">
        <div className="h-sec-head">
          <p className="h-kicker">How it works</p>
          <h2 id="how-h">Research-backed decisions, not guesswork</h2>
          <p>A guide is only as good as the evidence behind it, so the evidence is the product.</p>
        </div>
        <HowItWorks example={example} />
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON_LD }} />
    </div>
  );
}
