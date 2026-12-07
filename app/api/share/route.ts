// Frozen copy of a reviewed guide for sharing. No paid call; idempotent by content.
import { snapshotStore } from "../../../src/lib/app/compose.ts";
import { handleShareCurated } from "../../../src/lib/app/http.ts";
import { productionCurated } from "../../../src/lib/curated/registry.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handleShareCurated(request, () => ({ curated: productionCurated(), store: snapshotStore(process.env), provenance: "production" as const }));
}
