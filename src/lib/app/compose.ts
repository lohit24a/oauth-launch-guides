// Production composition root (server only). Live research is enabled only when every safeguard is configured;
// otherwise the same pipeline runs with a control that refuses, so curated matches and disambiguation still work.
import path from "node:path";
import { CostLedger } from "../claude/ledger.ts";
import { ResponsesLlm } from "../claude/responses.ts";
import { productionCurated } from "../curated/registry.ts";
import { loadHumanObservations } from "../evidence/humanObs.ts";
import { collectSecrets } from "../evidence/sanitize.ts";
import { SupabaseControl, visitorKey, type GenerationControl } from "../persist/control.ts";
import { SupabaseStore, supabaseFromEnv, type SnapshotStore } from "../persist/store.ts";
import type { GenerateDeps } from "./generate.ts";
import { fileTrace } from "./trace.ts";

type Env = Record<string, string | undefined>;

const disabledControl: GenerationControl = { reserve: async () => ({ ok: false, reason: "generation_disabled" }), finish: async () => {} };
const unavailableStore: SnapshotStore = { kind: "production", save: async () => { throw new Error("persist_unavailable"); }, get: async () => null };

export function snapshotStore(env: Env): SnapshotStore {
  const sb = supabaseFromEnv(env);
  return sb ? new SupabaseStore(sb) : unavailableStore;
}

export function composeGeneration(env: Env, headers: Headers): { deps: GenerateDeps; visitor: string; enabled: boolean } {
  const secrets = [...collectSecrets(env), ...[env["SUPABASE_SECRET_KEY"], env["VISITOR_HASH_SECRET"]].filter((s): s is string => !!s && s.length >= 8)];
  const supabase = supabaseFromEnv(env);
  const key = env["OPENAI_API_KEY"]; // the only production model provider (GPT-6.2 Sol, owner decision 2026-12-10)
  const visitor = visitorKey(headers, env);
  // a cap that was set but cannot be read refuses research rather than running without it
  const rawCap = env["GENERATION_TASK_CAP_USD"];
  const cap = Number(rawCap);
  const capUnusable = rawCap !== undefined && !(cap > 0);
  const enabled = env["GENERATION_ENABLED"] === "true" && !!key && !!supabase && !!visitor && !capUnusable;
  // local controlled testing only: a task-wide cap on top of the per-run guard and the database limits
  const ledger = cap > 0 ? new CostLedger(path.join(process.cwd(), ".research-data", "phase3a-ledger.jsonl")) : null;
  if (ledger) console.log(JSON.stringify({ spendCap: "active", taskCapUsd: cap, recordedUsd: Number(ledger.totals().totalUsd.toFixed(6)) }));
  const spend = ledger ? { spend: { ledger, taskCapUsd: cap } } : {};
  const deps: GenerateDeps = {
    ...spend,
    provenance: "production",
    llm: (gov, guard) => new ResponsesLlm(key ?? "", guard, gov),
    // official pages that arrive as empty shells: one rendered read each through Jina Reader (owner decision
    // 2026-12-10); free without a key, an optional JINA_API_KEY raises its rate limit
    reader: { enabled: true, ...(env["JINA_API_KEY"] ? { apiKey: env["JINA_API_KEY"] } : {}) },
    store: snapshotStore(env),
    control: enabled ? new SupabaseControl(supabase!) : disabledControl,
    curated: productionCurated(),
    human: loadHumanObservations(path.join(process.cwd(), "experiments", "phase1", "human-observations"), secrets),
    secrets,
    // local diagnosis only: never on Vercel
    ...(env["GENERATION_TRACE"] === "true" && !env["VERCEL"] ? { trace: fileTrace(path.join(process.cwd(), ".research-runs", "trace"), secrets) } : {}),
  };
  return { deps, visitor: visitor ?? "unconfigured", enabled };
}
