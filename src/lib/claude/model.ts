// The one production model configuration (owner decision 2026-12-10): OpenAI GPT-6.2 Sol through the Responses API with
// medium reasoning, standard processing. No fallback model and no per-call effort. Historical records keep the model
// they stored. Imported by the research limits, the evidence ledger and the Responses port; no dependencies here.
export const MODEL = "gpt-6.2-sol";
export const REASONING = { effort: "medium" } as const;
