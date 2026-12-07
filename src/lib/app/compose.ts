// Production composition root (server only). Live research is enabled only when every safeguard is configured;
// otherwise the same pipeline runs with a control that refuses, so curated matches and disambiguation still work.
import path from "node:path";
import { PaidClient } from "../claude/client.ts";
import { GovernedLlm } from "../claude/port.ts";
import { productionCurated } from "../curated/registry.ts";
import { loadHumanObservations } from "../evidence/humanObs.ts";
import { collectSecrets } from "../evidence/sanitize.ts";
import { SupabaseControl, visitorKey, type GenerationControl } from "../persist/control.ts";
import { SupabaseStore, supabaseFromEnv, type SnapshotStore } from "../persist/store.ts";
import type { GenerateDeps } from "./generate.ts";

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
  const key = env["ANTHROPIC_API_KEY"];
  const visitor = visitorKey(headers, env);
  const enabled = env["GENERATION_ENABLED"] === "true" && !!key && !!supabase && !!visitor;
  const deps: GenerateDeps = {
    provenance: "production",
    llm: (gov, guard) => new GovernedLlm(new PaidClient(key ?? "", guard), gov),
    store: snapshotStore(env),
    control: enabled ? new SupabaseControl(supabase!) : disabledControl,
    curated: productionCurated(),
    human: loadHumanObservations(path.join(process.cwd(), "experiments", "phase1", "human-observations"), secrets),
    secrets,
  };
  return { deps, visitor: visitor ?? "unconfigured", enabled };
}
