// Task spending baseline for a multi-run task: captured ONCE from the actual recorded ledger total, then reused by
// every later build (retries, reruns, new processes) so the cumulative ceiling never moves. Fails closed if invalid.
import fs from "node:fs";
import path from "node:path";
import { istTimestamp } from "../evidence/sanitize.ts";

export interface TaskBaseline { baselineUsd: number; ceilingUsd: number; createdAtIst: string }

function valid(j: unknown): j is TaskBaseline {
  const b = j as Partial<TaskBaseline> | null;
  return !!b && typeof b === "object" && Number.isFinite(b.baselineUsd) && Number.isFinite(b.ceilingUsd) && typeof b.createdAtIst === "string"
    && (b.baselineUsd as number) >= 0 && (b.ceilingUsd as number) >= (b.baselineUsd as number);
}

export function loadOrCreateBaseline(file: string, currentTotalUsd: number, allowanceUsd: number, now: Date = new Date()): TaskBaseline {
  if (fs.existsSync(file)) {
    let parsed: unknown;
    try { parsed = JSON.parse(fs.readFileSync(file, "utf8")); } catch { throw new Error("task_baseline_invalid: unreadable"); }
    if (!valid(parsed)) throw new Error("task_baseline_invalid: bad shape");
    return parsed;
  }
  if (!Number.isFinite(currentTotalUsd) || currentTotalUsd < 0 || !Number.isFinite(allowanceUsd) || allowanceUsd <= 0) throw new Error("task_baseline_invalid: bad inputs");
  const b: TaskBaseline = { baselineUsd: currentTotalUsd, ceilingUsd: currentTotalUsd + allowanceUsd, createdAtIst: istTimestamp(now) };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(b, null, 2), { flag: "wx" }); // never overwrites an existing baseline
  return b;
}
