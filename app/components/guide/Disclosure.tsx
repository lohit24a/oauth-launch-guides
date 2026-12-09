// The one disclosure pattern: a native <details>, so it works without JavaScript and exposes its expanded state to
// assistive technology. Used for Details sections and, in its small form, for evidence.
import type { ReactNode } from "react";
import { Icon } from "./Icon.tsx";

export function Disclosure({ summary, meta, children, open, id, small }: { summary: ReactNode; meta?: ReactNode; children: ReactNode; open?: boolean; id?: string; small?: boolean }) {
  return (
    <details className={`g-disc${small ? " g-disc--small" : ""}`} {...(open ? { open: true } : {})} {...(id ? { id } : {})}>
      <summary><span className="g-disc-title">{summary}</span>{meta ? <span className="g-disc-meta"><span className="sr-only">: </span>{meta}</span> : null}<Icon name="chevron" size={small ? 14 : 18} className="g-disc-chevron" /></summary>
      <div className="g-disc-body">{children}</div>
    </details>
  );
}
