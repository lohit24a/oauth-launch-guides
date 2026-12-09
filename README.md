# OAuth Launch Guides

**Know what it takes to launch.** For a given application, OAuth Launch Guides shows what you can test today, what needs approval and from whom, and what stands between your OAuth integration and production, with the evidence behind every line.

Live application: **https://oauth-launch-guides.vercel.app/**

This is a **decision-support product**. It is not an OAuth tutorial, and it does not register apps or implement OAuth for you. Its question is the one that surprises teams late: *given my scenario, can I ship this integration, who has to say yes, and what is still unknown?*

## What you get

- **Three human-reviewed guides** with personalization: [Gmail](https://oauth-launch-guides.vercel.app/guides/gmail), [GitHub OAuth Apps](https://oauth-launch-guides.vercel.app/guides/github-oauth-apps) and [Slack](https://oauth-launch-guides.vercel.app/guides/slack). Choose what the integration must do, who will connect and (for Gmail) how data is handled; the verdict, approvals and launch path change with the answers.
- **A verdict first, evidence on demand.** One of six categories per stage (Self-service, Conditional, Approval required, Restricted access, Not supported, Unknown), the biggest blocker, who approves, the condition that triggers it and a next action. Every claim carries a label: **Tested** (a logged observation), **Sourced** (a retrieved official page, with the quotation), **Reported** or **Unknown**.
- **Actual setup observations.** Each reviewed guide shows what a person really did in a test account ("We tried it"), kept apart from what a provider's documents say.
- **Live research for any other application.** Type an application name or its public website: the same pipeline researches it from its public documentation, streams factual progress, opens the finished guide automatically, and lets you personalize and share it. Generated guides are labelled **AI-generated**, are not reviewed by a person and are never indexed; what could not be established is shown as Unknown. See [Known limitations](#known-limitations).
- **Frozen share links** that keep the guide version and the chosen scenario.

## Why it is different

Most OAuth material explains the handshake. The expensive surprises are provider-controlled: registration, verification, app review, administrator approval, marketplace rules and quotas, which differ for testing and for public launch and change over time. Guides here are built so that a missing fact stays **Unknown** with a practical next step, never a guess, and so that the verdict is **computed by code from labelled evidence**, not written by a model.

## How it works

```mermaid
flowchart LR
  Q[Search: name or URL] --> M{Reviewed guide?}
  M -- yes --> C[Reviewed guide from the repository]
  M -- no --> ID[Identity resolution]
  ID --> RES[Reservation: rate and spend limits]
  RES --> R[Research: safe probes, official sources, model assessment]
  R --> L[Evidence ledger: labels and five validation layers]
  L --> V[Deterministic verdict in code]
  C --> V
  V --> P[Guide page and scenario questions]
  P --> S[Frozen share snapshot]
```

1. **Identity.** A name or address is matched to a canonical product. Only aliases of one product merge; an ambiguous name asks the person to choose. Reviewed guides are matched first and need no research.
2. **Research.** Application-controlled requests go through one validated network wrapper (public destinations only, redirect and size bounds, per-host limits, deadlines). Safe, credential-free probes record what an endpoint actually answered; a probe proves only that response. A model reads official pages and proposes findings; fetched text is data and never instructs a tool.
3. **Evidence ledger.** Each claim passes five layers: (1) typed schema; (2) the source was actually fetched; (3) the quotation is found in the retained text; (4) a referenced observation exists and supports the event; (5) one batched, fallible AI support check of entailment, applicability and policy dates. A critical claim that does not pass cannot support a confident verdict. This is structural linkage plus one fallible check, **not** proof of truth.
4. **Verdict.** Plain TypeScript computes the six-category verdict per stage from validated claims (no model call). An unresolved condition blocks a positive verdict; an upcoming policy change is shown apart from current rules; a duration appears only from a validated range, and effort and external waiting are never merged or zeroed.
5. **Human review.** A reviewed guide is a repository file (`content/curated/<slug>/v<N>.json`) approved by a person against an approval hash; a change is a new version, never an edit. Human setup observations (`experiments/phase1/human-observations/`) enter as Tested rows only and never change a verdict.
6. **Sharing.** A share stores an immutable snapshot (every scenario precomputed) in Supabase; opening a link makes no model call and recomputes nothing. Known misleading historical shares carry a correction notice above the unchanged snapshot.

### Safeguards for live generation

Open to the public on the production site, and enabled only when **both** an environment flag and a database flag are on (either one off, or a missing key, refuses every request; a new environment starts off). Each request is reserved first in the database (per-visitor hourly and daily limits, concurrency, a per-run reservation, daily and cumulative budgets; as configured on 2026-12-09: 6 per visitor per hour and 24 per day, 3 concurrent, $0.50 per run, $5.00 per rolling day, $16.97 cumulative, with $1.97 already recorded); each run has a call, search and spend guard, held-back validation capacity, and a 175-second cutoff. A stream that ends without a terminal event is treated as interrupted, never as success. Amounts are estimates, not a billing cap. Model keys and database secrets are server-side only. Composio-managed OAuth assessment is not enabled in the current release.

## Run it locally

Requirements: Node 24 and npm.

```powershell
npm ci
Copy-Item .env.example .env.local   # then fill in the values you have; never commit .env.local
npm run build
npx next start -H 127.0.0.1
```

Reviewed guides work with no credentials. Environment variables (`.env.example`):

| Variable | Needed for |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | share links and the reviewed-guide share endpoint (server-side only) |
| `ANTHROPIC_API_KEY`, `VISITOR_HASH_SECRET`, `GENERATION_ENABLED=true` | live generation (also needs the database flag in `generation_limits`) |

The database objects (snapshot table, immutability triggers, reservation functions) are in `supabase/migrations/` and are applied by hand in the Supabase SQL editor. `npm run research -- "<name or URL>"` runs the research pipeline from the command line (paid; writes to git-ignored folders) and `npm run guide -- --ledger <file>` rebuilds a guide offline.

## Test and verify

```powershell
npm test                                          # root suite (plain node:test, loopback fixtures, scripted model)
npm run typecheck
npm run build
npm --prefix experiments/phase1 test              # Phase 1 regression suite
npm --prefix experiments/phase1 run typecheck
npm --prefix experiments/phase1/vercel-stream run typecheck
```

Reviewed guides are also checked by approval hash (`approvalHash()` against the stored `approval.contentSha`). Manual accuracy checks are in [`sample-checks/`](sample-checks/); every working session, measurement and correction is in [`BUILD_LOG.md`](BUILD_LOG.md).

## Findings

Each finding names its evidence and its kind: **reviewed** (content a person approved), **human** (a person's setup observation, one configuration), **live** (an actual generation run), **replay** (saved research re-run), **fixture** (automated test). They are observations from three reviewed guides and a small live sample, not universal provider behaviour.

1. **Testing and public launch are different questions.** Across Gmail's 48 scenario variants (reviewed): 12 are Unknown for both stages (no audience chosen), 24 are Conditional for both, and 9 are *Conditional to test, Approval required to launch publicly* (a public audience with a named capability); GitHub OAuth Apps is Self-service for both stages in the four developer variants. Evidence: `content/curated/gmail/v1.json`, `content/curated/github-oauth-apps/v2.json`.
2. **Audience and capability move the verdict; data handling did not.** In Gmail, 0 of 48 variants change category only because of the data-handling answer (reviewed). The three answers still describe the scenario that the person confirms.
3. **Conditional approvals depend on who is involved.** A GitHub organization owner must approve an OAuth app only where the organization has enabled access restrictions (reviewed). Slack administrators approve installs only where approval is enabled; by default members can install (reviewed), and a person's test installation needed none (human, one workspace, not generalised). Mercury's API states that OAuth access requires prior approval (live, checked against the page).
4. **Marketplace processes are often optional, and sometimes not.** GitHub's paid-plan listing requires an organization that is a verified publisher; Slack describes Marketplace submission as a further, separate step, while commercial distribution needs Slack's authorization, which for most apps means the Marketplace (reviewed, quotations in the guides).
5. **Internal installation is not distribution.** In a dedicated Slack test workspace a person created and installed an app with one bot scope without any redirect URL, admin approval or code; Manage Distribution still listed "Add OAuth Redirect URLs" as pending and left public distribution disabled (human, `H-slack-001`). A GitHub OAuth App registered with no approval or payment; client secret, authorization, token exchange, Marketplace and production eligibility were not tested (human, `H-github-001`).
6. **What an agent can and cannot do.** Credential-free probes reach registration pages and see a sign-in page; everything after that is a human step (reviewed guides' "We tried it": two or three agent probes, one human attempt each). Setup times were not measured and stay Unknown.
7. **Dates and effective dates matter.** GitHub announced that from 2027-01-05 newly registered apps support only expiring user tokens and from 2027-02-01 redirect URIs with fragments are rejected (reviewed, shown as upcoming, separate from current rules); a person observed expiring tokens already on by default (human). Slack's Marketplace installation threshold was lowered from 10 to 5 (announced 2025-07-08) and is 10 again as of July 2026 (changelog of 2026-09-01); separately, since 2026-11-02 submissions with fewer than 10 active workspaces *and* fewer than 20 monthly active users are not reviewed. These are different rules and are not merged; the effective date of the 2025 reduction is not retained in the guide, so only the announcement date is stated.
8. **Documentation quality limits retrieval.** A script-rendered partner portal (ADP) yielded no usable guide; Dropbox's current documentation host was reached only by redirect and had to be designated by a rule; Markdown index pages sometimes hold detail that HTML pages lack (live and replay, `sample-checks/stress-3c-2026-12-08.md`).
9. **Evidence support varies, and many Unknowns were avoidable.** In the first live sample (10 applications, 11 stored guides), 10 guides were Unknown for both stages, and of 9 consequential Unknowns checked against official pages 7 were avoidable, 1 partly and 1 genuine (live). After fixes, replays of Lichess (Conditional) and Mercury (Approval required) were correct, while Spotify and the integrated Dropbox run stayed Unknown with correct facts (replay and live). The same claim was rejected by the AI support check twice with different reasons (reviewed workflow): the check is a fallible signal, not a verdict. The final deployed experiment repeated the pattern: for Strava the pipeline retrieved 19 official pages and extracted correct statements (single-player test mode; review beyond 10 athletes), the support check rejected five critical claims, and both consequential verdicts stayed Unknown although a person finds them in under a minute (live, `sample-checks/strava-2026-12-09.md`; every quotation was re-checked verbatim against the live pages).
10. **Latency and cost (estimates).** First live sample: 67 to 130 seconds per guide, 10 of 11 within 100 seconds, about $0.08 to $0.11 per run; integrated Dropbox run: 103 seconds, about $0.09 (live, local). The final deployed experiment (Strava, run once on a protected preview deployment of the production code): first visible progress at 2.4 s, guide saved at 96 s (recorded) to 98 s (on screen), 8 model calls, 203,886 input and 20,500 output tokens, about $0.11 estimated (live, deployed; `sample-checks/strava-2026-12-09.md`).
11. **Managed OAuth assessment is not enabled.** Composio's terms restrict derivative use of its platform data and no permission has been obtained, so guides show managed OAuth as not assessed; a missing assessment says nothing about whether it would work.

### Incorrect results kept on the record

Historical wrong or misleading guides stay visible with their correction rather than being deleted: a Todoist guide that said Self-service for both stages and omitted the required redirect URL and a token limit (live, correction notice, `sample-checks/todoist-2026-12-08.md`); a Spotify guide about a different product; a Healthchecks next step that was a pricing line; a Dropbox requirement taken from a legacy page; two intermediate-code Lichess verdicts that were fixed before storage; and two open mapping weaknesses (Mercury, ADP) where the support check credited a wrong statement and which could loosen a verdict. Structural counts (every claim labelled, every Tested claim linked to a logged observation, every Sourced claim to a retrieved passage) are checked by code and say nothing about factual correctness; correctness is what a person checked against the official page.

## Release status

On 2026-12-09 the owner approved a reviewed-library release with generation off, then reversed that decision the same day: **public live generation is open on the production site**. It was exercised once end to end on a protected deployment before opening (Strava) and once through the public site afterwards (see the build log). The cumulative spending limit was raised from $1.00 to $16.97 because historical use ($1.97 recorded) already exceeded the old limit; history was kept. The nine-criterion assessment with its evidence is in [`sample-checks/release-assessment-2026-12-09.md`](sample-checks/release-assessment-2026-12-09.md).

## Known limitations

- **Live research is open, and its results are only partly reliable.** It works end to end, but live usefulness is only partly demonstrated: many guides for unfamiliar applications are still Unknown where official evidence exists, the AI support check and the normalizer vary on identical material, and live generalization has been shown on a small set of applications.
- Managed OAuth assessment is not enabled (see finding 11).
- Setup observations describe one configuration on one date, not universal provider behaviour.
- Reviewed guides carry a recheck date (2027-01-04); provider policies change in between.
- Frozen snapshot data never changes, but some presentation wording (for example the managed OAuth panel) is computed when a page is shown.
- The 120-second useful-result target is provisional; deployed latency and the 15-second comprehension target were checked by a manual walkthrough only, not by independent user testing.

## Repository map

`app/` Next.js routes and components · `src/lib/` engine (`net`, `claude`, `sources`, `probes`, `evidence`, `research`, `guide`, `persist`, `curated`, `app`) · `content/curated/` reviewed guides and `content/corrections/` share notices · `experiments/phase1/` the capability spike, kept as regression tests, and human setup observations · `sample-checks/` manual accuracy checks · `scripts/curate.ts` the reviewed-guide workflow · `supabase/migrations/` database objects · `SCALING_PLAYBOOK.md` how this could grow · `WALKTHROUGH.md` a 4 to 5 minute demonstration script.

Fonts (Space Grotesk and Inter) are vendored under the SIL Open Font License; licences sit next to the files.
