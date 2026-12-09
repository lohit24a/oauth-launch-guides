// What every guide component reads: the guide for the selected scenario and the source list that backs its evidence.
import type { Guide } from "../../../src/lib/guide/types.ts";
import type { SourceRefLike } from "../../../src/lib/guide/view.ts";

export interface GuideCtx { guide: Guide; refs: SourceRefLike[] }
