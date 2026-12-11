// Text of an official PDF. The file is untrusted, and a crafted one can inflate to gigabytes outside the JavaScript
// heap, so it is parsed in a worker that is terminated when it is too slow or the process grows too much. One at a time.
import path from "node:path";
import { Worker } from "node:worker_threads";

/** PDFs run larger than web pages; a file cut off at this size cannot be read and is rejected. */
export const PDF_MAX_BYTES = 5 * 1024 * 1024;
const MAX_PAGES = 40;
const MAX_CHARS = 150_000;
const TIME_MS = 8_000;
const MEMORY_GROWTH_BYTES = 256 * 1024 * 1024;
/** Resolved from the application root, where both the tests and the built server run (next.config.ts ships the file). */
const WORKER = () => path.join(process.cwd(), "src", "lib", "sources", "pdf-worker.mjs");

export type PdfText = { ok: true; text: string; pagesRead: number; totalPages: number } | { ok: false; reason: string };

export const looksLikePdf = (contentType: string, body: Buffer): boolean => /application\/pdf/i.test(contentType) || body.subarray(0, 5).toString("latin1") === "%PDF-";

export interface PdfOptions { timeoutMs?: number; /** The run's cancellation. */ signal?: AbortSignal; /** Time the run can still spend on this file. */ timeLeftMs?: () => number }

let queue: Promise<unknown> = Promise.resolve();
export function extractPdfText(bytes: Buffer, o: PdfOptions = {}): Promise<PdfText> {
  const run = queue.then((): PdfText | Promise<PdfText> => {
    // decided when this file's turn comes: a cancelled run, or one out of time, never starts another parse
    if (o.signal?.aborted) return { ok: false, reason: "cancelled" };
    const time = Math.min(o.timeoutMs ?? TIME_MS, TIME_MS, o.timeLeftMs?.() ?? TIME_MS);
    return time > 0 ? parse(bytes, time, o.signal) : { ok: false, reason: "too_slow" };
  });
  queue = run.catch(() => undefined);
  return run;
}

function parse(bytes: Buffer, timeoutMs: number, signal?: AbortSignal): Promise<PdfText> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(WORKER(), { workerData: { bytes: new Uint8Array(bytes), maxPages: MAX_PAGES, maxChars: MAX_CHARS }, resourceLimits: { maxOldGenerationSizeMb: 256 }, env: {}, stdout: true, stderr: true });
    } catch {
      resolve({ ok: false, reason: "parser_unavailable" });
      return;
    }
    const base = process.memoryUsage.rss();
    let done = false;
    const finish = (r: PdfText) => {
      if (done) return;
      done = true;
      clearInterval(watch);
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      void worker.terminate().then(() => resolve(r), () => resolve(r));
    };
    const watch = setInterval(() => { if (process.memoryUsage.rss() - base > MEMORY_GROWTH_BYTES) finish({ ok: false, reason: "too_much_memory" }); }, 20);
    const timer = setTimeout(() => finish({ ok: false, reason: "too_slow" }), timeoutMs);
    const cancel = () => finish({ ok: false, reason: "cancelled" });
    signal?.addEventListener("abort", cancel, { once: true });
    worker.once("message", (m: PdfText) => finish(m));
    worker.once("error", () => finish({ ok: false, reason: "parser_unavailable" }));
    worker.once("exit", () => finish({ ok: false, reason: "parser_exit" }));
  });
}
