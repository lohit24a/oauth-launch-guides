// A recorded correction for a historical share: shown above the frozen guide, which itself stays exactly as saved.
import type { Correction } from "../../src/lib/persist/corrections.ts";
import "./guide/guide.css";
import { Icon } from "./guide/Icon.tsx";

export function CorrectionNotice({ correction }: { correction: Correction }) {
  return (
    <div className="g-wrap">
      <div className="g-correction" role="alert" aria-label="Correction">
        <span className="g-correction-icon"><Icon name="alert" size={22} /></span>
        <div>
          <p className="g-correction-title">Do not rely on this saved guide</p>
          <p><strong>Correction recorded {correction.recordedAt}:</strong> {correction.notice}</p>
          <p className="g-correction-keep">The saved guide below is kept unchanged as a record of what was generated.</p>
        </div>
      </div>
    </div>
  );
}
