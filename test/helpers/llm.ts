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
