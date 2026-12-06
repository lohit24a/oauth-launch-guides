// Simple local write-ahead cost ledger (append-only JSONL, fsync per line). Single-process by design:
// no locking, no database. A reservation is written BEFORE a paid request is dispatched; a reservation that
// never gets a terminal line (crash, abort, timeout) becomes "unknown billing" and stays charged.
import fs from "node:fs";
import path from "node:path";

export type LedgerLine =
  | { t: "reserve"; id: string; runId: string; model: string; reservationUsd: number; plan: { searchUses: number; fetchUses: number }; at: string }
  | { t: "reconcile"; id: string; actualUsd: number; usage: Record<string, number>; at: string }
  | { t: "unknown"; id: string; reason: string; at: string };

interface State { runId: string; reservationUsd: number; state: "outstanding" | "unknown" | "reconciled"; actualUsd: number }

export class CostLedger {
  private readonly file: string;
  private readonly states = new Map<string, State>();

  constructor(file: string) {
    this.file = file;
    this.replay();
  }

  private replay() {
    let text = "";
    try { text = fs.readFileSync(this.file, "utf8"); } catch { return; }
    for (const raw of text.split("\n")) {
      if (!raw.trim()) continue;
      let l: LedgerLine;
      try { l = JSON.parse(raw) as LedgerLine; } catch { continue; }
      this.apply(l);
    }
    // anything still outstanding was never reconciled: record it as unknown billing (permanently)
    for (const [id, s] of this.states) {
      if (s.state !== "outstanding") continue;
      const line: LedgerLine = { t: "unknown", id, reason: "recovered_after_restart", at: new Date().toISOString() };
      try { this.write(line); } catch { /* keep in-memory state even if the file cannot be written */ }
      this.apply(line);
    }
  }

  private apply(l: LedgerLine) {
    if (l.t === "reserve") this.states.set(l.id, { runId: l.runId, reservationUsd: l.reservationUsd, state: "outstanding", actualUsd: 0 });
    else if (l.t === "reconcile") { const s = this.states.get(l.id); if (s) { s.state = "reconciled"; s.actualUsd = l.actualUsd; } }
    else { const s = this.states.get(l.id); if (s && s.state === "outstanding") s.state = "unknown"; }
  }

  private write(l: LedgerLine) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const fd = fs.openSync(this.file, "a");
    try {
      fs.writeSync(fd, JSON.stringify(l) + "\n");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  /** Durable append; throws if the line could not be written (callers must fail closed). */
  append(l: LedgerLine): void {
    this.write(l);
    this.apply(l);
  }

  totals() {
    let spentUsd = 0, unknownUsd = 0, outstandingUsd = 0;
    for (const s of this.states.values()) {
      if (s.state === "reconciled") spentUsd += s.actualUsd;
      else if (s.state === "unknown") unknownUsd += s.reservationUsd;
      else outstandingUsd += s.reservationUsd;
    }
    return { spentUsd, unknownUsd, outstandingUsd, totalUsd: spentUsd + unknownUsd + outstandingUsd };
  }

  runTotals(runId: string) {
    let totalUsd = 0;
    for (const s of this.states.values()) if (s.runId === runId) totalUsd += s.state === "reconciled" ? s.actualUsd : s.reservationUsd;
    return { totalUsd };
  }
}
