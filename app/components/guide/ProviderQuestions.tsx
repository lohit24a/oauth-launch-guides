// One question for each thing the research could not settle, ready to send to the provider.
import { providerQuestions } from "../../../src/lib/guide/answers.ts";
import { CopyButton } from "./CopyButton.tsx";
import type { GuideCtx } from "./ctx.ts";
import { Evidence } from "./Evidence.tsx";

export function ProviderQuestions({ ctx }: { ctx: GuideCtx }) {
  const questions = providerQuestions(ctx.guide);
  if (questions.length === 0) return null;
  return (
    <section id="ask" className="g-ask" aria-labelledby="ask-h">
      <h2 id="ask-h" className="g-section-title">Questions to ask {ctx.guide.identity.provider ?? ctx.guide.identity.canonicalName}</h2>
      <ol>{questions.map((q) => <li key={q.question}>{q.question}<Evidence ids={q.claimIds} ctx={ctx} /></li>)}</ol>
      <CopyButton text={questions.map((q, i) => `${i + 1}. ${q.question}`).join("\n")} label="Copy these questions" done="Questions copied." />
    </section>
  );
}
