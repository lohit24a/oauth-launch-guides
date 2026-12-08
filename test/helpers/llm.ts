// Deterministic stand-in for the paid model port. Every call is recorded; replies come from a handler.
import type { LlmCall, LlmPort, LlmReply } from "../../src/lib/claude/port.ts";

export const emptyUsage = { inputTokens: 0, outputTokens: 0, searches: 0, fetches: 0 };
export function reply(over: Partial<LlmReply> = {}): LlmReply {
  return { ok: true, text: "", searchResultUrls: [], citedUrls: [], usage: { ...emptyUsage }, usd: 0.001, elapsedMs: 5, ...over };
}

export class FakeLlm implements LlmPort {
  readonly calls: LlmCall[] = [];
  private readonly handler: (c: LlmCall, n: number) => Promise<LlmReply> | LlmReply;
  constructor(handler: (c: LlmCall, n: number) => Promise<LlmReply> | LlmReply) { this.handler = handler; }
  async call(c: LlmCall): Promise<LlmReply> {
    this.calls.push(c);
    return this.handler(c, this.calls.length);
  }
}
export const fence = (obj: unknown) => "Result:\n```json\n" + JSON.stringify(obj) + "\n```\n";

/**
 * The passage ids a careful model would cite for `needle` from one SOURCE block of the prompt: the single passage that
 * contains it, else the shortest run of consecutive passages whose text contains it. Empty if the prompt never showed it.
 */
export function cite(user: string, sourceId: string, needle: string): string[] {
  const block = user.split(/^### SOURCE /m).find((b) => b.startsWith(`${sourceId} `)) ?? "";
  const lines = [...block.matchAll(/^\[(P\d+\.\d+)\] (.*)$/gm)].map((m) => ({ id: m[1]!, text: m[2]!.replace(/^## /, "") }));
  const n = (s: string) => s.replace(/\s+/g, " ").trim();
  for (let len = 1; len <= 6; len++) for (let i = 0; i + len <= lines.length; i++) {
    const run = lines.slice(i, i + len);
    if (n(run.map((l) => l.text).join(" ")).includes(n(needle))) return run.map((l) => l.id);
  }
  return [];
}
