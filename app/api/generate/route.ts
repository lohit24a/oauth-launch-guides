import { composeGeneration } from "../../../src/lib/app/compose.ts";
import { handleGenerate } from "../../../src/lib/app/http.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 200; // the pipeline aborts itself at 175 s

export function POST(request: Request) {
  return handleGenerate(request, () => composeGeneration(process.env, request.headers));
}
