// The questions a person came with, answered first, each with its evidence. An open answer is dashed, never a tick.
import { quickAnswers, type Tone } from "../../../src/lib/guide/answers.ts";
import type { GuideCtx } from "./ctx.ts";
import { Evidence } from "./Evidence.tsx";
import { Icon, type IconName } from "./Icon.tsx";

const ICON: Record<Tone, IconName> = { yes: "arrow", conditions: "alert", no: "alert", open: "question" };

export function QuickAnswers({ ctx }: { ctx: GuideCtx }) {
  return (
    <dl className="g-answers">
      {quickAnswers(ctx.guide).map((a) => (
        <div key={a.question} className={`g-answer g-answer--${a.tone}`}>
          <dt><Icon name={ICON[a.tone]} size={15} />{a.question}</dt>
          <dd>{a.answer}<Evidence ids={a.claimIds} ctx={ctx} /></dd>
        </div>
      ))}
    </dl>
  );
}
