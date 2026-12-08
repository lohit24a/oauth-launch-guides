// A recorded correction for a historical share: shown above the frozen guide, which itself stays exactly as saved.
import type { Correction } from "../../src/lib/persist/corrections.ts";

export function CorrectionNotice({ correction }: { correction: Correction }) {
  return (
    <div className="box warn" role="alert" aria-label="Correction">
      <p><strong>Correction recorded {correction.recordedAt}:</strong> {correction.notice}</p>
      <p>The saved guide below is kept unchanged as a record of what was generated.</p>
    </div>
  );
}
