# Scaling playbook (one page, roadmap only)

How OAuth Launch Guides could grow without lowering trust. This is a ranking of future investments, not a backlog for the current release. The rule that keeps the product honest at any scale: **a fact that is not established stays Unknown with a next step, and the verdict stays computed by code from labelled evidence.**

## Ranked investments

1. **Reduce avoidable Unknowns first (highest value).** The first live sample left most unfamiliar applications Unknown although official pages usually held the answer, and the same claim can be accepted or rejected by the AI support check on different runs. Invest in evidence the code can check without a model: an established product and version for each source (so another product's page can be excluded for a stated reason), applicability checks that do not rest on one fallible judgement, and retrieval of script-rendered or redirect-only documentation. Success measure: the share of consequential Unknowns that a person can resolve from official pages in five minutes, on a fixed set.
2. **Measure decision accuracy and support-check consistency continuously.** Keep a fixed regression set of applications and claims, re-run it on every change to prompts, models or rules, and report flip rates (the same claim judged differently), confident-verdict errors found by sampling against official setup pages, and cost and latency per stage. A targeted evaluation tool such as Promptfoo fits here once the fixed set exists; it should wrap the existing deterministic tests, not replace them.
3. **Grow the reviewed library with a real review workflow.** Choose applications by demand (what people search that has no guide), not alphabetically. Add reviewer roles and permissions, a second reviewer for high-impact guides and a checklist; require a human setup attempt per guide. Keep the version lifecycle already used: approval hashes, new versions instead of edits, older shares served unchanged, correction notices for known misleading shares, and an explicit deprecation state.
4. **Monitor policy changes and schedule rechecks.** Guides carry a recheck date; automate the trigger: watch the official pages and changelogs a guide cites, compare retained passages, and open a review task when one changes. Show effective dates separately from current rules, as the guides already do for announced changes.
5. **Operate it safely.** Dashboards and alerts over the reservation table (spend, refusals, concurrency), provider-side spend limits, platform firewall and bot protection, per-visitor limits that survive shared addresses, backups and a tested recovery path, and an on-call checklist for turning generation off in one step.
6. **Reduce latency and cost.** Reuse research for the same application within a freshness window, trim prompts, route simple stages to cheaper models, and track the 120-second useful-result target as a percentile rather than an average.
7. **Add managed OAuth platforms only where permitted.** Do it with a platform's written permission or terms that allow the use, keep the three checks and the "not assessed" state, and never infer approval from a successful API response.
8. **Deepen personalization where evidence supports it.** More scenario questions (user counts, regions, data classes) and a route comparison, each tied to claims that actually vary with the answer.

## Not yet

A hundred guides at once, a general chat assistant, registering apps on a developer's behalf, and storing OAuth secrets or tokens. Each would change what has to be trusted, and none is needed to make the current decision-support more reliable.

## What to watch

Avoidable-Unknown rate, confident-verdict error rate in sampled checks, support-check flip rate, median and 90th-percentile generation time, cost per completed guide, share of reviewed guides past their recheck date, and refusals by reason.
