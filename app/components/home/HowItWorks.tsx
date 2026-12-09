// "Research-backed decisions, not guesswork": how a guide is made and how far to trust it. Three principles, the difference
// between a reviewed and an AI-generated guide, and one real piece of evidence from a reviewed guide. No testimonials, no
// counts, no accuracy claims.
import type { EvidenceExample } from "../../../src/lib/guide/home.ts";
import { EvidenceItem } from "../guide/Evidence.tsx";
import { Icon } from "../guide/Icon.tsx";

export function HowItWorks({ example }: { example: EvidenceExample | null }) {
  return (
    <>
      <div className="h-principles">
        <div className="h-principle">
          <h3><Icon name="shield-check" size={20} />Reviewed where available</h3>
          <p>For the guides in the library, a person read the sources and approved the wording. The reviewer and the review date are on every reviewed guide, and a guide past its review date says so.</p>
        </div>
        <div className="h-principle">
          <h3><Icon name="quote" size={20} />Every claim links to evidence</h3>
          <p>Each statement that decides a verdict carries a label (Tested, Sourced, Reported or Unknown), the exact quotation, its source and the date it was retrieved. A statement the sources do not support is not shown as a finding.</p>
        </div>
        <div className="h-principle">
          <h3><Icon name="question" size={20} />Honest about what is unknown</h3>
          <p>When evidence is missing the guide says <strong>Unknown</strong> and names the page to check. It does not invent a timeline, a price or an approval, and an answer that depends on your choices is shown as depending on them.</p>
        </div>
      </div>
      <div className="h-two">
        <div className="h-compare">
          <h3>Reviewed and AI-generated guides</h3>
          <dl>
            <dt>Reviewed</dt><dd>Checked by a person against the listed sources, with a reviewer and a date. Only these appear in the library above.</dd>
            <dt>AI-generated</dt><dd>Researched on request from public documentation. Every finding is checked against the retrieved text before it can affect the guide. Labelled AI-generated: not reviewed by a person, and only as reliable as the pages it could read.</dd>
            <dt>Both</dt><dd>The verdict is computed in code from validated claims, not written by a model.</dd>
          </dl>
        </div>
        {example ? (
          <div className="h-example">
            <h3>One piece of evidence, as it appears</h3>
            <p>From the reviewed {example.name} guide: the quotation behind its biggest blocker, with its label, source and retrieval date.</p>
            <EvidenceItem v={example.view} />
            <a className="h-example-link" href={example.href}>See it in the {example.name} guide<Icon name="arrow" size={15} /></a>
          </div>
        ) : null}
      </div>
    </>
  );
}
