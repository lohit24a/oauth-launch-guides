// Hands-on effort and external waiting as two separately styled, constant-width segments. Width never encodes duration:
// a known range is printed, an unknown one is dashed and says "unknown". Never a zero, a sum or a proportional bar.
import type { Seg } from "../../../src/lib/guide/view.ts";
import { Icon } from "./Icon.tsx";

export function Track({ hands, wait }: { hands: Seg; wait: Seg }) {
  return (
    <div className="g-track">
      <span className={`g-seg g-seg--hands g-seg--${hands.state}`}><Icon name="wrench" size={14} /><span className="g-seg-k">Hands-on</span><span className="g-seg-v">{hands.text}</span></span>
      <span className={`g-seg g-seg--wait g-seg--${wait.state}`}><Icon name="clock" size={14} /><span className="g-seg-k">Waiting</span><span className="g-seg-v">{wait.text}</span></span>
    </div>
  );
}
