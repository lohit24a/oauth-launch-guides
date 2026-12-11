// Compact identity strip: the application, whether a person reviewed this guide, its version and dates, and sharing.
import type { Snapshot } from "../../../src/lib/persist/snapshot.ts";
import type { Guide } from "../../../src/lib/guide/types.ts";
import { initials } from "../../../src/lib/guide/view.ts";
import { Icon } from "./Icon.tsx";
import { ShareButton } from "../ShareButton.tsx";
import { CopyButton } from "./CopyButton.tsx";

export function GuideHeader({ guide, snapshot, markdown, curatedSlug, reviewDue }: { guide: Guide; snapshot: Snapshot; markdown: string; curatedSlug?: string; reviewDue?: boolean }) {
  const reviewed = snapshot.reviewStatus === "reviewed";
  const hosts = guide.identity.officialHosts;
  const host = hosts.slice(0, 2).join(", ") + (hosts.length > 2 ? ` +${hosts.length - 2} more` : "");
  return (
    <header className="g-head">
      <div className="g-head-main">
        <span className="g-logo" aria-hidden="true">{initials(guide.identity.canonicalName)}</span>
        <div className="g-head-text">
          <h1 className="g-title">{guide.identity.canonicalName}</h1>
          <p className="g-meta">
            {reviewed
              ? <span className="g-status g-status--reviewed"><Icon name="shield-check" size={15} />Reviewed by a person</span>
              : <span className="g-status g-status--ai"><Icon name="sparkle" size={15} />AI-generated</span>}
            {snapshot.curated ? <span className="g-meta-item">Version {snapshot.curated.version}</span> : null}
            {guide.identity.homepageUrl ? <span className="g-meta-item" title={hosts.join(", ")}>{guide.identity.provider ?? guide.identity.canonicalName} · {host}</span> : null}
            <span className="g-meta-item">Evaluated {guide.evaluationDate}</span>
          </p>
        </div>
      </div>
      <div className="g-head-actions"><ShareButton {...(curatedSlug ? { curatedSlug } : {})} /><CopyButton text={markdown} label="Copy as Markdown" done="Guide copied as Markdown." /></div>
      <p className="g-status-note">
        {reviewed && snapshot.review
          ? <>Reviewed by {snapshot.review.reviewer} on {snapshot.review.reviewedAt} against listed sources. Next check due {snapshot.review.recheckAt}.{reviewDue ? <strong className="g-due"> Review due.</strong> : null}</>
          : <>Researched by an agent on {guide.evaluationDate}. Automatically checked, not yet reviewed by a person. Confirm reported or unknown claims before committing to a launch date.</>}
      </p>
    </header>
  );
}
