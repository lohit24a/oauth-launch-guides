import { after } from "next/server";

// Synthetic streaming/concurrency experiment: no AI calls, no secrets, no user text echoed.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 190; // seconds; Hobby maximum is 300 (documented), provisional product cutoff is ~180

type Ev = { type: string; task?: string; n?: number; tMs: number; wallMs: number; detail?: string };

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
  });

export async function GET(req: Request) {
  const url = new URL(req.url);
  const long = url.searchParams.get("mode") === "long";
  const holdRaw = Number.parseInt(url.searchParams.get("hold") ?? "0", 10);
  const holdSec = Number.isFinite(holdRaw) ? Math.min(Math.max(holdRaw, 0), 200) : 0; // hard cap 200 s

  const enc = new TextEncoder();
  const t0 = performance.now();
  const ctl = new AbortController();
  req.signal.addEventListener("abort", () => ctl.abort(), { once: true });
  const log: Ev[] = [];

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (e: Omit<Ev, "tMs" | "wallMs">) => {
        const ev: Ev = { ...e, tMs: Math.round(performance.now() - t0), wallMs: Date.now() };
        log.push(ev);
        try { controller.enqueue(enc.encode(JSON.stringify(ev) + "\n")); } catch { /* client went away */ }
      };
      emit({ type: "start", detail: long ? `long hold=${holdSec}s` : "normal" });

      // start every independent task up front; await late (no waterfall)
      const run = async (task: string, ms: number, after?: Promise<void>) => {
        if (after) await after;
        emit({ type: "task_started", task });
        await sleep(ms, ctl.signal);
        emit({ type: "task_finished", task, n: ms });
      };
      const t2 = run("T2", 6000);
      const tasks = [run("T1", 3000), t2, run("T3", 9000), run("T4", 12000), run("T5-depends-on-T2", 2000, t2)];

      let beat = 0;
      const hb = setInterval(() => emit({ type: "heartbeat", n: ++beat }), long ? 10_000 : 5_000);
      await Promise.all(tasks);
      if (long) {
        const remaining = holdSec * 1000 - (performance.now() - t0);
        if (remaining > 0) await sleep(remaining, ctl.signal);
      }
      clearInterval(hb);
      emit({ type: "complete", detail: `elapsedMs=${Math.round(performance.now() - t0)} taskSumMs=32000` });
      try { controller.close(); } catch { /* already closed */ }
    },
    cancel() { ctl.abort(); },
  });

  after(() => {
    // non-blocking server-side log after the response finishes
    console.log(JSON.stringify({ stream: "done", events: log.length, elapsedMs: Math.round(performance.now() - t0), aborted: ctl.signal.aborted }));
  });

  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
  });
}
