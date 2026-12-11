// Runs in a worker thread (started by pdf.ts, with no environment): reads the text of one PDF from its bytes. The
// parser gets no URL, so it cannot fetch anything; eval is off. Plain JavaScript so it runs in the built app as is.
import { parentPort, workerData } from "node:worker_threads";
import { getDocumentProxy } from "unpdf";

const { bytes, maxPages, maxChars } = workerData;
try {
  const pdf = await getDocumentProxy(bytes, { isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  const out = [];
  let chars = 0;
  let pagesRead = 0;
  for (let n = 1; n <= Math.min(pdf.numPages, maxPages) && chars < maxChars; n++) {
    const page = await pdf.getPage(n);
    const { items } = await page.getTextContent();
    let text = "";
    for (const item of items) text += (item.str ?? "") + (item.hasEOL ? "\n" : "");
    page.cleanup();
    pagesRead = n;
    if (text.trim()) {
      out.push(`## Page ${n}\n${text.trim()}`);
      chars += text.length;
    }
  }
  parentPort.postMessage({ ok: true, text: out.join("\n\n").slice(0, maxChars), pagesRead, totalPages: pdf.numPages });
} catch {
  parentPort.postMessage({ ok: false, reason: "unreadable" });
}
