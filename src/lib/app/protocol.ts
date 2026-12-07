// The NDJSON stream contract shared by the server and the browser (no server-only imports here).
// Exactly one terminal event ends a run. A stream that closes without one was INTERRUPTED, whatever the HTTP status.
export type Stage = "search" | "research" | "evidence" | "persist";
export interface ActivityLine { type: "activity"; seq: number; atMs: number; stage: Stage; kind: string; message: string }
export interface HeartbeatLine { type: "heartbeat"; atMs: number }
export type NoGuideCategory = "rejected_input" | "lookup_failed" | "site_unreachable" | "not_verified";

export type TerminalLine =
  | { type: "complete"; shareId: string; path: string; metrics: Record<string, number | string> }
  | { type: "curated"; path: string; name: string }
  | { type: "disambiguation"; message: string; choices: Array<{ label: string; query: string }> }
  | { type: "no_guide"; category: NoGuideCategory; message: string }
  | { type: "refused"; reason: string; message: string }
  | { type: "cancelled"; message: string }
  | { type: "error"; code: string; message: string; summary?: { sentence: string; blocker: string; nextAction: string } };

export type StreamLine = ActivityLine | HeartbeatLine | TerminalLine;
export const TERMINAL_TYPES = ["complete", "curated", "disambiguation", "no_guide", "refused", "cancelled", "error"] as const;
export const isTerminal = (l: StreamLine): l is TerminalLine => (TERMINAL_TYPES as readonly string[]).includes(l.type);

export type StreamOutcome = { kind: "terminal"; event: TerminalLine } | { kind: "interrupted" };

/** Read the stream, reporting each line; resolves with the terminal event, or "interrupted" if none arrived. */
export async function readEventStream(body: ReadableStream<Uint8Array>, onLine: (l: StreamLine) => void): Promise<StreamOutcome> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let terminal: TerminalLine | null = null;
  const take = (line: string) => {
    if (!line.trim() || terminal) return;
    let l: StreamLine;
    try { l = JSON.parse(line) as StreamLine; } catch { return; } // a cut-off line is not an event
    if (!l || typeof l.type !== "string") return;
    onLine(l);
    if (isTerminal(l)) terminal = l;
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(take);
    }
    // a final line without a newline is only accepted if it is complete JSON
    take(buffer);
  } catch { /* network error: fall through to whatever arrived */ }
  return terminal ? { kind: "terminal", event: terminal } : { kind: "interrupted" };
}
