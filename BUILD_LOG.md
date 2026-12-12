# BUILD_LOG

Chronological log of actual work, experiments, decisions, findings, corrections, verification and blockers for OAuth Launch Guides. This is the project's sole activity log. Times are IST. Record only what actually happened.

---

## 2026-12-06 — Phase 0: project initialization and readiness

### Decisions
- Fast-forwarded local `main` (34c6693) to the already-present local `origin/main` ref (017e254, "Add files via upload") to bring the master document into the repository root. No fetch, push or history rewrite.
- Prepared the master document as "Repository Edition v1.3" in place; product requirements, technical decisions, phases, acceptance criteria and scope boundaries are unchanged.
- Created root `CLAUDE.md` (project rules, under 200 lines), `.env.example` (empty variables) and a local git-ignored `.env.local` copied from the template.
- No application scaffold, dependency installation, `package.json`, TypeScript config, Supabase CLI setup or Vercel linking: none is required before Phase 1.

### Verified findings
- Repository: root `C:/Users/lohit/oauth-launch-guides`, branch `main`, remote `origin` = github.com/lohit24a/oauth-launch-guides. Working tree was clean before changes; tracked files were `.gitignore` and `README.md` only.
- Fast-forward gates passed: clean tree; exactly one incoming commit; it added only the master document; blob matched the other local copy; after merge HEAD = 017e254, filename and version line correct, content equal to the Desktop copy after line-ending normalisation.
- Toolchain: Node v24.14.0, npm 11.9.0, Git 2.53.0. No `package.json`, so no npm checks exist; typecheck not applicable (no TypeScript application yet).
- One additional worktree exists at `.claude/worktrees/pull-github-main-035510` (branch `claude/pull-github-main-035510`); excluded via `.git/info/exclude`; left untouched.
- No competing log (`log.md`) exists.
- Git exclusion: `.env` and `.env.local` are ignored (`.gitignore` lines 69–70); `.env.example` is not ignored (negation, line 71); no env-like file is tracked.
- Vercel MCP (read-only): team `oauth-launch-guides` (`team_LYjOsxUKv0Yjfssg2mZ3U6b0`) accessible; 0 projects.
- Supabase MCP (read-only): organization `oauth-launch-guides`; project `oauth-launch-guides` (ref `qzgjtdlimzhsehnocvde`, ap-northeast-1, ACTIVE_HEALTHY, Postgres 17).

### Files
- Created: `CLAUDE.md`, `.env.example`, `BUILD_LOG.md`, `.env.local` (ignored, untracked, not read).
- Modified: `OAuth Launch Guides Master Project Document.md` (Repository Edition v1.3).
- Unchanged: `.gitignore`, `README.md`.

### Blockers and pending items
- Local credential values not confirmed. `ANTHROPIC_API_KEY` and `COMPOSIO_API_KEY` are required before Phase 1; Supabase runtime credentials can stay pending until Phase 2.
- Google (Gmail), Slack and GitHub test-account access not confirmed.
- Vercel plan eligibility, streaming behaviour, Composio account access, model IDs and pricing are untested; they belong to Phase 1.
- Nothing committed or pushed.

---

## 2026-12-06 — Phase 1: executable technical capability spike

Experimental code, tests and sanitized evidence live under `experiments/phase1/` (evidence ids `E-<part>-<n>` refer to files in `experiments/phase1/evidence/`). Nothing was committed or pushed. Master document unchanged.

### Decisions and setup
- Isolated package `experiments/phase1` (Node 24 native TypeScript execution, built-in `node:test`); dependencies pinned exactly and installed with scripts disabled: `typescript` 7.0.2, `@types/node` 24.19.4, `zod` 4.6.7, `@anthropic-ai/sdk` 1.17.0 (`npm audit`: 0 vulnerabilities). Isolated Next.js package `experiments/phase1/vercel-stream`: `next` 16.5.0, `react`/`react-dom` 19.3.1 and their types (0 vulnerabilities). Rejected for now: browsers, Promptfoo, extra retrieval providers, Composio SDK, dotenv, tsx, undici.
- One shared network policy (`src/net/policy.ts`, `transport.ts`) for both lanes: a credentialed service lane (HTTPS, host+path+method allowlist, no redirects) and an uncredentialed discovery lane (GET/HEAD, public addresses only, connect-time IP pinning, bounded redirects/size/time). The Anthropic SDK is constructed with a custom `fetch` routed through the service lane, `maxRetries: 0`.
- Estimated spend guard (`BudgetGuard`): reservation per request, reconciliation against actual usage, unknown-billing stays reserved, tightening at 50%/75%. It is an estimate, not a billing cap.
- Unfamiliar sample app selected by experiment: Mastodon (`GET /toolkits/mastodon` returned 404 "not found"; fuzzy catalog search returned one unrelated toolkit). Bluesky, Lichess and Withings also returned 404 on slug probes. Recorded as "not in the Composio catalog on 2026-12-06", not as "no OAuth".
- Vercel: with the user's approval (Hobby, personal use) one project `oauth-launch-guides-stream-spike` was created in team `oauth-launch-guides` via the Vercel MCP and deployed from inlined source files with Deployment Protection set to all deployments. The API reported the first deployment's target as `production` (not preview). No environment variables, no secrets.

### Tests and verification (local, deterministic)
- 125 unit tests pass (`npm --prefix experiments/phase1 test`): public-address classifier, URL/service-route policy, redirect/DNS-pinning/size/timeout fixtures against loopback servers (blocked targets were never contacted), sanitizer, spend guard, source store dedup, claim validators (positive and negative fixtures), probe registry.
- `npm --prefix experiments/phase1 run typecheck` and `npm --prefix experiments/phase1/vercel-stream run typecheck`: zero diagnostics, exit 0. Next.js production build succeeded.

### Composio findings (service lane, 42 of 120 allowed requests, $0)
- Key accepted; API v3.1; response headers expose `x-ratelimit` (2000 per 60 s window, scope org). E-1-1.
- Catalog identity (E-1-2): gmail 61 tools / 2 triggers; slack 165 / 9; github 1310 / 46; all `OAUTH2`. Managed metadata `composio_managed_auth[]`: Gmail 1 managed app (11 available scopes, includes `https://mail.google.com/`; no `gmail.send`/`gmail.readonly` listed individually), Slack 2 managed apps (47 vs 46 scopes; the non-default lacks `search:read`), GitHub 1 managed app (7 scopes: repo user gist notifications project workflow codespace). "Available" means requestable by the managed app; no endpoint exposed provider approval status.
- Per-tool `scopes` and `scope_requirements` are returned by `GET /tools` (E-1-3). Trigger types listed for all three.
- Scope APIs (E-1-4): `GET .../scopes` and `.../scopes/grant_context` OK for gmail and slack (23 and 72 scopes; grant dimensions: Gmail `account_type`; Slack `installation_type`, `installer_role`, `scope_family`, `token_type`; GitHub none); `POST .../scopes/recommended` and `/coverage` OK for gmail and slack; for GitHub `scopes`, `recommended` and `coverage` returned HTTP 501 `not_supported` ("Scope resolution does not support action(s) ... yet"). One repeated Gmail `recommended` request returned identical output. The docs label these endpoints experimental/beta.
- Mapping quality (E-1-5, deterministic): Composio tool-level Gmail scopes for 5 sampled tools are subsets of the Google Discovery JSON accepted scopes (agree). The `recommended` endpoint for `GMAIL_SEND_EMAIL` returned least-privilege `gmail.readonly`, `gmail.send`, `profile.agerange.read` with 3 conditional entries (driven by `from_email`), broader than the tool's own `any_of` requirement (`mail.google.com`, `gmail.modify`, `gmail.compose`, `gmail.send`). Observed difference, cause unverified.
- Composio docs pages retrieved into the source packet; ToS licence text excludes "derivative use of the platform or its contents" and data mining/extraction tools (E-1-8). Metadata reuse permission: Unknown.

### Claude retrieval and normalization
- Models API (E-2-1): `claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5`, `claude-fable-5-2` listed; Haiku/Sonnet report web search and structured outputs support.
- Gmail Discovery JSON retrieved (E-2-5): 79 methods, 26 scopes.
- Direct retrieval into the packet (26 official pages, stable ids): 19 returned Markdown via content negotiation, 6 HTML, 1 text. Parallel retrieval of 4 sources 901 ms vs 1697 ms sequential; 4 requests for one URL produced 1 network call (E-2-2).
- `llms.txt`: 4 of 8 provider hosts (slack.com, docs.slack.dev, github.com, docs.github.com); Google and Mastodon hosts none. `auth.md`: 0 of 8 hosts (E-2-3-4-6).
- JavaScript-rendered page: a Salesforce Help article returned a 63-character shell to direct fetch, while Anthropic native `web_fetch` returned readable article text (E-2-6).
- Native search runs (E-2-7): Haiku Gmail question 3 searches, 0 fetches, 54,878 input tokens, $0.0371, 17.3 s, no structured citations; Haiku Slack question 2 searches, 1 fetch, $0.0303, 18.3 s; Sonnet Slack question 2 searches, $0.1068, 13.5 s, 9 citations. URLs named in the answers were retrieved through our transport: 8/8 and 7/7 retrievable; Sonnet's 9 `cited_text` snippets (150-character limit, ellipsis) matched retained text exactly for 4, markup-insensitively for 5, by 40-character prefix for 6; 1 URL redirect-looped.
- Strict JSON normalization (E-2-8), no tools, enums over existing ids: Haiku 9 claims, 6 accepted after validator fixes, 3 rejected by the numeric layer (a year and a number not in the quote, `401` not in any quote); Sonnet 9 claims, 7 accepted, 2 rejected (30 days and a year not in the quote). No schema, source-id, label or quote-location failures. First Haiku run hit `max_tokens`; fixed with a conciseness instruction. Policy status check against hand-written expectations (E-2-10, current validators): GitHub expiring-token and redirect-fragment items were labelled `upcoming` and accepted in both runs; Slack low-usage criteria `current` accepted for Haiku, rejected for Sonnet (30 days not in its quote); the 2025 five-workspace threshold was labelled `superseded` by Haiku but rejected (year not in the quote) and labelled `current` by Sonnet (rejected), so no accepted superseded claim in either run.
- Citations plus structured output rejected (E-2-9): HTTP 400 "Citations cannot be enabled when output format is set".
- A retrieved Slack documentation page contained a "Coding agents:" instruction aimed at AI agents; it was treated as data and not followed.

### OAuth probes (discovery lane, 15 registry targets: 10 probed, 5 skipped with reasons; E-3-*)
- Google: OIDC discovery and RFC 8414 URL both returned metadata (issuer `https://accounts.google.com`); dummy authorize request ended at an error page ("Error 400 (Bad Request)"); console redirects to sign-in.
- Slack: OIDC discovery returned metadata; dummy authorize returned HTTP 200 with empty visible text (JavaScript-rendered, rejection message not retrievable); app console stops at sign-in text.
- GitHub: dummy authorize redirected to the GitHub sign-in page; no documented issuer/metadata URL, so metadata probes skipped; console redirects to sign-in (E-2-3-4-6).
- Mastodon (mastodon.social): RFC 8414 metadata returned, no `registration_endpoint` advertised (docs state RFC 7591 registration is not supported); dummy authorize routed to the sign-in page.
- Skipped: Slack `apps.manifest.validate` (needs a configuration token), Mastodon `POST /api/v1/apps` (resource-creating), GitHub metadata, GitHub and Mastodon console targets not verified in retained docs.

### Vercel streaming (synthetic events, 5 tasks, 3-12 s)
- Local production server (E-4-local-*): TTFB 49 ms; 14 events in 8 chunks; last task finished at 12.0 s versus 32 s summed task time (ratio 2.67); max arrival lag 0 ms; 25-second long mode completed with heartbeats.
- Deployed (Hobby, region iad1, protected deployment reached through an access link): normal run status 200, TTFB 913 ms (includes one share-link redirect), 14 events in 8 chunks, max lag 0 ms, total 12.9 s; long run (hold 170 s) completed with 16 heartbeats, 28 events in 23 chunks, max lag 254 ms, total 171.5 s, `maxDuration` 190 s. Over-limit run (hold 200 s, E-4-deployed-overlimit200): the platform ended the response at about 191 s with HTTP 200 already sent, 29 events, last event at server time 180.0 s, no error surfaced to the client and **no `complete` event**, so a missing completion event must be treated as truncation. Function runtime logs (Vercel MCP) show region bom1, Node 26.x, and the after() log lines for the completed runs (events 14 and 28, aborted false).

### Corrections made during the spike
- Spend ledger counted reserved search/fetch allowances instead of actual use; reconcile now releases unused allowance (tests added) and the first ledger snapshot was corrected by hand.
- Number extraction treated a bare year and a month-year as unsupported against full dates; fixed with tests. Remaining numeric rejections were true positives (number or year absent from the cited quote).
- `cited_text` comparison originally ignored the API's trailing ellipsis; trimmed for fidelity checks.
- Discovery-lane request totals were not mechanically capped (only Composio and Anthropic had counters); estimated total about 160 against a planned 150.

### Blockers and open items
- Vercel CLI authentication is invalid in this environment (deployment used the MCP).
- Raw Composio responses under `experiments/phase1/evidence/composio/` are third-party metadata whose reuse is Unknown; do not commit them without a decision.
- Human Gmail, Slack and GitHub setup observations not yet supplied (template provided).
- Not tested: hnd1 function region against the Supabase region, Composio-managed approval status, GitHub Composio scope mapping, Vercel production behavior beyond the synthetic route.

---

## 2026-12-06 — Phase 2A: application discovery and research engine

Recorded 2026-12-06 20:50 IST. Nothing was committed or pushed. Master document, Supabase and Vercel untouched. Composio stayed disabled.

### Implemented
- Root Next.js/TypeScript app foundation (`app/` placeholder only; no endpoint or UI). Reusable Phase 1 code promoted to `src/lib/{net,claude,evidence,sources,probes,composio,research}` with re-export shims at the old `experiments/phase1/src` paths for `net`, `claude` and `evidence`; Phase 1 tests were not edited.
- `RunGovernor`: one funnel for every research-run request (global and per-host caps, bounded concurrency, GET-only retry, shared deadline, external cancellation). `CostLedger`: reservation fsynced before dispatch, dangling reservations become unknown billing, failed writes refuse the call; per-run and task caps. `LlmPort`: no client tools, model output parsed with Zod, `requireSearch` forces web search for identity.
- Identity-scoped source classification (shared platforms scoped to the application path; user-content paths unverified), RFC 8414/OIDC standards discovery with documented-issuer versus candidate-origin labelling, typed probe catalog with model selection and deterministic fallback, ten-field assessment with component-level completion conditions, one targeted pass plus at most two gap rounds, typed sanitized `ActivityEvent`s and `ResearchPacketSchema`.
- Limits in force: 85 s intended target, 110 s hard cutoff, $0.50 per run, $2.50 task total, Haiku 5.5 only, 12 Claude calls, 8 web searches and 1 native fetch per run in the CLI configuration.

### Verification
- Root: 91 tests pass, typecheck exit 0, `next build` succeeds. Phase 1: 125 tests pass; both Phase 1 typechecks exit 0. Extended audit: 9/9 checks, 324 files scanned, 0 secret matches, only `.env.example` tracked, `.env.local` ignored.

### Live runs (Lichess, Composio disabled; ledger `.research-data`, 24 lines, 0 unknown-billing entries)
- Run 1: the model answered identity from memory with 0 searches (1 call, 3,057 in / 580 out tokens, $0.0006). The candidate was not found in search results, so identity stayed unresolved and nothing was fabricated. Correction: identity now forces a web-search tool choice.
- Run 2: 5 Claude calls, 8 searches, 155,275 in / 8,862 out tokens, estimated $0.1000. Exposed shell pages, crawl of non-documentation assets and forum/blog pages, and misattributed dedup events (fixes below).
- Run 3 (after fixes): status `partial`, 67,895 ms, 6 Claude calls (1 refused by the search cap), 7 searches, 168,560 in / 12,263 out tokens, estimated $0.0930; 15 HTTP requests, all lichess.org, max 4 in flight, 4 dedup hits, 0 retries. Stage-1 branches started at 5,560/5,562/5,563 ms (concurrent). Rounds 0–2 completed; round 3 skipped (`projected_past_intended_target`). Sources: 10 retained (9 official, 1 unverified redirect target on apps.apple.com), 8 leads, 2 observations (standards URLs returned 404, unconfirmed). No `llms.txt` or `auth.md` found.
- Field status (provisional): application identity supported 3/3, authentication 1/1, registration 2/2, capabilities 1/1, human handover 2/2; testing partial 1/2, production partial 2/5, cost partial 1/2; time unresolved 0/2; managed OAuth unresolved 0/3 (`composio_disabled`). Task total across the three runs: estimated $0.1935 of $2.50.

### Corrections during implementation
- Concurrent dedup events were attributed using a global counter; now decided by `store.has(url)` before fetching. 404 optional files were reported as retrieved; now `source_failed` with nothing retained. JavaScript shell pages (large HTML, under 300 text bytes) are no longer retained as evidence and may produce a native-fetch lead. Crawl followed assets/forum/blog pages; added a documentation filter and user-content path rule. Cancellation during identity was reported as `identity_unresolved`; abort status now takes precedence. A relative shim path (5 `../` instead of 4) failed one Phase 1 test file at load; fixed.

### Open items and observed limitations
- Per-host cap (15) was reached on a single-host provider, which cut crawl and gap research (4 `limit_http_per_host` failures); the search cap (8) allows only one full gap round after identity and discovery (one `llm_searches` refusal). Both limits were as approved; raising them is a decision.
- `lichess.org/api` is a JavaScript shell directly, so no documented OAuth endpoint was extracted; nothing was guessed. Time and Managed OAuth remain unresolved; Production covered 2 of 5 components.
- `BudgetGuard` is an estimate, not a billing cap; compare the ledger with the Anthropic Console. The ledger is single-process (no cross-process lock).
- Not done (outside Phase 2A): evidence ledger and five-layer validation, verdicts, curated guides, UI, Supabase schema, deployment. The Vercel spike project from Phase 1 still exists.


---

## 2026-12-06 — Phase 2B + 2C: evidence ledger, five-layer validation and deterministic guide

Recorded 2026-12-06 22:00 IST. Nothing was committed or pushed. Master document, Supabase and Vercel untouched; Composio stayed disabled. Gmail human record added; no Gmail research run was made.

### Implemented (single ledger, no second evidence system)
- Evidence: `src/lib/evidence/{ledger,validate,semantic,normalize,policy,fields,build,observations,humanObs,numbers,summary}.ts`. One typed ledger references the packet's sources and observations (text is not copied). Labels, ids, criticality, dates, numbers and quote location are derived or checked by code; Tested text is rendered from the observation record. Layers follow master section 5: 1 schema, 2 source fetched/retained, 3 quote and numeric (shared extractor promoted from Phase 1, which re-exports it), 4 observation support, 5 one batched AI support check (fallible; text AND structured decision inputs; can only reduce confidence).
- Decision: `src/lib/guide/{decide,scenario,render,build,types}.ts`, pure TypeScript. Six categories per route (own test, own production, managed), evidenced blockers first, positive verdicts (Self-service, Conditional) need route viability, an explicit no-approval fact and full coverage of the governing field's components; separate hands-on and provider-wait ranges only from validated stage-total claims; managed suitability with the six properties verbatim and three checks; scenario answers matched in code; verdict-first guide JSON or a no-guide result.
- Shared resources: `continuationLimits`, `CappedLlm`, per-call `timeoutMs`, task spending baseline captured once (`.research-data/phase2bc-task.json`, ceiling = baseline + 0.40). CLI `npm run guide` (replay a saved packet, or `--ledger` for offline re-evaluation).
- Human record `experiments/phase1/human-observations/google-gmail-2026-12-06-1.json`: user-confirmed activities and screenshot-described findings kept distinct; time not measured; production approval, end-to-end authentication and security assessment not attempted; screenshots are not retained and were not inspected by the agent.

### Verification
- Root: 179 tests pass (91 existing + 88 new), typecheck exit 0 with no diagnostics, `next build` succeeds. Phase 1: 125 tests pass, both Phase 1 typechecks exit 0. No lint tool is configured, so none was run.
- Fixtures cover every layer (positive and negative), all six categories, route independence, R1-R9 review fixtures, the five uncertainty fixtures of master section 11, current/upcoming/legacy/superseded/conflicted policy, scenario and question rules, determinism, no-guide for unresolved/ambiguous/rejected identity, the Gmail record, and resource limits.

### Paid replays of the saved Lichess packet (Haiku 5.5, tool-less, estimated cost; ledger delta, unknown billing 0)
| Build | Normalization | AI check | Stage wall clock | Estimated cost | Outcome |
|---|---|---|---|---|---|
| 1 | 20.7 s, 8,467/4,993 tokens | 9.9 s, 10 claims | 30.8 s | $0.0048 | 12 validated, 6 rejected; two claims lost to a topic/gate mismatch |
| 2 | 20.9 s, 8,500/5,415 | 8.3 s, 10 claims | 29.3 s | $0.0049 | identity supported; invented audience/data conditions left route facts uncertain |
| 3 | 22.0 s, 8,595/6,000 | 8.9 s, 14 claims | 31.1 s | $0.0054 | reply hit the token limit: unparseable, fell back to verbatim excerpts only |
| 4 | 19.6 s, 8,612/5,521 | 8.5 s, 11 claims | 28.3 s | $0.0051 | both own routes Conditional with no approval evidence (defect, fixed) |
| 5 (final code) | 16.9 s, 8,612/4,666 | 7.8 s, 7 claims | 24.8 s | $0.0043 | 9 Sourced, 6 Tested, 14 Unknown, 2 rejected; all three route verdicts Unknown |

Total about $0.0246 of the $0.40 allowance (baseline $0.1935 captured 2026-12-06 21:48 IST, ceiling $0.5935); 2 model calls per build; targets were about 20 s and 10 s; no research was re-run.

### Corrections made during implementation
- Unknown gap claims are no longer critical (a gap asserts nothing). The model's redundant topic is derived from the gate kind in code. Plain descriptive claims need the text supported, but a claim earning field-component credit needs the component mapping supported; Phase 2A identity credits are marked code-verified. Conditional now needs the same viability, no-approval evidence and coverage as Self-service. Prompts forbid invented conditions and define `route_available` by how credentials are obtained. A reply truncated at the token limit keeps its complete claims; normalization is capped at 12 claims. Credential-field detection in human records now handles escaped quotes.

### Findings and limits
- The five replays gave different candidate sets from the same packet (7 to 9 claims; 2 to 3 validated critical claims), so ledger content varies run to run even though guide computation from a ledger is deterministic.
- Manual check (`sample-checks/lichess-2026-12-06.md`, one application): 3 validated critical claims, 2 correct and 1 partly overstated (a User-Agent header "must" versus "may be rejected"; the AI check passed it); 1 critical rejection judged correct; 0 confident route verdicts issued, so verdict accuracy is not demonstrated; 1 possible unnecessary Unknown (own test route: no approval statement in the retained passages). Human review of the sample is pending.
- Phase 2A packet weaknesses confirmed in code and covered by fixtures, not reproduced in the final live ledger: an approval component credited by a finding that does not mention approval, an OIDC finding citing the RFC 8414 probe, and `Last-Modified` stored as the source date (the ledger keeps it as `lastModifiedHeader`, never as a publication date).
- Not done: Gmail live research and curated authoring (Phase 3), Slack/GitHub human experiments, Phase 2D UI/API/streaming, Supabase persistence, share-link storage. Gmail guide behaviour is verified only on a fixture packet with a scripted AI check.

---

## 2026-12-07 — Phase 2D: working application, persistence and sharing

Recorded 2026-12-07 16:40 IST. Nothing was committed, pushed or deployed. The master document was not edited; the v1.4.1 copy stays untracked. Composio stayed disabled. The database migration `supabase/migrations/20261207000000_guide_snapshots.sql` was applied by the user; Claude used the Supabase MCP for read-only checks only.

### Implemented
- Conditional gates: optional `trigger` and `approver` on gate facts; the AI support check judges the claimed obligation (unconditional, only if, optional) against the quote alone; scenario evaluation enforces a gate only when its documented condition applies and keeps unresolved conditions as "applies only if". No keyword classification. Known effort and wait ranges are kept when a route verdict is Unknown. Lichess correction appended to `sample-checks/lichess-2026-12-06.md` (the source does say MUST; the recorded excerpt was the defect).
- One server entry point `generate()` (`src/lib/app/`): alias catalog, input gate, deployment-wide reservation, research, evidence ledger, deterministic guide, publish guard, frozen snapshot, then `complete`. One spend guard per request with 3 calls and $0.10 held back for validation.
- `POST /api/generate` NDJSON stream with heartbeat and exactly one terminal event; client marks a stream without one as interrupted. Pages: `/`, `/g/[shareId]`, `/guides/[slug]`; security headers and noindex.
- Persistence (`src/lib/persist/`): immutable snapshots with a precomputed guide per supported scenario, 128-bit share ids, content hash checked on read; rate, concurrency and spend reservation through two database functions.
- Curated loader and alias catalog (`src/lib/curated/`); the library ships empty.

### Corrections from the live runs (each with a failing test first)
- Run 1 produced no OAuth facts: the crawl followed translated copies of one page and matched "api" inside "zapier", so `api/v1/authorization.md` was linked but never read. Link ranking now matches whole path words, favours authorization pages, skips translated and sign-in copies, and links found by search are followed before the first assessment.
- Field assessment replies were cut off: Haiku 5.5 thinks by default and its thinking counts against `max_tokens`. Assessment now requests `effort: "low"` (output 3,845 to about 1,600 tokens on the same input); a cut-off reply keeps its complete fields and marks the rest `truncated_output`.
- A documented reference page on another site (developer.mozilla.org) was probed as an authorization endpoint. Documented URLs on other hosts are now probed only when they are endpoints by construction; a provider's separate sign-in domain with an OAuth path stays supported.
- Probe wording overstated responses ("real client registration is required", "if approved", "console reachable" for a JavaScript shell). Wording now states only the status and what was shown.
- Quotes of Markdown sources failed when a link sat inside the quoted sentence; quote matching reads `[text](url)` as its text. Markdown links no longer keep a closing backtick. Unresolved results are worded for the reader and name the best official page to check. Guide page overflowed at 390 px; long text now wraps.

### Live verification (local production build, real database)
- Database: publishable key denied for every read, write and function call (401/42501); secret key cannot update or delete snapshots or touch the limit tables (403); the four saved rows are unchanged.
- Limits (no spend, random visitor hashes): hourly limit 3 including a 6-request parallel burst (1 allowed, 5 refused); concurrency 2 with 8 parallel requests (2 allowed); finalize once; malformed key refused; two unfinalized reservations kept $1.00 held after expiry until reconciled. A 4th web request in the hour was refused `visitor_hour_limit` with no model call.
- Private destinations: 127.0.0.1, 169.254.169.254, [::1], 10.0.0.5 and file: rejected by the input gate with no reservation; a public redirector to http://127.0.0.1/ refused (`scheme_downgrade`, not followed); 127.0.0.1.nip.io refused at connection time (`address_not_allowed`). Neither made a model call.
- Sharing: reload byte-identical across requests and two server processes; unsupported scenario values show the unsupported state; unknown share id 404; opening a share makes no model call.
- On user instruction, the website-URL run and the two private-address runs used a second local server with a temporary visitor secret, i.e. a separate per-visitor bucket. Global spend, daily and concurrency limits still applied.

### Measured runs (Haiku 5.5, estimated cost from the spend guard)
| Run | Input | Research | Evidence | Total | Calls | Searches | HTTP | Tokens in/out | Est. cost | Saved |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Todoist | 58.4 s | 17.8 s | 76.9 s | 8 | 7 | 24 | 152,216 / 11,804 | $0.0911 | yes, 0.45 s |
| 2 | Todoist | 61.3 s | 16.9 s | 80.1 s | 9 | 8 | 33 | 164,218 / 11,905 | $0.1024 | yes, 0.74 s |
| 3 | Todoist | 53.2 s | 24.6 s | 79.0 s | 10 | 7 | 31 | 179,737 / 12,795 | $0.0944 | yes, 0.47 s |
| 4 | https://www.todoist.com | 57.8 s | 27.6 s | 87.0 s | 10 | 6 | 35 | 198,005 / 15,018 | $0.0873 | yes, 0.50 s |
| 5, 6 | private redirect, nip.io | <1 s | none | 0.9 s, 0.5 s | 0 | 0 | 1 | 0 | $0 | no guide |

Phase 2D estimated spend: about $0.39 of the $1.00 allowance (four runs $0.375 counted by the database, one Lichess support check $0.0004, four single assessment diagnostics $0.013). Estimates, not billing.

### Customer usefulness (actual, not acceptable for a launch decision yet)
- Every saved Todoist guide has Unknown verdicts for testing and public launch; no approval requirement or explicit no-approval statement was established, so "Who has to say yes" says nothing was established.
- Scope coverage is minimal: run 3 mapped 1 of 6 scopes on the authorization page; run 4 mapped none (4 scope claims were rejected because their quotes did not contain the scope name). Live guides therefore offer no capability choice, so live scenario variants were not exercised (only the default variant exists; variants are covered by deterministic tests).
- Next actions are generic ("check the provider's official documentation ... before relying on this route"); hands-on effort, wait time and cost are unknown.
- Evidence accuracy (manual check against the live page, run 3): all 5 non-identity quotes were found and paraphrased faithfully. Weaknesses: run 4 counts "a personal API token for working through examples" as a test-route availability fact, which overstates it (a personal token is not an OAuth test route); duplicate identity claims and one mid-word identity quote; runs 1-3 are frozen with the old probe wording.
- Lichess: the revised support-check wording was not re-checked live.

### Verification
- Root 240 tests, Phase 1 125 tests, all three typechecks with no diagnostics, `next build` succeeds, audit 9/9 (424 files including the built client bundle, 0 secret matches). No lint tool is configured.
- Manual walkthrough in Chrome (desktop) and a headless 390 px phone emulation: search, Google disambiguation, rate-limit refusal message, share page, keyboard opening of evidence, no console errors except a missing favicon (404).

### Phase 2 completion
Recorded 2026-12-07 IST. The user accepted Phase 2D as technically complete. The customer-usefulness condition (an actionable guide from a live search) is NOT met and carries into Phase 3 with the accuracy limitations above. The master document is committed as Repository Edition v1.4.1. Live generation is switched off in the database (`generation_limits.enabled = false`, set by the user). Nothing was deployed.

---

## 2026-12-08 - Phase 3A: research accuracy and decision usefulness (implementation; live runs pending)

Recorded 2026-12-08 10:00 IST. Nothing committed, pushed or deployed. No paid call so far in Phase 3A. Database generation was still disabled.

### Causes found (saved artifacts, free fetches of official pages)
- Lichess: the specification was retrieved but cut at 150,000 of 1,214,253 characters; its 24 scopes and authorize/token URLs sit near 533,000. The terms of service (API use in your own applications) were linked but never fetched.
- Todoist: the crawl gave "Market your integration" and terms pages a score of zero; the former states certification is optional and not required to develop and share. The normalizer prompt treated a personal token as route availability. Scope rows were re-quoted without their names.
- Decision rule: positive verdicts required a documented statement about every field component.

### Changed (test first)
- Cut API descriptions keep their security scheme verbatim; crawl ranks approval, terms, specification pages, skips protocol endpoints and account pages, at most 3 links per directory; tiny script shells recognised.
- Scopes read by code from OpenAPI scope maps and Markdown permission tables; one compact support check (6,000-token allowance, keeps complete results from a cut-off reply).
- Optional gate `mechanism`; evidence-sufficiency verdict rule (user decision); specific exemptions never generalised; waits never inferred; uncertainty scoped to affected route and capability; next actions composed from facts; probes to other hosts need a declaration; local cumulative spend cap `GENERATION_TASK_CAP_USD`.
- Pre-run review: obligation labels are no longer sent for access, availability or scope facts; a failed duplicate of an established fact no longer blocks; an exemption flagged optional is not hidden.
- Existing tests changed because the rule changed: five asserting the old coverage requirement or "no approval wait", one wording test that relied on a rejected scope claim; registration fixtures use their own quote.

### Verified offline (not evidence of live guide quality)
- 277 root and 125 Phase 1 tests, all typechecks with no diagnostics, build, audit 9/9.
- Real pages: 24/24 Lichess and 6/6 Todoist scopes extracted and passing layers 1-4; snapshot with 25 variants 346 KB; simulated crawl reaches the Todoist certification page and both terms pages.

### Phase 3A live runs (2026-12-08 10:10-10:30 IST, local production build, real database, spend cap $0.45 active)

The user enabled generation and raised the ceiling to $1.20. A rejected claim is now ignored only when validated evidence states the same fact (kind, process, mechanism, trigger, capability, conditions); an unusable cap value refuses research.

| Run | Verdicts test / launch | Scopes | Total | Calls | Searches | HTTP | Tokens in / out | Est. cost |
|---|---|---|---|---|---|---|---|---|
| Lichess | Unknown / Unknown | 23 of 24 | 82.4 s | 8 | 8 | 15 | 165,430 / 15,583 | $0.1043 |
| Todoist | Self-service / Self-service (wrong category) | 6 of 6 | 103.2 s | 9 | 7 | 32 | 172,605 / 18,316 | $0.0964 |
| Todoist (corrective) | Unknown / Unknown | 6 of 6 | 102.8 s | 9 | 7 | 29 | 168,643 / 19,192 | $0.0965 |

Spend: $0.2972 of $0.45 (task ledger: 26 reservations, all reconciled; the database counts the same; cumulative database total $0.6724). One batched support check per run (29, 12 and 15 claims; 9.2-11.7 s).

Outcome:
- Improved: scopes (from at most 1 to 23 and 6), a capability choice, next actions built from facts (registration, redirect URL, authorization endpoint, what to confirm), no personal-token route.
- **Usefulness condition not met.** No run produced a correct confident verdict. Run 1 of Todoist omitted the redirect URL requirement and a token limit (should be Conditional); the corrective run captured both but lost the certification exemption because a probe-slot reservation added between runs crowded that page out (reduced from 3 to 1 afterwards, unverified live). Lichess missed the terms-of-service access statement and the `User-Agent` requirement.
- Fixes after run 1, unverified except as noted: assessment orders launch fields first, asks for setup requirements and limits, leaves scope lists to code (verified in the corrective run for Todoist); documentation retrieval leaves one slot per host for probes.
- Personalization: choosing a capability changes the permissions shown, not the verdicts. The 23-option Lichess question pushes the verdict below the first phone screen (Phase 4 presentation item).
- Shares: reload identical, unsupported value refused, the Phase 2 snapshot unchanged, no run or spend added by opening shares.
- Final: 282 root and 125 Phase 1 tests, three typechecks with no diagnostics, build, audit. Server stopped. Samples: `sample-checks/lichess-2026-12-06.md` (appended), `sample-checks/todoist-2026-12-08.md`.

### Phase 3A checkpoint (2026-12-08 IST)

The user accepted Phase 3A as implemented: better scope coverage, personalization and next actions. **The live verdict usefulness and accuracy conditions are not met.** No further paid runs. Generation is disabled in the database (confirmed read-only) and no local server is running. Nothing deployed.

Offline integrity tests found six defects (support check not told the product; positive verdict despite unassessed requirement fields; requirements lost to the claim limit, malformed replies or Markdown code marks; only two prerequisites in the next action). All corrected, test first; 289 root tests. One existing cap test changed because over-limit requirements are now recorded. The other-product protection rests on the AI check's judgement and is unverified live. Correction record: `sample-checks/todoist-2026-12-08.md`.

Carried into Phase 3C:
- Field-assessment replies are still sometimes cut off.
- Approval evidence is retrieved inconsistently between runs (per-host limit, page selection).
- The one-slot-per-host probe reservation is unverified live.
- Unnecessary Unknowns (Lichess access and `User-Agent` requirement; the Todoist certification exemption in the corrective run).
- Also open: the support check's product-applicability judgement; the long capability question above the verdict on phones (Phase 4).

## 2026-12-08 - Phase 3B: Gmail, GitHub and Slack guide candidates (12:35 IST)

**Status: three candidates prepared. None is reviewed or published; the library is still empty.** Pending: the user's claim review of each guide, and the GitHub and Slack hands-on setup. Not committed, not deployed. Generation stayed disabled.

### Evidence
- Claims authored from official pages retrieved through the validated transport, then passed through the same five layers. Candidates, page text and review sheets stay in git-ignored folders.
- Gmail 31 claims plus the 2026-12-06 human record (shown as observed, never used to decide a requirement); GitHub OAuth Apps 21; Slack 26. Final check: Gmail no rejection, GitHub one (users must verify their email), Slack none.
- Gmail method-to-scope mappings corroborated against Discovery revision 20261201.
- Credential-free probes: Google metadata, dummy authorize, console; GitHub dummy authorize, console; Slack metadata, dummy authorize, console. Slack manifest validation not run (needs a token).
- Slack thresholds: 10 active workspaces is current (cut to 5 from August 2025, restored as of July 2026). The November 2026 low-usage rule is a separate filter. Whether 20 monthly users matters once an app has 10 workspaces is not stated.
- Managed OAuth: not assessed (Composio disabled).

### Computed outcomes (testing / second stage)
- Gmail: developer and organization Conditional / Conditional; public send Approval required ("up to 10 days"); public read or modify Approval required, wait Unknown, plus a security assessment when data reaches the developer's server.
- GitHub: developer Self-service; organization and public Conditional (owner approval if the organization restricts OAuth apps).
- Slack: all audiences Conditional (administrator approval if enabled; for the public, Slack's authorization if commercially distributed). Review stages are listed, never totalled.

### Changed (failing test first)
- Authored claims skip normalization; `scripts/curate.ts` (fetch, check, sheet, publish); publication bound to the approved content hash, loader refuses later edits.
- Reviewed guides: an undecidable condition gives Conditional; unanswered view shows outcomes by answer; wording follows the audience; all audience and data answers offered; waiting notes, limits and other ways to connect shown; upper bounds kept as upper bounds.
- Defects found while building: a rejected or unchecked user-consent claim blocked every route; a rejected claim about another audience blurred a reviewed view; the managed section said "not established" while Composio was off; human setup notes and single review stages were judged as requirements.
- Snapshot size: Gmail needed 1.03 MB against a 900 KB limit, which would have dropped every question. Repeated sections are now stored once (320 KB, all 48 variants).

### Support check observed
- 20 calls, all reconciled, estimated $0.0620, within the approved cap (now fully used).
- At low effort the reply was inconsistent; the first run was cut off and the publication guard stopped it. Reviewed batches use medium effort with the condition labels defined.
- **It remains unstable:** it rejected claims it had accepted minutes earlier with identical wording, including a Slack registration claim that turned every Slack view Unknown. Several rejections were fair and led to tighter claims. Carry into Phase 3C.

### Verification
- 315 root and 125 Phase 1 tests, three typechecks with zero diagnostics, build, audit 9/9. Guide pages checked in a browser through a temporary local preview labelled AI-generated, then removed. Frozen sharing of the three guides is not yet verified: it needs publication.

### Decision: GitHub and Slack hands-on setup deferred to Phase 5 (2026-12-08 IST)

The user moved both experiments to Phase 5, before final release. They no longer block Phase 3B publication or later work. They remain in scope.

**Pending release activities (not attempted):**
1. GitHub OAuth App: register an app, note the token expiry option, view the consent screen without authorizing, note an organization's third-party access setting.
2. Slack app: create it in a test workspace, add `chat:write` and `channels:history`, install and note any approval prompt, note unmet distribution and Marketplace items without activating or submitting.

Until then the GitHub and Slack guides rest on official documentation and credential-free probes; human setup is unattempted and hands-on effort unmeasured. The Gmail record of 2026-12-06 is retained. This supersedes "pending hands-on setup" in the entry above.

### Pre-review re-read and offline acceptance (2026-12-08 IST)
- Re-reading the sources against the claims found omissions: Gmail public apps need a home page, same-domain privacy policy and per-scope justification; Slack apps offered outside the developer's organization need a user agreement and privacy policy, and activating distribution was recorded as a note rather than a requirement; GitHub's email verification requirement is missing (rejected by the check) and the organization condition is too broad. The tests and the AI check did not catch these omissions.
- Corrections are drafted and pass layers 1-4. They are not in the checked ledgers: they need further support-check calls, which await approval.
- Offline, on the checked ledgers with a throwaway folder and in-memory store: publish, load, alias resolution, review-due, share and reopen all pass (76 variants reproduced). The real library is still empty; a share through the production store is still unverified.

### Approved corrections applied (2026-12-08 IST)

The user approved eight further support-check calls inside the same spending cap.
- Applied: Gmail home page, same-domain privacy policy and per-scope justification; Slack user agreement and privacy policy; Slack distribution activation as a requirement; GitHub email verification; GitHub owner approval only when the app needs the organization's resources.
- Gmail's apparently conflicting review sentence is limited by the exceptions on the same page; both review claims now say so. Nothing else was researched.
- Calls 21 to 27 (one left unused); cumulative estimate $0.0879. Latest results: Gmail 32, GitHub 21 and Slack 27 claims, none rejected.
- **Instability, with a cause.** Calls 21, 22, 24 and 25 rejected claims that had passed before. The worst (call 24, Gmail) rejected 19 of 32, mostly without a note, after a reply under 1,900 tokens, against 3,800 or more in sound runs: the check barely reasoned and answered "partial". Reviewed batches now use high effort with an 8,000-token limit (call 26: 6,100 tokens, none rejected; call 27: 5,400, none rejected). Two runs are not proof the instability is gone. Some rejections were fair (Slack registration implied OAuth for single-workspace installs) and led to better claims.
- One consolidated review file lists the claims, outcomes and remaining uncertainties (git-ignored). **No guide is reviewed or published; waiting for the user's approval.**

### User claim review and final corrections (2026-12-08 IST)

The user reviewed the consolidated sheet, accepted it apart from six material corrections, and kept the approval gate. Applied (free layers 1-4 pass; **not yet through the support check**, so not yet in the checked ledgers):
- Gmail: the November 24, 2026 announcement as upcoming from February 1, 2027 (external AI agents must use Google Workspace MCP servers or `gwscli`; direct REST use limited to Standard Tier quotas; internal agentic use not required per the release note, while the Addendum's wording covers any AI-driven tool). Approved use cases listed. "Up to 10 days" is the verification step, not a launch wait. Personal-use and limited-audience exceptions kept distinct from the unverified-app cap; internal-use exemption scoped.
- GitHub: organization-owner approval applies to every audience; for personal testing it is stated beside the Self-service verdict.
- Slack: a second workspace of the same organization needs distribution (a stated condition, no new question); Marketplace review stages are conditional on submitting.
- Two small rules, test first: `asideFor` (a condition stated beside a route without changing its verdict), and unchanged claims on unchanged pages keep their earlier judgement, so only changed claims are checked again.

### Support checks on the review corrections: not all passed (2026-12-08 IST)
- Calls 28 to 30, approved, changed claims only (13). All 30 approved calls are now used; cumulative estimate $0.0933.
- Rejected: Gmail verification-step wait, the unresolved internal-agent statement and the AI Tools Addendum requirement; GitHub organization-owner approval; Slack second-workspace condition.
- Effect: Gmail verdicts unchanged but three items missing; GitHub Unknown in every view; Slack's own-organization launch Unknown. **None of the three is publishable in this state.** No retry was made.
- Fixes answering each rejection note are drafted from already retrieved pages and pass layers 1-4; they need three further calls (five claims), awaiting approval.
- Also: a Self-service verdict with a condition beside it now states that it assumes the condition does not apply (renderer wording, test first).

### Final paid validation for Phase 3B (2026-12-08 IST)
- Calls 31 to 33, five corrected claims only. All 33 approved calls used; cumulative estimate $0.0962 of $0.10. No further validation attempts.
- Passed: GitHub organization-owner approval; Gmail internal-agent applicability, stated as unresolved.
- Rejected and left out: Gmail sensitive-verification 10-day step; Gmail AI Tools Addendum notice (its requirement still appears inside the internal-agent statement); Slack second-workspace condition.
- Downgrade applied by the existing rules: Slack launch to the developer's own organization is Unknown. All other verdicts match the user's review.
- Final candidate hashes: Gmail `69f39d6e`, GitHub `013164b1`, Slack `ac8ca4e2` (full values in the review file). **Awaiting the user's approval; nothing is published.** Generation stays disabled.

**Failures carried into Phase 3C**
1. The support check judges identical or fair claims differently between runs, and rejects condition labels (audience, capability) its quotes cannot name.
2. A rejected requirement turns a whole answer Unknown even when only a sub-case is unproven, and the guide cannot say what the open point was about.
3. The upcoming-changes list is ordered by month name, not by date.
4. A next step for an organization-only launch still says "public launch".
5. A rejected stage duration leaves no mention of the figure the provider publishes.

### Candidates accepted; publication awaits review confirmation (2026-12-08 IST)
- The user accepted the three candidates with their recorded limitations. No further paid checks, research or engine changes in Phase 3B.
- To record: review date 2026-12-08, recheck date 2027-01-04, once the user confirms the reviewer name and the final content. **Not yet published.**
- Carried to **Phase 3C**: the rejected claims (Gmail verification step and AI Tools Addendum notice, Slack second workspace), the support check's instability, and items 1, 2 and 5 of the list above.
- Moved to **Phase 4** (replaces their Phase 3C listing): upcoming changes ordered by month name instead of date; "public launch" wording on an organization-only next step.
- GitHub and Slack hands-on experiments remain Phase 5 release activities.

## 2026-12-08 - Phase 3B complete: three reviewed guides published

The user approved the final content with its documented limitations. Reviewer `lohit24a`, reviewed 2026-12-08, recheck 2027-01-04.

| Guide | Version | Approved content hash | Share link id |
|---|---|---|---|
| Gmail | 1 | `69f39d6ee6e78519afb73b31859e06c4c31245c5ecef56766a559333ef230240` | `pZOohLsy8FRmNiPjuG8R0g` |
| GitHub OAuth Apps | 1 | `013164b1e4352061226fb417fc5c41db8f6b04771d3dbc20f3ff429eea613649` | `E4pCZAxHCFGjj4id5unc6Q` |
| Slack | 1 | `ac8ca4e24a4cf95b10bd58c79fd89979ee15b560528f862272700bc92ea7f653` | `1Wp4BJgc-JdhmberNgjvwQ` |

Verified on a local production build with generation off:
- Ten names and website addresses reach the right guide with no research; "GitHub" and "Google" still ask which one.
- One share link per guide saved to the database through the app (rows 7 to 10). All 76 answer views read from those links are identical to the live guides; an unknown choice is reported. The seven earlier share links still open.
- Database: generation disabled, no run in progress. Nothing deployed.
- 317 root and 125 Phase 1 tests, three typechecks with zero diagnostics, build, audit.

**Recorded limitations of the published guides:** managed OAuth not assessed; hands-on effort unmeasured; Slack launch to the developer's own organization Unknown; the Gmail 10-day verification step and standalone AI Tools Addendum notice are absent; internal AI agent applicability is stated as unresolved. Share links exist only in the database and open wherever the app runs against it.

**Open:** Phase 3C (rejected claims, support-check instability, whole-answer downgrades, lost stage durations); Phase 4 (upcoming changes sorted by month name; "public launch" wording on organization-only next steps); Phase 5 (GitHub and Slack hands-on setup).

## 2026-12-08 - Phase 3C: live generation reliability and stress test (18:25 IST)

Nothing committed, pushed or deployed. The master document was not edited. Composio stayed disabled; curated version 1 files, approval hashes and earlier shares are unchanged. Claude used the Supabase MCP for read-only checks only; the user enabled generation with temporary limits.

### Causes found in saved artifacts (before any paid call)
- Assessment replies ended exactly at their output limit in 3 of 4 Todoist calls.
- A later research round replaced or discarded a whole field, losing findings.
- Listings of other products' integrations used up the per-site request limit before the certification page.
- Only requirements were protected at the claim limit. Web runs kept no packet or replies, so a lost fact could not be traced.

### Changed (failing test first)
- Findings from every round are kept; an incomplete later assessment stays visible. Decision claims that do not fit are recorded and block unsupported verdicts.
- Local trace (`GENERATION_TRACE=true`, off by default, never on Vercel). Simulated Composio outage test.
- Replies given more room: assessment 6,000 tokens, normalization 8,000 (45 s), support check 8,000 with high effort (30 s, reason before verdict). Request cutoff unchanged.
- From live results: identity race between products on one domain; requirements counted as access statements; unproven durations of optional processes blocking verdicts; stated requirements with no field; cut-off ends of approval pages; wrong-field components; pricing lines shown as registration; identity choice not shown; scope rows judged as bare lines; crawl noise. Full list with severity: `sample-checks/stress-3c-2026-12-08.md`.
- Existing tests changed because behaviour or limits changed (catalog listings no longer crawled, higher token limits and timeouts, one allowance test needs 4 research calls instead of 3).

### Live runs
- 13 end-to-end runs on 10 applications (11 stored guides, 2 without a guide) and 6 partial replays from saved packets. Estimated model spend $1.159: web runs $1.100 (as counted by the database), replays $0.059; no unreconciled reservation.
- Completed guides took 67-130 s; 10 of 11 within 120 s (Mastodon 130 s). Research 32-99 s, evidence 19-43 s. 7-10 model calls, 6-8 searches, 15-33 HTTP requests per guide.
- Confident verdict lines checked: 6 of 6 correct in category (1 application from a stored live guide, 3 from replay or recompute). Critical claims in stored guides: 22 of 31 correct.

### Open
- **Usefulness and accuracy conditions are still not met:** 10 of 11 stored guides are Unknown / Unknown; of 9 Unknown cases checked, 7 had readily found official evidence, 1 partly and 1 not.
- The support check and normalizer still vary between runs on the same material.
- Documentation on a separate domain reached only by redirect is treated as unverified (Dropbox); changing that affects the trust boundary and needs a decision.
- The support check passed advice and a restriction as access or eligibility evidence (ADP, Mercury).
- Normalization used up to 7,413 of 8,000 tokens (Linear).
- A documentation placeholder domain was probed (Mastodon).

### Verification
- 351 root and 125 Phase 1 tests, three typechecks with no diagnostics, build, audit 9/9.
- With generation off: three reviewed guides load from search and URL; "GitHub" asks which app; private addresses are rejected; an unfamiliar name is refused; 21 of 21 stored shares open and reload identically; an unsupported scenario value is refused; opening shares added no run or snapshot.

## 2026-12-08 - Phase 0-3 remediation: evidence grounding, shared contract, decision accuracy (22:25 IST)

Offline only: no paid model call, no live run, no deployment, no commit. Supabase generation stayed disabled (read-only checks: 30 runs, 21 snapshots before and after). The master document was not edited; reviewed guide files and their approval hashes are unchanged. Phase 3C remains uncommitted in the same working tree.

### Root causes found in the 13 saved Phase 3C traces
- Evidence was re-typed by the model and cut to fixed windows: the Lichess open-use statement spans three sentences but one was quoted and the support check's ±300-character window cut the rest; Spotify's quote dropped "as of May 15th 2025" while the claim kept it, so layer 3 rejected the organisations-only restriction.
- Non-verbatim quotes silently removed findings: 2 of 89 findings and 4 of 46 requirements (Mastodon's app registration, a Dropbox approval requirement, 3 Raindrop requirements).
- The support check judged an under-specified contract: it never saw `componentStatus`, the page, the section or what a claim was used for. Mercury's "for companies" passed as open use, ADP's "should use approved test environments" as test access, and Raindrop's registration sentence was rejected as "not a route being available". All 18 non-passing judgements in 14 checks trace to this or to the cut context, or were correct.
- The decision engine reused research-completeness credit (`test_blockers`) as access proof, and blocked on unverified items without judging materiality.
- Dropbox's OAuth documentation, reached through four provider redirects, stayed unverified; Mercury's three verified products were decided silently; Mastodon by name failed search corroboration; a placeholder host was probed; `/fil/` copies used crawl slots; ordinal dates and "250k" were not parsed.

### Changed (failing test first, except as noted)
- Passage citations (`evidence/passages.ts`, approved adaptation of KB-GROUND-01/02): assessment and normalization cite code-assigned passage ids; code resolves only ids shown to that call and stores the exact slice; headings and neighbours are context. Unresolvable decision-critical citations mark the field incompletely assessed or become critical rejections. Short list lines are grouped, keeping id overhead near 10% of shown text.
- One decision contract (`GATE_ROLES`, `ACCESS_ROLES` in `evidence/ledger.ts`) read by the normalization prompt and shown per support-check item with status, page, section and labelled neighbours. Access statements need every judgement. Rejections carry credit, sources and quotes.
- Live decision rules (reviewed guides unchanged): test blockers are not access; one passage may support registration and access once validated; an unverified item blocks unless inapplicable by established information or covered by an equivalent validated fact; durations of established processes affect timing only; established approvals and restrictions stay visible; specific Unknown next actions.
- Identity: alias-only merging, model likelihood labels checked by code, search-free address lookup when the page does not name its product (no guide if it fails), bounded corroboration by at most two search-result pages. The identity tests for these were written after the code in this step.
- Provider-designated documentation hosts (`sources/designation.ts`), path-scoped classification, placeholder hosts never probed, three-letter locale copies, ordinal dates and "250k".
- Correction notices for four misleading historical shares (`content/corrections/shares.json`), shown above the frozen guide.

### Offline results on the saved traces
- 190 of 199 saved quotes map exactly to passages (182 to one passage). The Lichess open-use statement, the `User-Agent` rule, Spotify's dated restriction (inside the longer slice) and Mastodon's registration sentence are each clean citations.
- Designation fires only for Dropbox (`docs.dropboxapi.com/dropbox-api`, four provider redirects) and for no other packet.
- Recomputing all stored ledgers with the new decision code changed no verdict category (Todoist C/C, Mercury AR/AR, the rest unchanged): no stored ledger gains confidence; the expected gains depend on the model-facing changes and are unverified live.
- Assessment source text grows 6.1% (about 1,150 input tokens per call); quotations no longer appear in model output.

### Verification
- 396 root and 125 Phase 1 tests; three typechecks with no diagnostics; build; audit 9/9; only `.env.example` tracked; nothing staged.
- Local server with generation off: 21 of 21 shares load and reload identically, exactly the four corrected ones show the notice, reviewed guides load, an unknown share is 404, "Notion" is refused, "GitHub" asks, "Google Gmail" opens the reviewed guide, a private address is rejected. Server stopped.

### Open
- Live accuracy and usefulness are unverified: model behaviour with passage ids and roles cannot be shown offline.
- Mastodon by name depends on a result page linking to the homepage; ADP's partner documentation was never retrieved; Healthchecks has no OAuth (Unknown is correct).

## 2026-12-08 - Final Phase 3 remediation checkpoint: paid replays and one integrated run (23:40 IST)

Approved by the user: at most $0.30 of additional estimated application spending, enforced through the existing write-ahead ledger (`.research-data/phase3a-ledger.jsonl`, task cap $1.7561 = $1.4561 recorded + $0.30), targeted saved-data replays, and one integrated Dropbox generation through the normal application path. No model, token-limit or call-count change.

### The nine historical quotes that did not map exactly to passages
All nine match after Markdown/backtick normalisation and are covered by the normalised fallbacks (normalization neighbourhood, support-check excerpt). Six are descriptive; the three Raindrop production findings now fail closed on an unresolvable citation. No unhandled consequential evidence.

### Paid replays (actual production functions on saved Phase 3C packets: assessment, normalization, one support check, live decision code)
| Application | Phase 3C | Replay | Cost |
|---|---|---|---|
| Lichess | Unknown / Unknown | Conditional / Conditional (open-use statement validated as one citation; `User-Agent` prerequisite; public client needs no registration; next action names the authorize URL) | $0.0110 |
| Spotify | Unknown / Unknown | Restricted access / Unknown, which exposed three defects below; after the fixes the ledger-only recheck gives Unknown / Unknown with the allowlist and Premium as prerequisites and the organisations-only restriction validated | $0.0105 + $0.0049 |
| Mercury | Approval required (identity chosen silently) | Approval required / Approval required; "for companies" did not become open use | $0.0116 |
| Mercury identity by name | resolved to Mercury | ambiguous: Mercury, Mercury Global, ThingMagic Mercury API, each verified; nothing merged | $0.0227 |
Raindrop was not run: its failure modes (registration sentence judged without its role, silently dropped requirements) were exercised by Lichess and Spotify.

### Defects found and fixed (failing test first each)
- Layer 3 rejected every "up to N" duration: the reply schema forces a number, so "up to six weeks" arrived as 0-6 and "0" is not in the quote. A 0 lower figure is now no lower figure (`normalize.ts`); layer 3 then requires upper-bound wording.
- Durations written in words ("six weeks") could not support a figure: `quoteKeySet` now reads number words that are part of a stated duration only (`numbers.ts`).
- The shared role text let a user allowlist the developer manages count as restricted access, giving "Request the restricted or partner access" for Spotify testing. Restricted access is now about which developers or organisations may use a route; a self-managed allowlist is a prerequisite (`ledger.ts`, read by both calls).
- A validated restriction whose condition is unanswered was shown as "Not verified"; it now reads "Established, but whether it applies depends on your case" (`decide.ts`).
- Offline confirmation: the saved Spotify replies replayed through the fixed code pass the six-week wait through layer 3 (it then needs the support check).

### Integrated Dropbox run (`POST /api/generate`, local `next start`, generation enabled by the user's SQL, trace on)
- First attempt refused before any reservation (`visitor_day_limit`: local visitors share one bucket, 16 runs in 24 h); the user raised `per_visitor_day` to 20. No spend.
- Completed: 103.4 s total (research 64.0 s, evidence 36.9 s, persist 1.3 s), 8 model calls, 6 searches, 28 HTTP requests, 187,572 / 17,548 tokens, estimated $0.0875; share `gnVPip04nzoZ9QTfrEurRQ` loads and reloads.
- `docs.dropboxapi.com/dropbox-api` was designated official (five provider redirects) and supplied every decision claim; the Paper API alpha page no longer supplies the registration step or the starting page.
- Validated: registration in the Developer Console with app key and secret (console URL in the next action); development status limited to the owner's account plus a limited number of enabled accounts; production status approval by the provider, triggered when the app links 50 users, with two weeks to apply or linking is frozen; any number of users after approval; OIDC scopes.
- Verdict: Unknown / Unknown. Testing stays Unknown because a redirect-URI requirement quoted from the legacy Paper alpha page was rejected by the support check as another product's evidence, and a rejection can only lower confidence. Production stays Unknown because the 50-user trigger is a model-proposed condition that live guides do not resolve; the approval, its owner and trigger are shown in the blocker, the "who has to say yes" section and the next action.
- Rejected but not decision-bearing: "OAuth 2.0 supports a code flow and PKCE" (layer 3 reads "2.0" as a material number), and the 500-user development cap (support check, partial).

### Spending
Task total $0.1482 of $0.30 (ledger $1.4561 to $1.6043); no unknown billing; no reservation outstanding.

### Verification
401 root and 125 Phase 1 tests; three typechecks clean; build; audit 9/9. All four correction notices render above their frozen guides (approved by the user). Local server stopped; port free. Restoring generation to disabled is the user's manual SQL.

### Open
- Live usefulness is improved but not met: of four live checks, two give confident correct verdicts (Lichess Conditional, Mercury Approval required); Spotify and Dropbox give Unknown with accurate established facts and specific next actions.
- Live guides cannot resolve a model-proposed trigger ("app links 50 users"), so a known conditional approval yields Unknown rather than a conditional answer.
- Legacy pages on the provider's own host (Dropbox Paper alpha) are still official and can hold a route at Unknown.
- Protocol version numbers ("OAuth 2.0") are read as material numbers (non-critical claims only).

## 2026-12-08 - Phase 3 closed: engineering-complete, live generation partially demonstrated (23:55 IST)

User decision: Phase 3 (including Phase 3C and the remediation) is closed as engineering-complete, with live-generation accuracy and usefulness **partially demonstrated**. General live reliability is **not** established. No further paid calls, research, tests or optimization cycles were authorized.

Final state (read-only checks): generation disabled; limits restored (3 per hour, 8 per day, $1.00 daily and total, $0.50 per run reservation); 31 runs, none running; 22 snapshots; no local server running.

Unresolved issues carried forward:
- Unrelated-product evidence can unnecessarily block an otherwise supported verdict (Dropbox: a legacy Paper alpha redirect-URI sentence, rejected as another product's evidence, held testing at Unknown).
- Conditional approval requirements produce avoidable Unknown verdicts (Dropbox: production approval once 50 users link; live guides do not resolve model-proposed triggers).
- The AI support check and normalization still vary run to run on the same evidence.
- Live generalization rests on four applications (Lichess, Spotify, Mercury, Dropbox); it is not established beyond them.
- Managed OAuth assessment is not enabled in the current release (client disabled, verdicts `not_checked`). The wording originally written here, pending a permitted-use clarification, was superseded by the user's decision of 2026-12-09.

## 2026-12-09 - Phase 4A: premium guide experience and reusable design system (05:55 IST)

Scope: presentation only. No change to the guide schema, snapshot format and hashes, scenario rules, verdict engine, curated files, generation limits (disabled) or any model call; no paid call was made. Phase 4B is not started. Nothing committed.

### What was built
- **Design system:** tokens in `app/globals.css` (the approved palette, 4/8 spacing, radii, depth, motion rules; light only), Space Grotesk and Inter vendored under `app/fonts/` with their SIL OFL texts and loaded by `next/font/local` (same-origin, CSP unchanged). Downloaded once from the Fontsource variable packages via jsDelivr, Latin subset: `inter-latin-wght-normal.woff2` 48,256 bytes, sha256 `3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62`; `space-grotesk-latin-wght-normal.woff2` 22,288 bytes, sha256 `0640890476fc1198ab4de571fb658de443c4d85b66466ec09534a8737ab1ce9d`. Shared primitives: `Icon` (hand-authored SVG set), `Disclosure` (native `details`, one pattern), `Evidence` (claim-level inline evidence), `LaunchTile` (2.5D SVG slab), `Track`. One guide stylesheet, `app/components/guide/guide.css`, loaded only by guide routes.
- **Guide composition** (`GuideView` keeps its props; every guide type uses it): compact header with reviewed/AI status, version and dates; decision area (verdict, biggest blocker, next action with an official-source link where the claim has one, and an at-a-glance row of timing and approval owners); the managed-OAuth panel beside it on desktop and directly after it on mobile; scenario panel; adaptive launch path; "what is still open"; "Who has to say yes?"; "Heads-up before your launch"; "We tried it"; Details disclosures. Correction notices are a full-width "Do not rely on this saved guide" banner above the unchanged frozen guide.
- **Scenario control:** native single-choice radio groups in fieldsets (capability is single-select in the data contract; there was no multi-select to convert). A change navigates to the precomputed variant (`router.push`, no scroll jump) and a status region announces the new result; without JavaScript the same form submits as a GET. Lists above six options collapse into a disclosure that keeps every option.
- **Launch path (adaptive):** tiles exist only where validated route data supports them: credentials (register an app, no registration needed, or dashed "not established"), an approval/restriction gate (required, conditional, depends on answers, or dashed not established; omitted when a source says no approval is needed, which becomes a note), testing, and launch. Optional gates are side chips. Hands-on effort and waiting are separate constant-width segments; unknown is dashed and says "unknown"; no proportional bars, sums, zeros or check marks.
- **Presentation logic** is in `src/lib/guide/view.ts` and `src/lib/guide/scenarioUrl.ts` (import-free, so the client bundle stays small) because the Node test runner cannot import `.tsx`. `render.ts` only gained an `export` on `SHORT`.
- **Display-time wording corrections (stored guides unchanged):** `audienceWording` rewrites a closed list of audience-blind phrases for organization and developer scenarios ("who may use your app publicly", "Before public launch, confirm with"); `displayText` also replaces an empty quotation in `Not verified: "."`. Heads-up dates now use the engine's own date reader and sort by real date (Gmail's "April 1, 2027" notices were previously listed by arrival order).
- **Found while testing:** reviewed guides whose answers still decide a stage keep their requirements and approval owners per answer (`byAnswer`), not on the route result, so the path and the glance read those. A restriction a customer administrator sets is shown as the administrator's, not the provider's.

### Verification (all local, unthrottled, generation disabled)
- Tests: 423 root (22 new in `test/view.test.ts`, each with negative controls: unknown never zero or proportional, no gate invented, unanswered stays unanswered, every supported scenario of the three reviewed guides builds every view-model with no "public" wording for organization or developer), 125 Phase 1; all three typechecks zero diagnostics; production build ok. Reviewed-guide hashes, corrections, persistence and scenario suites unchanged and passing.
- Rendered with headless Chrome driven over the DevTools protocol at 1440, 768, 390 and 320 against `next start` and `next dev`: Gmail, GitHub OAuth Apps, Slack, the Dropbox share (Unknown), the four correction shares, and Gmail with `audience=organization`. No horizontal scroll at 390 or 768 on any page; at 320 the two-column glance clipped, fixed by a single column below 24rem. At 1440x900 the verdict, blocker, next action, managed panel and the timing summary are visible, and the approval owners start on screen (all of them on Slack). Selecting "My organization" in a real browser updated the URL, verdict, path and owners, kept focus and updated the status region; the page then contained no "public launch" or "publicly".
- Contrast: every real text pair passes WCAG AA (lowest 4.55:1); muted ink is not used on the inset surface (4.34:1). Structure: one `main`, one `h1`, no heading skips, every radio labelled inside a fieldset with a legend, no unnamed controls, no duplicate ids, decorative SVG hidden, external links `noopener`. Reduced motion verified by media emulation (tile transition 0 s).
- Local production build, Gmail guide: LCP 440 ms (desktop) and 548 ms (390px mobile), CLS 0 and 0.037, 13 requests, 374 KB transferred, fonts 47 KB and 22 KB. These are localhost numbers, not deployed or throttled.

### Limitations and not verified
- The Claude in Chrome extension was not connected; the checks above used headless Chrome instead. Real key-by-key tabbing, a screen reader and Safari/Firefox were not exercised; INP was not measured; the 15-second comprehension target was not measured (my walkthrough reading is that verdict, blocker and next action are first on every guide).
- All three reviewed guides have unknown timings (no validated range), so their journeys are dashed by design. An Unknown verdict stays Unknown; the engine limitations recorded at Phase 3 closure are unchanged.
- Engine defect surfaced, not fixed (Phase 3 stays closed): `sanitizeLedger` blanks rejected claim text before the guide is built, so live guides can say `Not verified: "."`; the UI rewords the empty quotation only.
- `next dev` wrote an untracked `AGENTS.md` into the repo; it was removed and is not part of this work.

### Phase 4B handoff
Build on the tokens, `Disclosure`, `Icon`, `LaunchTile`, `Evidence` and the status language (dashed = not established; never colour alone; Conditional and Approval required are never green). Homepage, search and the research-progress panel still use the legacy classes (`.box`, `.warn`, `.badge`, `.choices`, `.activity`) re-skinned by the tokens; the header is a minimal wordmark. Public-page metadata and discovery were deliberately left to 4B.

## 2026-12-09 - Phase 4A visual-refinement pass (focused, presentation only; 12:10 IST)

Five targeted improvements requested after review of the rendered output. No change to colours, typography, backend, ledger, scenario rules, reviewed content or snapshot contracts; no new dependency; no paid call; generation stays disabled. Nothing committed.

- **Verdict hierarchy:** `verdictParts` now returns the stage statements (up to three leading sentences) as the headline and every qualification ("If ...", "Documented: ...", "That assumes ...") as a quieter block beneath; no sentence is dropped, and only a qualification that preceded a stage statement moves after it. A lead that is just the application name (it repeated the title) is kept for assistive technology and hidden; "Personalize this guide" jumps to the scenario panel on narrow screens; the timing evidence triggers in the at-a-glance row appear only when a duration is actually known.
- **Scenario:** now in a side column directly under the managed panel, so it is on the first screen at 1440px. Short options are chips; long options are listed one per line in full with the scopes they map to (the engine clamps capability labels at 80 characters; the provider's own description is used as the full text, and every option is kept). "Not decided" is a small pill, the per-question explanations moved into one "Why we ask" disclosure, and the summary row shows the answered count and a toggle.
- **Managed OAuth:** compact state (a two-line dashed notice and three one-line checks with short names); the full questions, the six distinctions and the "other platforms not checked" note are on demand. Placement and all three checks unchanged.
- **Launch path:** larger layered slabs with gradients, a highlighted edge, a floor shadow and hover/focus lift (reduced motion: none); blue-to-teal connectors with arrowheads, dashed where either end is not established. A gate is no longer a tile on the line: each approval or restriction is docked on the stage it applies to ("Applies at Testing" / "Applies at Public launch"), with a small shield on that stage's tile, so no sequencing is implied (Slack: the customer administrator's approval at testing; the provider's commercial-distribution approval and the administrator's at launch). Legend with swatches; the section text and legend both state that no tile, colour or gate means a setup step has been completed and that the graphic does not track progress.
- **We tried it:** a one-line overview (3 safe requests by code and 1 human attempt), then one expandable row per observation (who, what and result, where it stopped; the human attempt shows time not measured and how many statements are confirmed or described from screenshots). The next step, timestamp, every statement and its evidence are inside each row; all four Gmail observations are present.

### Verification
- 426 root tests (25 in `test/view.test.ts`; new cases for the verdict split, per-stage gate placement, full capability text and the observation overview), 125 Phase 1 tests, three typechecks with zero diagnostics, production build, Phase 1 audit 9/9.
- Headless Chrome at 1440, 768, 390 and 320 on Gmail, GitHub OAuth Apps, Slack, the Dropbox share, the four correction shares and Gmail with `audience=organization`: no horizontal scroll or clipped element at any width. 1440x900 first screen: verdict, blocker, next action, the compact managed panel, the scenario with the full capability list and the timing summary are visible. In a real browser, selecting "My organization" updated the URL, verdict and path ("Launch to your organization"), kept focus, and left no "public launch" or "publicly" on the page; the first observation row opens to its detail; the legend text is present; reduced motion sets the tile transition to 0 s. One `main`, one `h1`, one `article`, no unnamed controls, no duplicate ids, no heading skips, every radio labelled in a fieldset.
- Local production build (Gmail, unthrottled): CLS 0.009, LCP 0.73 s on the first load after a restart, 13 requests, 362 KB. Not a deployed measurement.

### Still open
Real key-by-key tabbing, a screen reader, Safari/Firefox and INP were not exercised. On a phone the managed panel follows the at-a-glance row (about 1.8 screens down); reordering would split the glance from the decision area and was left as is. The all-unknown timings of the reviewed guides still render as dashed segments by design.

## 2026-12-09 - Phase 4A closed: accepted; limitations carried to later phases (12:40 IST)

User decision: Phase 4A and all five refinements are accepted; no further design change or Phase 4A test run. Committed and pushed to `main` with the vendored Space Grotesk and Inter files and their OFL licences. Generation remains disabled. Phase 4B is not started and awaits its own prompt.

Limitations recorded for subsequent phases (not defects found by users; checks that were not performed or trade-offs left as is):
- **Mobile layout:** on a 390px phone the managed OAuth panel follows the at-a-glance row and sits about 1.8 screens down (about 1,490 px); the scenario panel is about 790 px tall with long capability lists and can be collapsed with its toggle; the at-a-glance row is about 330 px because the approval owners stack. Moving managed OAuth above the glance would mean splitting the glance out of the decision area. Phone layout was checked only in headless Chrome at 390 and 320 px (no horizontal scroll, no clipping), not on a physical device.
- **Accessibility not exercised:** real key-by-key tabbing, a screen reader, Safari and Firefox, high-contrast and forced-colors modes, and INP. Checked instead: contrast arithmetic for every real text pair, labels and fieldsets on every radio, no unnamed controls, one `main` and `h1`, no heading skips, reduced-motion by media emulation. A link from an evidence item to an observation scrolls to its row but does not open it (the row's detail opens on click).
- **Not measured:** the 15-second comprehension target; deployed performance (local, unthrottled LCP and CLS only).
- **Tooling:** the Claude in Chrome extension was not connected, so visual checks used headless Chrome over the DevTools protocol.
- **Phase 3 carry-overs unchanged:** the `Not verified: "."` engine text (the UI only rewords the empty quotation), unknown timings on all three reviewed guides, and the five Phase 3 closure issues.

## 2026-12-09 - Phase 4B: premium homepage, discovery and the connected journey (07:35 IST)

Scope as approved after three plan rounds (C1 research-progress accuracy, C2 genuine scenario disclosure, C3 launch-path reuse; then C4 no pre-hydration DOM change and C5 approvals named at their own stage). Presentation only: no change to the research engine, ledger, verdict or scenario rules, reviewed guides or hashes, snapshots, API contracts, limits, database or Composio. Generation stayed disabled (my server ran with `GENERATION_ENABLED=false`); no paid call, no Supabase or Vercel call, no commit, push or deploy.

### What was built
- **Shared shell:** header with the wordmark and three real links (Home, Reviewed guides, How it works), a minimal footer, title template and description. Everything stays noindex; no canonical or Open Graph URL (no origin exists). One minimal `WebApplication` JSON-LD block without URLs. `llms.txt` deferred to Phase 5 (user decision).
- **Hero and search (`Discover`, client):** benefit-led two-column hero, a labelled search ("Application name or website", icon, "Get launch guide", Enter submits, quick links to the three reviewed guides), an original 2.5D launch-path illustration built from the Phase 4A `LaunchTile` skins (SVG/CSS only, hover lift, one 0.4 s entrance, none under reduced motion, hidden from assistive technology, caption says it is not a real application). On a phone the illustration sits below the search.
- **Every search state:** empty (client-side, announced, focus returned), reviewed match (navigates), ambiguous (choices, with a "Reviewed guide" badge only for names that have one), identity not verified, rejected input, retrieval failure, research switched off, rate limit, budget used, limits unavailable, cancelled, error with a labelled provisional summary, non-OK response, no connection, interrupted. The result is shown above the activity record.
- **Research workspace (`src/lib/app/progress.ts`, tested):** stages are read only from event kinds, and a stage is "Done" only when its own closing message says so (`run_finished` complete; `partial` = finished with questions unresolved; `ledger_finished` read with the normalization and support-check statuses). "Pages retrieved" never says official. Interruption says guide completion could not be confirmed, offers no link, labels the lines unconfirmed, and marks the stage "Connection ended here; what happened next is unknown" (not "Stopped"). Elapsed time and a connection note computed from every received line; no percentage or estimate. Technical activity stays in a disclosure; nothing from event `data`, prompts or reasoning is shown.
- **Interactive demonstration** ("See how one choice changes your launch"): all 16 capability x audience variants of the reviewed Gmail guide precomputed on the server with `buildGuide` and `launchPath` (the adaptive path, gates docked at their own stage, notes, the guide's own unanswered-question assumptions), about 15 KB, no model call. The island swaps variants only; the link to the full guide keeps the scenario.
- **Library:** exactly the three reviewed guides; each card's preview is the guide's own stage rows with gates named at the stage they apply to (a testing approval is never shown as a launch approval), a verdict only in full or a descriptive preview, no timing values.
- **Trust section:** three principles, reviewed versus AI-generated, one real evidence item (label, exact quotation, source, retrieval date) from the Gmail guide.
- **Guide pages:** "Check another application" link; share message says the link keeps the scenario and this saved version and says "copied" only after the clipboard call succeeds; per-guide title and description (no verdict text).
- **Mobile fixes from Phase 4A:** approval owners split from the timing glance into their own block (full width under both columns on desktop); the scenario is one native `<details>` held in React state: server-rendered open, collapsed once after hydration on a narrow viewport unless the visitor already toggled it, the visitor's choice kept across answers and back navigation, summary shows the selected answers and "Edit scenario"/"Hide".

### Checks (all offline; commands run from the repository root)
- `npm test` 443/443 (426 before; 11 for the progress model, 6 for the home builders), `npm --prefix experiments/phase1 test` 125/125, root, Phase 1 and vercel-stream typechecks with zero diagnostics, `npm run build` ok, Phase 1 audit 9/9.
- Real endpoints with generation off: "gmail" and "slack api" navigate to the reviewed guides; "github" and "google" ask which one; an unknown name is refused as "Live research is switched off"; an empty field sends nothing.
- Mocked streams (development-only fetch replacement injected through the DevTools protocol; never committed): the recorded Dropbox run replayed to mid-research, to the evidence stage and to completion, plus synthetic interrupted, refused (disabled, rate limit, budget), no-guide (rejected, not verified, lookup failed), ambiguous, error with summary, cancelled, no connection and HTTP 500. The first interrupted rendering said "Stopped" for the research stage; corrected to "Connection ended here" with a test first. The "Provisional" banner no longer shows after a saved guide.
- Headless Chrome at 1440, 768, 390 and 320: no horizontal overflow on the homepage, the three reviewed guides, a correction share and a saved AI-generated share. Scenario disclosure at 390 and 1440: starts collapsed/open as intended, the visible state always equals `details.open`, the visitor's toggle survives answering and Back. Demonstration: variants, gate stages and links verified by script for four selections.
- Phase 4A's three measured mobile problems at 390 (Gmail): managed OAuth now starts at 1,337 px (was about 1,490 px); the scenario is 85 px collapsed (about 790 px open); the at-a-glance row is 108 px (was about 330 px), with the owners block (about 240 px) after the scenario.
- Accessibility structure: one `h1`, no heading skips, no unnamed controls, no duplicate ids, one `main`, labelled search with a described error, Tab order header, search, quick links, demonstration, library, evidence with a visible 3 px outline at every stop, reduced motion removes all hero animation, contrast arithmetic for every new text pair (lowest 4.76:1 after darkening the kicker, 5.17:1 for the primary button).
- Browser console (production build): no errors or warnings on the homepage, a reviewed guide, a saved share, or the mocked interrupted state, so no hydration mismatch was reported.
- Local unthrottled production build: LCP 0.56 s (1440) and 0.62 s (390) on the homepage, CLS 0, 15 requests, 244 KB, 143 KB of JavaScript. Not a deployed measurement.

### Limitations (not claimed)
Screen readers, real key-by-key use on a phone, Safari, Firefox, forced-colors mode, INP and deployed performance were not exercised. The research workspace was verified through mocked streams and one recorded run, not a live run (generation is disabled). The "enabled" side of the research notice was not rendered (the server was run with generation off). A reviewed-guide share was not exercised because creating one writes to the database. At 320 px the search placeholder is truncated with an ellipsis. On desktop the scenario radios keep their 34 px compact height outside the demonstration.

### Phase 5 handoff (not started)
`llms.txt` and its origin, canonical and Open Graph URLs, indexing policy, deployment and release configuration, a live end-to-end research run through the new workspace, Safari/Firefox/device/screen-reader checks, deployed performance, and the 15-second comprehension check.

## 2026-12-09 - Phase 4B closed: final guide-layout refinement; Phase 5 verification limitations (07:58 IST)

User decision: Phase 4B (homepage, interactive demonstration, graphics, library, navigation and research workspace) is accepted, subject to one targeted guide-layout refinement; committed and pushed to `main`. Generation remains disabled (my verification server ran with `GENERATION_ENABLED=false`); no paid call, no Supabase or Vercel call, no deployment. Phase 5 is not started and awaits its own authorization.

### Refinement (presentation only; no fact, condition, evidence item or control changed)
- **Desktop:** the compact approval-owner summary now sits directly beneath the timing summaries in the left decision column (Gmail at 1440 px: timing ends at 833, owners 849-997, a 16 px gap), instead of a separate full-width block below the questionnaire. The 4A two-column grid is unchanged.
- **Phone:** the owners block stays after the scenario so it does not push the two panels down. The decision block was tightened with CSS only (fact padding and 15 px body text, timing and managed spacing; no sentence shortened). Gmail at 390 px: managed OAuth starts at 1,221 px (1,337 px before this change, about 1,490 px in Phase 4A); the scenario summary at 1,534 px (1,683 px before this change). The "Personalize this guide" link under the verdict, and any address ending `#scenario`, now open the collapsed editor.
- **One component, two placements:** `Owners` renders inline (shown from 64rem) and stacked (shown below it) from the same data; exactly one is displayed, the other is `display: none`, so assistive technology meets it once and the hidden link is never a tab stop (verified by a Tab walk at 1440 and 390 px).
- **Not done, deliberately:** moving managed OAuth or the scenario above the biggest blocker and next action. Doing it would reorder the decision content, and a DOM order different from the visual order would break focus order. A larger move would need the identity header (about 380 px on a phone) or the decision text itself shortened.

### Checks
`npm test` 443/443; root typecheck zero diagnostics; production build ok (built in a scratch mirror, because the user's own server on port 3250 serves the repository's `.next`; the user's server was not touched). Headless Chrome at 320, 390, 768, 1100 and 1440 on Gmail, Slack and GitHub OAuth Apps: no horizontal overflow; one owners block displayed at every width and unique ids; the scenario disclosure behaves as before (state equals `details.open`, the visitor's toggle survives answers and Back); jump link and `#scenario` load open the editor; no console errors on the homepage or a guide.

### Phase 5 verification limitations (not claimed)
- **Live research through the new workspace:** the progress panel and every outcome were verified through mocked streams and one recorded run only. A real run with generation enabled (and the database flag enabled by the user) has not been watched end to end.
- **Existing reviewed-share verification:** a reviewed guide's share path (`POST /api/share`, then `/g/<id>` of a saved reviewed copy) was not exercised because it writes to the database; only a correction share and a saved AI-generated share were checked, and the guide layout was checked on the three reviewed guides. The shared-page layout after this refinement was not re-run against the database.
- **Cross-browser and devices:** Chromium (headless Chrome) only. Safari, Firefox, Edge, physical phones and tablets, and forced-colors mode were not exercised.
- **Accessibility:** no screen-reader run, no real touch use on a phone, no INP measurement; keyboard behaviour was checked by a scripted Tab walk and structure by script (landmarks, headings, names, contrast arithmetic, reduced motion).
- **Other Phase 5 items:** `llms.txt` and an origin with canonical and Open Graph URLs; indexing policy; deployment and release configuration; deployed performance (local figures only: homepage LCP 0.56 s and CLS 0 unthrottled); the 15-second comprehension check; the research-enabled notice state (the server was run with generation off); the search placeholder is truncated with an ellipsis at 320 px.

## 2026-12-09 - Phase 5A, part 1: decision explanations, verification and release-criteria counts (10:35 IST)

Approved plan: two decision-explanation changes (no verdict change), real GitHub and Slack setup experiments (human, pending), offline verification, release assessment. Generation stays disabled; no paid call, no Supabase or Vercel call, no commit, push or deploy. Three code-tracing subagents hit the account usage limit before reporting, so the diagnosis was done directly with the production functions on saved ledgers; two plan-review subagents and the user's corrections shaped the plan (A2(a) and an A1 exclusion rule were evaluated and dropped).

### Diagnosis (saved Dropbox ledger `web-mxf0ihvs-sqG6nQ`)
- **A1:** testing is held at Unknown by one rejected critical prerequisite from the Paper API alpha page (`semantic:applicability_mismatch`, text and structure partial). The mismatch signal also covers an invented condition or a wrong route, and no deterministic product or version evidence exists, so excluding the claim would let a fallible judgement raise a verdict: **not done**. What was wrong and is fixed: the Testing next step began "Register your app: <the test-access sentence>" (first `route_available` claim) and pointed the reader to the rejected page.
- **A2:** a model-proposed trigger is not resolved in live guides (recorded rule, pinned by `test/gates.test.ts` test 2); only the superseded first Spotify run would flip to Conditional if it were, so it was **not adopted**. What was missing: the established approval, owner-neutral trigger and window were absent from the verdict sentence and the biggest blocker of an Unknown route.

### Changes (live mode only; `decide.ts`, `render.ts`, `build.ts`)
1. A live guide takes a `registration_path` claim as the credential before a test-access claim.
2. When the top open item of a live Unknown is a rejection judged `applicability_mismatch`, the next step says "This evidence could not be established as applicable to your selected route, so it is not used." (never "another product or version"; the record cannot say which) and names an official page other than the rejected claim's own pages, or "Ask <provider>".
3. A live Unknown route that states a validated trigger-bearing requirement says it in the verdict sentence ("If <trigger>: <text>", at most two, not repeated for the launch) and as the biggest blocker, unless a higher-ranked unresolved gap on that route (`conditionOutranked`) is open. The shared render/build code is gated by an explicit live argument because reviewed Slack variants are Unknown with a non-empty `conditional` and `approval.contentSha` covers them.

### Verification (offline unless stated)
- Tests first: 7 new tests in `test/decide-live.test.ts` (3 failed for the intended reasons before the change; the control cases already passed). **450/450 root tests**, 125/125 Phase 1; root, Phase 1 and vercel-stream typechecks 0 diagnostics each; production build ok; audit 9/9.
- Equivalence oracle (scratchpad, not committed): `approvalHash()` equals the stored `approval.contentSha` for all three reviewed guides before and after; `demoModel()` and `libraryCard()` hashes identical; of 16 saved live ledgers recomputed through `buildSnapshot`/`sanitizeLedger`, 4 changed text only (Dropbox, Linear, two Spotify runs), 12 unchanged, **0 verdict changes**.
- Local server (own port, generation off): the three reviewed guides render with their verdict sentences and Reviewed badge, the frozen Dropbox share keeps its stored sentence, a correction share shows its notice. No browser rendering of a freshly computed live guide was possible without a database write (recorded as unverified).
- Release-criteria structure counts (stored ledgers; see `sample-checks/stress-3c-2026-12-08.md`): reviewed guides 115/115 labelled claims, 32/32 Tested claims with a logged observation, 83/83 Sourced claims with a retrieved source; 16 saved live ledgers 366/366, 186/186, 180/180; no timeline range in any default guide; one credential-pattern match in tracked files, a fake string in a redaction test.

### Open (recorded, not engineering)
The changes improve what an Unknown says; they do **not** remove the avoidable Unknowns (Dropbox testing: a rejected statement blocks; production: no production access statement). Live usefulness remains partially demonstrated. Pending the user: GitHub OAuth Apps and Slack setup attempts (observations, then possible v2 candidates, which need a separately approved cap raise for `curate.ts check`, a paid call estimate and the exact approval hash), the optional one-share verification.

## 2026-12-09 - Phase 5A, part 2: GitHub OAuth Apps human setup observation recorded (11:00 IST)

The user reported a manual registration of a temporary OAuth App on a personal GitHub account (2026-12-09) and its configuration inspection. Recorded as `experiments/phase1/human-observations/github-2026-12-09-1.json` (`H-github-001`, strict schema validated, 6 steps, 6 findings, uncommitted until the user reviews it). Every finding is `user_confirmed`: the user holds four screenshots that were not supplied to or inspected by the agent, so nothing is `screenshot_described`. Active time, provider wait and the attempt times are **unknown** (not measured). `identityKeys` is `["github oauth apps"]` only, so the record cannot attach to another GitHub product (test: it does not match GitHub Apps, Slack or Gmail; the Gmail ledger test still counts exactly 8 human claims). No client ID, secret, token or account identifier is recorded.

Observed (user-reported, this one registration only): no additional verification, provider approval or payment during registration; name and homepage URL required, description optional; an example.com homepage and redirect URI were accepted; the interface stated up to 10 redirect URIs, with wildcard matching and Device Flow available and off by default; "Expire user access tokens" on by default, the Optional features page stating 8-hour access tokens with a refresh token and an opt-out available that day; a client ID generated automatically; client secret generation, ownership transfer, user-token revocation and Marketplace listing offered separately; zero users; no warnings or restrictions. **Not tested:** client secret generation, user authorization, token exchange, API access, organization approval, Marketplace listing, production eligibility. Cleanup (deleting the temporary app) was pending when reported. Successful registration is not production eligibility and not completed OAuth.

Tests: the two existing tests that assumed the folder held a single record (`human-observation.test.ts`, `ledger-build.test.ts`) now select by id; one new test pins the GitHub record (narrow identity, nothing generalised, no secret or client id, unmeasured times). 451/451 root, 125/125 Phase 1, typecheck 0 diagnostics.

Reviewed-guide disposition (free preview, no model call; scratch copy of the Phase 3B preview script, output outside the repository): a v2 candidate for GitHub OAuth Apps would add the 6 Tested observation claims (code-validated, no support-check call needed), keep all 38 existing judgements, and change **no verdict** (developer: Self-service/Self-service; organization and public: Conditional/Conditional, as in v1). It would add observation rows to the guide's "We tried it" section only. `curate.ts check` cannot run without a user-approved change: its cumulative call cap (`SPEND_CAP_CALLS = 33`) is already reached, and it needs the API key even when the expected number of paid calls is 0. Decision requested from the user; no cap was changed and nothing was published. Slack observation still pending.

## 2026-12-09 - Phase 5A, part 3: Slack human setup observation recorded; reviewed-guide v2 assessment (time stamp corrected in part 4)

The user reported a manual Slack app creation and installation in the dedicated test workspace (2026-12-09). Recorded as `experiments/phase1/human-observations/slack-2026-12-09-1.json` (`H-slack-001`, strict schema validated, 9 steps, 10 findings, uncommitted until the user reviews it). `identityKeys` is `["slack"]` only (test: it matches Slack and neither GitHub OAuth Apps nor Gmail; the GitHub record does not match Slack). Every finding is `user_confirmed`: the user's screenshots, some of which showed a verification token and application identifiers, were not supplied to the agent and are not retained; no credential, app, workspace or account identifier is recorded (pattern scan clean, pinned by a test). Active time, provider wait and attempt times are **unknown**.

Observed (user-reported; one app, one dedicated workspace, installed by its creator): five creation options; "Pick features" opens a four-step wizard (app name and workspace, scopes, events, review and Create and Install); the development workspace cannot be changed later; bot scope `chat:write`, no user scopes, no events; a consent screen, then "Your app was created and installed to the selected workspace"; **no** administrator approval, provider review, payment, OAuth redirect URL, application code, CLI or hosted callback was needed to reach that point (explicitly not generalised: administrator approval can still apply in other workspaces); afterwards Slack displayed a bot token, an app-level token with scope `connections:write` (distinct from `chat:write`), agent and CLI setup guidance and templates; the Basic Information page showed app ID, client ID and secret, signing secret, verification token, app-level token settings (at most 10 app-level tokens per the interface, not tested; rotation opt-in and off); app type Modern, distribution Not distributed; Manage Distribution: Enable Features & Functionality satisfied, Add OAuth Redirect URLs pending, Remove Hard Coded Information confirmation pending, Use HTTPS satisfied, Activate Public Distribution disabled; Marketplace navigation (App listing, Review scopes, Security and compliance, Testing information, Automated checks) seen only. **Not attempted:** API requests with credentials, message sending, custom OAuth callback and token exchange, installation elsewhere, public distribution, Marketplace submission or approval. Cleanup (uninstall or delete) pending the user's confirmation. Installation is not production eligibility and not an independently implemented OAuth integration.

Tests: one new test pins the Slack record; the folder assertion in `ledger-build.test.ts` now expects the three records (the Gmail ledger still gets exactly its 8 human claims). Related suites 21/21.

### Does it materially improve the reviewed Slack guide? Modestly, as evidence, not as a decision
- Slack v1 already states, as Sourced, that a new app can be installed in its own workspace without authorization code (C-94dca2ad) and that members can install without owner approval by default while admin approval can apply (C-2621505e, C-f2a5b475). The observation corroborates the first as **Tested** (in one workspace), is consistent with the second, and contradicts nothing: **no correction is needed**.
- New and specific: the actual Manage Distribution checklist items and states (v1 says only that the checklist must be completed), the wizard, and the credentials Slack provisions. None changes a verdict; verdict logic must not change from one workspace.
- Free preview (no model call; scratch copy of the Phase 3B preview, output outside the repository): a GitHub v2 would add 6 Tested claims, 0 claims needing the support check, all variants unchanged. A Slack v2 would add 10 Tested claims, **but** the Slack candidate spec still holds the claim `second-workspace`, which the real check **rejected** in v1 (layer 5, structure partial and applicability mismatch) and which is why the organization audience's launch stays Unknown. `check` re-sends a rejected claim, so a Slack v2 costs one re-judgement (about 720 input tokens, estimated at most a cent, existing per-run guard $0.10) and must come back rejected: if it passed, the organization launch would flip from Unknown to Conditional, which is not an observation-driven change and would not be published (no resampling until it passes). Dropping the claim from the spec instead also flips that verdict (preview), so it is not an option.
- `curate.ts check` cannot run for either guide: its cumulative cap `SPEND_CAP_CALLS = 33` is already reached and it needs the API key even for 0 calls. Needed if the user wants v2: change that constant to 34 (one reservation: GitHub 0 calls, Slack 1 call), then `check`, `sheet`, the user's exact approval hash, reviewer and dates, `publish` as new `v2.json` files. Nothing was changed, spent or published. v1 files, hashes and frozen shares untouched.

Pending: the user's decision on v2 (and the cap), deletion of the GitHub and Slack test apps, the optional one-share verification, the final release recommendation.

## 2026-12-09 - Phase 5A, part 4: closure (11:19 IST)

Closure only: no new engineering or research cycle, no provider experiment, no paid call, no Supabase or Vercel call, no deployment. Generation stays disabled.

### Corrections to earlier entries
- Part 3 carried a time stamp (12:10) later than the clock; its heading no longer states a time.
- Part 3 said the existing per-run guard was $0.10. That was wrong: `SPEND_CAP_USD = 0.10` in `scripts/curate.ts` is cumulative across every `check` run. Phase 3B ledger: 33 reservations, 33 reconciles, $0.09621 spent, none dangling. One more reservation (worst case about $0.0041 for 8,000 output tokens plus the prompt, so $0.1003 in total) would be refused as `would_exceed_task_cap`. The call cap (33 of 33) is the other limit already reached.
- Earlier wording that managed OAuth stays pending a permitted-use clarification is superseded (see below).

### Human setup records finalized
- Slack: the temporary test app was deleted; the user confirmed it. `H-slack-001` now records that step as completed (`user_confirmed`); the record still lists no credential, token, application or workspace identifier.
- GitHub OAuth Apps: deletion of the temporary app is **not** confirmed, so `H-github-001` still records it as not attempted (a test pins this). Times stay Unknown in both.
- Kept apart: actions performed (registration, installation, inspection), interface statements (the 8-hour expiry wording, up to 10 redirect URIs, the 10 app-level token figure) and what was not tested. No token was issued, so **no token lifetime was observed**; nothing was observed about other workspaces or accounts.

### Reviewed-guide disposition (nothing published, nothing changed)
- Justified, narrowly: both reviewed guides' "We tried it" sections show only agent probes (GitHub 2, Slack 3). A v2 would add one human setup attempt to each as Tested observation rows (GitHub 6, Slack 10 statements), changing no verdict and no scenario rule (free preview, previous parts). v1 files, approval hashes and frozen shares are untouched.
- Cost of preparing them (exact proposal, **awaiting the user's approval**): `SPEND_CAP_CALLS` 33 to 34 and `SPEND_CAP_USD` 0.10 to 0.11 in `scripts/curate.ts`; GitHub `check` needs no model call (expected, from the free preview); Slack `check` re-sends the rejected claim `second-workspace` once (reservation about $0.0041, actual at most that and probably $0.002 to $0.004; the Phase 3B mean per call was $0.0029); worst-case cumulative $0.1003 of the new $0.11. If that claim is not rejected again the Slack candidate is stopped, not resampled and not published. Publishing then needs the user's exact approval hash, reviewer name, review date and recheck date for each guide.

### Composio outreach removed from scope
User decision: no outreach or external permission-clarification activity. Removed from `CLAUDE.md`, the master document's current scope, status and open-decision text (the 2026-12-07 decision row is kept as history and marked superseded; a 2026-12-09 decision row and a dated addendum were added; the local untracked working copy was edited the same way and is not committed), this log's own pending items, the sample-check closure line, the review-sheet line in `curate.ts`, a source comment, the research gap text and the guide's managed headline. Disposition everywhere: managed OAuth assessment is not enabled in the current release. The Composio client stays disabled with its safeguards (no raw responses stored, terms-based restrictions on derivative use) and no permission is claimed. No draft correspondence exists in the repository working tree.

### Verification (offline)
- Root tests 452 of 452 (two more than before because of the two record tests); Phase 1 tests 125 of 125; root typecheck 0 diagnostics (the Phase 1 and vercel-stream typechecks were 0 earlier today and their files are untouched). Production build and audit were not repeated: nothing they cover changed after their last pass (build ok and audit 9 of 9 after the decision-explanation change; only string literals changed since).
- Equivalence: `approvalHash()` equals the stored `approval.contentSha` for Gmail, GitHub OAuth Apps and Slack; `demoModel()` and `libraryCard()` output identical to the pre-change baseline; the 16 saved live ledgers recomputed identical to the post-change baseline (0 verdict changes; the 4 text-only differences are the earlier Phase 5A explanations).
- Credential and identifier scan over the whole change set and both new records: no match; only `.env.example` is tracked among env files.
- Customer-facing text: the guide's managed headline now reads "Not assessed. Managed OAuth assessment is not enabled in the current release." (a display-time change, so stored guides and frozen shares show it too; their stored data and hashes are unchanged). Verified by the view-model tests, not by a browser run.

### Release-readiness assessment
Full tables with numerators and denominators are in `sample-checks/stress-3c-2026-12-08.md`. Of the nine release criteria: six achieved (labelled claims, Tested and Sourced references, no invented timeline in the checked sample, curated guides 3 of 3, credential exposure for the repository only) and three partially demonstrated (incorrect confident verdicts: 0 of 6 checked, small sample; difficult inputs: 10 applications tried, usefulness partial; share links: 21 of 21 stored shares reload identically, no reviewed guide shared through the production store). Unverified: time to understand the verdict, deployed latency, deployed credential exposure. Unmet for this release and disclosed: managed OAuth assessment. The decision-explanation changes improved what an Unknown says; they did **not** resolve the avoidable Unknown verdicts. Recommendation: ready to start Phase 5B (deployment and controlled live validation) once authorized; the unrestricted public-generation decision waits for the integrated validation.

### Phase 5B work that remains (not started)
Deployment with generation disabled first; one unfamiliar-application integrated run through the deployed journey (separately approved, paid); a reviewed-guide share through the production store; deployed latency and the 15-second comprehension check; `llms.txt`, origin and canonical URLs; README, one-page scaling playbook and walkthrough.

### State
Uncommitted work: decision explanations (`decide.ts`, `render.ts`, `build.ts`) and tests; the two human records and their tests; wording changes above; records. Nothing committed, pushed or deployed yet; the commit and push follow the user's decision on the v2 proposal.

## 2026-12-09 - Phase 5A, part 5: GitHub and Slack v2 candidates prepared (11:25 IST)

The user approved the cap changes and one paid Slack support-check call: `SPEND_CAP_CALLS` 33 to 34 and `SPEND_CAP_USD` 0.10 to 0.11 in `scripts/curate.ts` (the only code change in this step). Saved v1 ledgers and the cost ledger were copied aside before running. Generation stayed disabled; no Supabase or Vercel write.

- **GitHub OAuth Apps v2 candidate:** `check`: support check not needed, 0 claims, **0 model calls** (reservations stayed 33). Claims 38 to 44 (six Tested observation claims from `H-github-001`); no claim rejected. Approval hash `349d7cb617ee95c9e465be76bc9ae4324e7d66d8ef57760bcba7773a53aacc32`.
- **Slack v2 candidate:** `check`: one batched call, one claim (`second-workspace`), 2,801 input / 1,218 output tokens, **$0.0009**; cumulative $0.0971 of $0.11, 34 of 34 reservations, all reconciled, none dangling. Claims 47 to 57 (ten Tested observation claims from `H-slack-001`). The claim was **rejected again** at layer 5 with `structure_partial` as in v1, but its second reason changed from `applicability_mismatch` to `applicability_unclear` (the check varies run to run; no resample, no override, claim not removed). Approval hash `d48e72428a72a273bc6c2386ee0044a86e612728b6ca16f53078f23020efdce3`. Reported to the user for a decision because the user's stop rule names a "different validation outcome"; nothing is published.
- **Every scenario verdict unchanged (offline, deep comparison of the precomputed snapshot of every variant against the stored v1 ledger):** GitHub 16 of 16 variants, Slack 12 of 12; route verdicts, verdict objects and sentences identical; the only differing guide fields are `ledgerId` and `observations.human`. v1 `contentSha` values recomputed equal (GitHub `013164b1`, Slack `ac8ca4e2`); `content/` is unchanged.
- **Frozen snapshots and the managed wording change:** read-only query of the Supabase project `oauth-launch-guides` (ref `qzgjtdlimzhsehnocvde`; one SELECT with counts, no content read): of 22 stored snapshots none contains the managed headline, old or new, because it is computed at display time from the stored `managed.properties[].reason` prefix (`composio_disabled`), which is unchanged. 19 AI-generated snapshots keep the old research-gap detail text in their stored `evidence` and `ledger` (not rendered by any component; the edit to `assess.ts` affects new runs only). Stored data and hashes are therefore untouched; what a visitor reads in the Managed OAuth panel of an existing share or reviewed guide is the new display-time wording. The 16 saved ledgers rebuilt into snapshots are byte-identical before and after the wording change.
- **Outreach sweep:** no current documentation or backlog item refers to contacting Composio or organizers, permission-clarification messages or awaiting a reply; the 2026-12-07 decision row and two change-history rows stay as marked history. The measure "managed suitability ... when permitted" now reads "(not assessed in the current release)".
- Pending: the user's review of both sheets and, for each guide to be published, the exact approval hash, reviewer name, review date and recheck date.

## 2026-12-09 - Phase 5A, part 6: v2 guides published, checks and closure (11:49 IST)

The user approved both candidates by hash (GitHub OAuth Apps `349d7cb6…`, Slack `d48e7242…`) with reviewer lohit24a, review date 2026-12-09 and recheck date 2027-01-04, and accepted the changed rejection reason of `second-workspace` (rejected again, still blocking the same verdict). Published with `node scripts/curate.ts <slug> publish` through the existing workflow: `content/curated/github-oauth-apps/v2.json` and `content/curated/slack/v2.json`. No model call, no further spend (cumulative $0.0971 of $0.11, 34 of 34 calls), generation disabled, nothing deployed.

### Checks (offline plus a local server of my own on port 3280, generation off, stopped afterwards; the user's servers: none were running)
- **Default versions and hashes:** the registry serves GitHub OAuth Apps v2 and Slack v2 (Gmail v1) as the default; every stored version's `contentSha` equals its recomputed `approvalHash()`, and the two v2 hashes equal the approved values. `v1.json` files are unmodified (git shows only the two new files in `content/`).
- **Human observations in the default guides:** "We tried it" now reads "2 safe requests by code and 1 human setup attempt" (GitHub, six statements) and "3 safe requests by code and 1 human setup attempt" (Slack, ten statements); Gmail keeps its one human attempt (eight). The rendered pages of the default guides contain them.
- **Existing v1 shares:** the three stored reviewed shares (Gmail, GitHub OAuth Apps, Slack, all version 1) returned 200 and still render version 1 content: no human attempt on the two v1 shares that never had one, the 2026-12-08 review date, no 2026-12-09 date. Read-only database check before and after: 22 snapshots, 31 generation runs, limits disabled, the three reviewed content hashes unchanged.
- **Verdict consistency:** all 16 GitHub and all 12 Slack scenario variants keep their v1 route verdicts and sentences (previous part). Homepage data: library-card and demonstration output for GitHub and Slack differ from v1 only in `reviewedAt`; Gmail's is identical to before Phase 5A; the rendered homepage returns 200 with the cards' text and review dates.
- **Managed OAuth wording:** the headline is computed at render time from the stored guide, so existing shares and reviewed guides now read "Not assessed. Managed OAuth assessment is not enabled in the current release." Stored snapshot data and hashes are unchanged; complete visual immutability of a frozen share is **not** claimed.
- **Suites:** 452 of 452 root tests with both v2 files present; production build ok; root typecheck 0 diagnostics.

### Correction to part 4
Part 4 and the sample-check said no reviewed guide had been shared through the production store. The database holds three reviewed v1 snapshots created 2026-12-08, so that was wrong. What stays unverified is creating a new share of a reviewed guide through the application, and any deployed link.

### Phase 5A closed
Delivered: two decision-explanation changes (no verdict change); GitHub OAuth Apps and Slack human setup records (Slack cleanup confirmed by the user; GitHub cleanup not confirmed, recorded as not attempted); both reviewed v2 guides; managed OAuth assessment recorded as not enabled in the current release, with no outreach or permission-clarification item left in the current documentation or the Phase 5B list; release-readiness assessment in `sample-checks/stress-3c-2026-12-08.md`. Not resolved: the avoidable Unknown verdicts of live guides, support-check variability, live generalization beyond four applications, managed OAuth assessment. Phase 5B (deployment, controlled live validation, documentation) has not started.

## 2026-12-09 - Phase 5B, part 1: deployment, discoverability, validation and the controlled live experiment (23:12 IST)

Plan approved with three revisions (protected preview for the experiment, a Phase-5A-aware release configuration, a release assessment that keeps evidence kinds apart). Times below are IST.

### Discoverability (code, tests first; commit `b307a2e`)
- New `src/lib/app/site.ts` (pure builders: origin from `VERCEL_PROJECT_PRODUCTION_URL`, page metadata, robots rules, sitemap entries, `llms.txt`, structured data), `app/robots.ts`, `app/sitemap.ts`, `app/llms.txt/route.ts`, `test/site.test.ts` (9 tests, red first). The global `X-Robots-Tag` is narrowed to `/g/*` and `/api/*`; the layout default stays noindex; the homepage and the three reviewed guides opt in only on the production deployment with a known origin. `robots.txt` blocks only `/api/` so a crawler still sees the noindex on shares. Root suite **461 of 461**, typecheck 0 diagnostics, production-like local build and server (own port) checked, `npm audit --omit=dev` 0 vulnerabilities.
- The push of this commit stopped for about seven minutes on a Git Credential Manager "Select an account" window; the user chose the account, the push then completed.

### Deployment (user created the project; generation disabled)
- Project `oauth-launch-guides` (Next.js 16.5.0, Node 24.x, Hobby team, region iad1), Git-linked, Production variables `SUPABASE_URL` and `SUPABASE_SECRET_KEY` only (Sensitive). Vercel Authentication on (`all_except_custom_domains`): the production alias is public, unique and preview URLs redirect to sign-in. Production URL **https://oauth-launch-guides.vercel.app/**.
- D0 (`5b3ce74`): homepage, three guides (v2 for GitHub and Slack with their human observations), 22 of 22 stored shares (content hash re-verified on read), 4 correction notices, 404 pages, generation refusal, 415/403/413 and private-address refusals, security headers, no secret pattern in about 4.08 MB of served HTML, JavaScript and CSS. D1 (`b307a2e`, deployment `dpl_5Rxe…`): canonical host equals the production host (so system environment variables are exposed), robots, sitemap (4 URLs), `llms.txt`, noindex only on shares and the API.
- The deployed function's `maxDuration` cannot be read through the Vercel MCP; the deployment built with `maxDuration = 200` and the run below completed in 96 s.
- Database read-only: immutability triggers present, row security on all three tables, `service_role` has only INSERT and SELECT on snapshots and nothing on the limits and runs tables, the reservation functions are executable only by `service_role`.

### Non-paid validation on the deployed product
- Gmail scenario variants reproduce their verdicts (default Unknown; read email + public: Conditional / Approval required; send email + developer: Conditional / Conditional); an unsupported value shows "This scenario is not available for this guide"; managed OAuth reads "Not assessed. Managed OAuth assessment is not enabled in the current release."
- Performance (lab, unthrottled; headless Chrome with device emulation and a signed-in browser): homepage LCP 0.5 to 1.7 s (1.7 s cold), Gmail guide 0.7 to 1.2 s, layout shift at most 0.0002, no horizontal overflow at 320, 390 and 1440 px. Resizing the signed-in browser window did not change its viewport, so 320 and 390 px figures come from DevTools-protocol emulation. First-screen check: at 1440 x 900 the decision, blocker and next action are all in the first screen of each reviewed guide; at 390 x 844 the next action starts at or just below the fold (823 to 914 px). Accessibility spot checks: 329 focusable controls all named, one h1 and one main, no positive tabindex, visible 3 px focus ring, reduced-motion rule present, no skip link; evidence disclosure opens with label, quotation, source link and date. Not measured: INP, other browsers, screen readers, real devices.

### One new reviewed share (authorized; 22:38)
GitHub OAuth Apps v2, scenario `capability=private_repositories&audience=organization`, through the deployed "Share this guide" button: `/g/Glf_T4fOdmm4VFZlAPpiIg`. Two clicks, one row (snapshots 22 to 23, reviewed 3 to 4); the row's hash prefix `d68ae9598bcada2c` equals the offline prediction; fresh requests return v2 content, the 2026-12-09 review date, the scenario variants, noindex and a byte-identical reload; the three v1 shares keep v1 content and the 2026-12-08 date and reproduce their scenarios.

### The Strava experiment (22:45 to 22:47; protected preview, not public production)
- Design: a preview deployment of the production commit (an empty marker commit `02b4f77` on branch `experiment-strava`, same tree as `main`; the first push at the production commit produced no preview because Vercel skips an already-deployed SHA). Vercel Authentication refused unauthenticated requests (302 for pages, 401 for `POST /api/generate`); public production kept answering `generation_disabled` and held no model key. **Deviation, accepted by the user:** the Anthropic key, visitor secret and `GENERATION_ENABLED` were set on all Preview branches rather than one branch (the API showed no branch scope), and the two Supabase variables gained a Preview target; the user's existing Anthropic key was reused. No other branch, preview or pull request existed during the window.
- SQL (recomputed from the live state at 22:43; minimum headroom, four decimals): `enabled`, 1 per visitor per hour and day, 1 concurrent, $0.50 reservation, `daily_usd` 0.5876, `total_usd` 2.3602 (`v_total` 1.860104, `v_day` 0.087531). The rehearsals were skipped at the user's request.
- Result (details and the independent check in `sample-checks/strava-2026-12-09.md`): first progress 2.4 s, identity about 12 s, research about 44 s, normalization about 74 s, saved at about 98 s on screen (run row 96.0 s, completed); 8 calls, 8 searches, 28 requests, 203,886 / 20,500 tokens, $0.110639 estimated (reservation $0.50); share `/g/VoHhGNkoiVb7usuAIX_-kw` (loads on the public URL, noindex). **Unknown for testing and for public launch**; both consequential Unknowns are avoidable: the model extracted correct statements from retrieved official pages and the support check rejected five critical claims. All ten quotations were found verbatim on the live pages afterwards. Accepted by the user as technically successful with decision usefulness partially demonstrated; no remediation and no second attempt.
- Restoration (the user ran the SQL between 22:48, when the table still showed generation enabled, and 23:08, when it showed the original row): the limits row equals the original (disabled, 3/8/2, $0.50, $1.00, $1.00, 300), 32 runs, 0 running, 0 unreconciled, recorded spend $1.970743 ($1.860104 plus $0.110639), 24 snapshots, all 22 earlier content hashes unchanged, branch `experiment-strava` deleted from the remote, public production still refuses generation. At 23:10 two cleanup items were still open on the Vercel side: the Preview target remains on the two Supabase variables and the preview deployment `dpl_9b2a8wwUC9KSM91uq4EaEPAQbxjj` still exists (protected; it cannot reserve because the database flag is off). The user's Anthropic key was not touched.
- Production redeploy note: the user redeployed production once (`dpl_3nZ9…`, same commit) when editing variables; production never held generation variables.

### Corrections
- The Phase 5A "0 of 6 confident verdict lines incorrect" omitted the first stored Todoist guide (confident, incorrect Self-service / Self-service, Phase 3A, correction notice in place); the final assessment separates the historical record from the current sample.
- The time stamps of Phase 5A parts 4 to 6 are UTC, not IST (add 5 h 30 min); the commit time 17:19 IST confirms it. From part 1 of Phase 5B they come from plain `date`.
- A chat note and the Phase 5A part 4 text said no reviewed guide had been shared through the production store; three reviewed v1 shares existed (already corrected in part 6).

### Documentation delivered
`README.md` (what and why, architecture, safeguards, local setup, tests, findings with evidence kinds, historical incorrect results kept, release status, limitations), `SCALING_PLAYBOOK.md`, `WALKTHROUGH.md`, `sample-checks/strava-2026-12-09.md`, `sample-checks/release-assessment-2026-12-09.md` (nine criteria, other measures, recommendation).

### Release recommendation
**Option B**, reviewed-library release with public generation disabled (reduced scope, not full achievement of the live-generation objective); reasons and the Option A configuration arithmetic (cumulative spend $1.970743 exceeds the restored $1.00 limit) are in the assessment. Generation stays disabled pending the owner's decision.

## 2026-12-09 - Phase 5B, part 2: final verification and delivery (23:13 IST)

Run once on the final repository state, before the documentation commits: root tests **461 of 461** (452 before Phase 5B plus 9 for discoverability); Phase 1 tests **125 of 125**; root, Phase 1 and vercel-stream typechecks **0 diagnostics** each; production build ok (routes include `/llms.txt`, `/robots.txt`, `/sitemap.xml`); Phase 1 audit **9 of 9** (624 files and the diff scanned for secret values, 0 matches; only `.env.example` tracked; `.env.local` ignored; no planning terms in the three documents; CLAUDE.md 91 lines); `npm audit --omit=dev` 0 vulnerabilities; approval hashes of Gmail v1, GitHub OAuth Apps v2 and Slack v2 equal the stored values and the homepage demonstration and library data are unchanged. Deployed checks were made on the production URL after each deployment (see part 1).

Open at the time of writing (user side, Vercel dashboard): the Preview target still on `SUPABASE_URL` and `SUPABASE_SECRET_KEY`, and the protected preview deployment `dpl_9b2a8wwUC9KSM91uq4EaEPAQbxjj`. Neither can spend: the database flag is off and the production deployment holds no model key.

Generation stays **disabled**: limits row restored, production without a model key, the preview deployment protected. Release recommendation: Option B (reviewed library, generation off), pending the owner's decision.

## 2026-12-09 - Phase 5B, part 3: final release decision and closure (23:26 IST)

The owner approved **Option B** (reviewed library, public live generation disabled) as the final release configuration, accepted the documented limitations and the reduced scope, and closed all phases; no further research, paid experiment, engineering change or optimization is authorized.

Final read-only verification: the limits row equals the original (disabled, 3 per hour, 8 per day, 2 concurrent, $0.50 reservation, $1.00 daily and total, 300 s); 32 runs, 0 running, 0 unreconciled, recorded spend $1.970743; 24 snapshots; `POST /api/generate` on production answers `generation_disabled` and the homepage shows the switched-off notice; production serves deployment `dpl_ApsyxageAv9mk2EpyQDVf4E39WTF` on `dbd1d4b`; the Production variables are only `SUPABASE_URL` and `SUPABASE_SECRET_KEY`; local `HEAD` equals `origin/main`. The owner reported the Vercel cleanup as complete and then stated that the two remaining items are not required; the platform API at 23:26 still lists the Preview target on the two Supabase variables and the protected preview deployment `dpl_9b2a8wwUC9KSM91uq4EaEPAQbxjj` (it cannot reserve: the database flag is off and production has no model key). They are left as recorded leftovers. The owner's Anthropic key was never revoked or rotated.

Decision record: `sample-checks/release-assessment-2026-12-09.md`. The deployed revision after this closing commit is confirmed in the final handoff, because a commit cannot name its own hash.

## 2026-12-10 - Reopening public live generation (00:07 IST)

Owner decision (2026-12-09): reverse Option B and open public, paid live generation on production; no preview, localhost or password-protected route; the research engine, evidence validation and design stay as they are. Authorized configuration through the connected tools, no Row Level Security change, no service key exposure, no history deleted.

**Diagnosis (read-only).** Three layers, none a code defect: production had no model key, visitor secret or `GENERATION_ENABLED`; the `generation_limits` row was disabled with a $1.00 cumulative limit below recorded spend ($1.970743); and homepage copy said live research was off. The search form already posted to `/api/generate`.

**Configuration.** `GENERATION_ENABLED=true` created through the Vercel API (Production only). `ANTHROPIC_API_KEY` and `VISITOR_HASH_SECRET` were added by the owner in the dashboard (Production, sensitive); Claude never read them and verified only key, target and type through the API. The owner's correction was applied: the old experiment preview `dpl_9b2a8wwUC9KSM91uq4EaEPAQbxjj` still carried the old key in its build, so the owner deleted it first; verified absent from the deployment list and both URLs answering 404 instead of a sign-in redirect. The limits row was set by the owner in the SQL editor; it was already in the proposed state when read at 23:52 IST (enabled, 6 per visitor per hour, 24 per day, 3 concurrent, $0.50 reservation, $5.00 daily, $16.9708 cumulative = $1.970743 spent + $15.00, rounded up, TTL 300 s) and was read again before and after the smoke test. Order deviation, stated plainly: the row was disabled at the 23:26 IST read and enabled at the 23:52 read, while the old preview still redirected to sign-in at 23:53 and was verified gone at 23:59, so for up to about half an hour the old preview could in principle have started a run if someone signed in to Vercel had submitted one; no run was recorded in that interval (32 runs, the last at 22:45 IST).

**Code and docs.** `app/components/home/Discover.tsx` (placeholder, the line under the search, the fallback notice now only for deployments without generation), `app/page.tsx` (hero lead), `src/lib/app/site.ts` and `test/site.test.ts` (`llms.txt` announces live research and keeps the AI-generated, unreviewed, not-indexed labels), README and WALKTHROUGH (statements that live research is off replaced), then CLAUDE.md, this log and the release assessment. Refusal handling in `generate.ts` and `progress.ts` is real error handling and was left alone. Before the commit: root tests 461 of 461, root typecheck clean, `npm run build` exit 0. Commit `bc592ca` pushed to `main` after a staged-file and credential scan.

**Deployment.** Two production deployments were created within seconds: `bc592ca` and a second deployment of the previous commit `a4860a5` (its origin was not checked; most likely a dashboard redeploy after the variables were added). Both READY; the alias serves `bc592ca` (placeholder, live-research line and `llms.txt` text present, no switched-off notice; a gate-rejected input gets the input message, a reviewed name opens its guide; Gmail, GitHub OAuth Apps, Slack and the earlier shares return 200).

**Smoke test (one run, paid).** Public site, fresh headless Chrome with an empty profile, typed `Twitch` (an unfamiliar self-serve OAuth application outside every reviewed guide and earlier run; not the future benchmark application), pressed the search button. First visible progress about 2 s after the click; the stages (identifying, researching official documentation, checking every finding, saving) advanced from real events; the guide saved at 79.7 s and opened itself at 81.7 s at `/g/fvxKM17GQvKcCRxX3tTmuw`. Database: run `229c0fde-58de-4161-af47-3503094fb266` completed, reserved $0.50, actual $0.10787, 78.1 s; 33 runs, none running, recorded spend $2.078613, 25 snapshots; snapshot `ai_generated`, evaluation date 2026-12-10, hash `fffdffbd…67650`, 80,053 bytes. Ledger: 12 validated, 0 unvalidated, 0 rejected claims; AI support check ok, 3 claims. Result: Unknown for testing and for public launch; next action names the registration page and says no page read answers who may use the app publicly. The guide carries the AI-generated label, "not yet reviewed by a person", the share control and the managed OAuth panel as Not assessed. A second fresh session opened the share (200, `X-Robots-Tag: noindex, nofollow`, meta noindex; not in the sitemap). Not checked: the guide against Twitch's own pages (no accuracy claim is made).

**Observations.** The page shows "Evaluated 2026-12-10" (IST calendar day, `generate.ts`) and "Researched by an agent on 2026-12-09" (UTC) on the same guide between 00:00 and 05:30 IST; the first retrieval stage reported "0 official pages retained" before the developer documentation was retrieved; a per-host request limit was reached during round 2. None was changed.

**Open.** The provider's own credit and limit (owner); abuse bounds are estimates, not a billing cap; avoidable Unknowns and support-check variability stand as documented. Generation stays enabled.

## 2026-12-11 - Experiment: reading official PDF documentation with unpdf (11:24 IST)

Why: official PDFs (partner requirements, API terms) were skipped; Procore's search returned 9 of them. Offline, scratch folder only, generated PDFs, `unpdf@3.0.0` (MIT, 2.5 MB, no dependencies, optional peers, no install scripts) in a worker thread with a 256 MB heap limit, an 8 s time limit and a parent memory watch.

Observed: 2-line PDF 191 ms (+23 MB); 120 pages 306 ms, first 40 pages read, 89k characters; malformed, truncated and non-PDF input rejected in about 140 ms; a 612 KB decompression bomb (600 MB inflated) was terminated by the memory watch after 1.6 s (+406 MB with a 400 MB limit; the app uses 256 MB), and the next extraction worked. The V8 heap limit alone does not bound it, because inflated buffers live outside the heap: the memory watch is required. Decision: install and use it, in a terminable worker, official hosts only. Packaging in the production build is verified separately.

Packaging proof (same day): `next build` (Turbopack) bundles `pdf-worker.mjs` and the parser into its own worker chunk and traces them for `/api/generate` with no extra configuration. Only the traced files (plus `.next/package.json`) were copied to an empty folder outside the repository, and the compiled worker factory exactly as the route calls it read a generated PDF there.

## 2026-12-11 - Research, evidence-to-verdict, recovery, scheduling and guide improvements, D01-D18 (15:53 IST)

Owner-approved plan (five binding corrections, four safeguards) after the Procore benchmark (25.2/100). No paid call, live generation, database or environment change; Supabase was read only (stored page lists, for the ranking replay).

**Changes.** Evidence: a failed citation is rejected alone and opens an open item only on the route it concerns, closed only by the support check; headings are context and cross-heading quotes are support-checked. Research: two narrow parallel searches, one adaptive page queue in place of per-directory/topic/stage counts, verified official hosts share the run's request total, sitemaps, getting-started and developer-account pages recognised, same-origin frames and official PDFs (unpdf) read, entities and hidden e-mails decoded. Scheduling: one admission function from measured durations; page reading stops in time for the assessment; the probe-selection and native-fetch-lead model calls removed; normalization runs as two parallel calls for large finding sets with the support check's money held first. Guide: quick answers, testing and launch checklists, provider questions, Copy as Markdown, "How authorization works", documented absences, optional "Who will connect?", display bugs D07-D09 and D14, diagnostics.

**Offline results (scripted model, captured public Procore pages; not live measurements).** Deployed code vs new: planted facts reaching validated claims 3/7 vs 7/7; verdicts unknown/unknown vs self-service (testing) and approval required (launch); official pages read 10 vs 29; model calls 11 vs 8. With every page behind a frame the new code still reaches 7/7. Ranking replay: every page cited for registration, testing or approval in six stored runs (Dropbox, Miro, Strava, Twitch, Vimeo, Webflow) is chosen.

**Verification.** Root tests 623/623, Phase 1 125/125, three typechecks clean, production build; reviewed guides byte-identical and their approval hashes unchanged; homepage demo and library hashes unchanged; 16 snapshots written by the deployed code open with identical hashes; visual check on a throwaway copy (desktop and phone) found and fixed an unreadable answer layout and a reviewed-guide contradiction.

**Two independent reviews (correctness/performance; safety/integrity).** Fixed with regression tests before release, the main ones: an own-organisation-only access statement could make public launch Self-service; an unverified approval for one integration type could count as covered by another's; quick answers could quote claims the verdict did not rest on; ranking a large sitemap could block for seconds; PDF parsing and page reading ignored the run deadline; a failed follow-up assessment could un-assess a field; open-requirement comparisons could overflow the support check, were not coverage-checked and quoted page text unescaped.

**Release.** Release 1 (reader only, rollback target) `e37fd63`, deployment `dpl_5ZP4znZFxokRcuvSUb3TVrSDCKsg`, READY; homepage, reviewed guides and old shares answered 200. Release 1 renders the new code's guides identically (verdicts, scenario, approval conditions with owners and triggers, evidence links; 14 views). Release 2 follows this commit.

**Open.** Live accuracy, latency and benchmark score are unmeasured until the owner authorises a live run; the new prompts (requirement stage and kind, absences, integration type) are unproven live.

**Release 2 deployed (15:55 IST).** `5551527`, deployment `dpl_EVnQQEYkoDtWFhDMobbjvXEK5JtP`, READY on https://oauth-launch-guides.vercel.app/. Zero-cost checks: homepage with the new field, the three reviewed guides and three earlier shares (the Procore run among them) answered 200 with the new sections; an empty request and an unknown scenario value were refused with 400 before any reservation; the limits row is unchanged (enabled, 6 per visitor per hour, 24 per day, 3 concurrent, $1.50 reservation, $5.00 daily, $16.9708 total). Rollback: promote `dpl_5ZP4znZFxokRcuvSUb3TVrSDCKsg` (Release 1), which opens guides written by either release. No live generation was run.


## 2026-12-11 - Targeted fix: assessment timeout, partial results, page relevance (20:49 IST)

Owner-approved plan with three corrections. No paid call, live generation, database or environment change.

**Cause.** Both live runs on `34fdbab` (Procore 9.2, Fortnox 7.0): the one first-round assessment call (eight fields, 90,000 characters, 36 findings, no deadline of its own) passed the 60 s per-call default and lost every field. Also found: pages shown to a failed call counted as read; a failed follow-up could un-assess fields; the round was logged `completed`. Relevance came from address words only (a favicon manifest scored 8, generic documentation pages 0) and the next action accepted another company's "...register" listing. Two points in the investigation reports did not hold: every production call already uses medium reasoning (the OpenAI port ignores per-call effort), and admission never learned durations from aborted calls.

**Changes.** Two parallel assessment calls (setup, launch), each 50,000 characters, 18 findings, 4,500 output tokens, with an explicit timeout; the assessment and one optional smaller retry may pass the 105 s research limit only while validation and saving still fit in 175 s. A failed call loses only its own fields; a call returning nothing changes no earlier assessment; rounds record completed, partial or failed. Testing and registration condition sentences from documentation and plan pages reach both calls. Static manifests are not documentation; review and admin words count in full only in developer context; generic documentation pages are followed; the unsupported next action is a developer-documentation registration page, the developer portal or the homepage.

**Offline (scripted model, captured public Procore pages; not live measurements).** First-round assessment input: one call of 102,808 characters and 784 passage ids before; two calls of 60,780 / 415 and 63,641 / 455 now. Planted facts reaching the guide 7/7, same verdicts. A first version lost a rate-limit fact (both calls spent room on the same sign-in pages and the shared lines included sidebar text); fixed before release.

**Verification.** Root tests 646/646, Phase 1 125/125, three typechecks clean, production build; reviewed guides byte-identical, homepage demo and library hashes unchanged; 16 snapshots open with identical hashes in both directions (old in new code, new in the previous release).

**Independent reviews.** Plan (execution; safety): a retry or follow-up could clear a "not assessed" mark; colliding requirement ids; first crawl would have dropped demoted pages. Diff (correctness; safety): no correctness defect, one weak test strengthened; shared sentences missed plan and tier conditions on pricing pages and could force another company's listing into the prompts, both fixed with a test.

**Release.** `acf5f7e`, deployment `dpl_BpvxUPjy6nRuXharmzgc2PN7zwtz`, READY on https://oauth-launch-guides.vercel.app/. Zero-cost checks: homepage, three reviewed guides and three earlier shares (the failed Fortnox run among them) answered 200; no runtime errors. Rollback: `dpl_9pe22xTKXQqNp45jBxfpDVCGFs1b` (`34fdbab`, reads the new snapshots but has the timeout defect).

**Open.** Live speed and quality are unmeasured until the owner authorises a Procore run, then Fortnox. A call that times out usually leaves no time for the retry. A lower-priority page can be left to a follow-up that may not fit. Developer-context words are English. Not addressed: Procore PDFs refused by the request limit and pages that stay empty shells. The master document still states a fixed research limit.

## 2026-12-11 - Targeted repair: normalization timeout and avoidable information loss (22:11 IST)

Owner-approved plan. No paid call, live generation, database or environment change; the failed run's stored record (share `8N3qRth_b6fGQ4WngCfkAA`: Procore 36.9, 149.5 s, $0.530583) was read through Supabase read-only.

**Causes.** Normalization capped at 45 s (second call aborted at 45,001 ms with about 25 s unused); the support check capped at 30 s the same way. The failure was recorded as the claim limit. Six requirement citations (too many passages, gaps, two pages) lost all their evidence. Testing read Unknown because three validated "only if" prerequisites counted as unresolved, beside two of those citation failures. The setup search's general pages were fetched on arrival, so the launch search's marketplace requirements, policy and partner pages found no request left.

**Changes.** With the run clock, normalization gets all remaining time less 20 s and the support check all that is left (the clock already excludes the 10 s save reserve); a rate-limit retry gets only the rest of its allowance. Failed calls are `normalization_failed`, with each call's status, duration and allowance in the diagnostics. A failed requirement citation may continue as its best-matching consecutive part, never when a left-out passage states a condition; it opens no access, takes no claim slot and closes its open item only through the support check. Live guides: a validated prerequisite with a trigger, needing no provider or end-user approval, gives Conditional; an unverified requirement on the other route still leads the headline. General search results wait behind consequential pages and are all still read while requests remain. Request limit unchanged at 60.

**Verification.** Root tests 672/672, Phase 1 125/125, three typechecks clean, production build; reviewed guides byte-identical, demo and library hashes unchanged; 16 snapshots open with identical hashes in both directions. Captured-Procore replay (scripted model): all seven planted facts and the same verdicts in every variant.

**Independent reviews.** Plan: a triggered end-user or provider item could vanish into Self-service; recovered findings could cause claim-limit or support-check blocks; deferred pages could be dropped by the value cut-off. Diff, all fixed with a failing test first: a discarded recovered exemption left a real approval "conflicted"; a properly cited approval inside a recovered quote could be demoted; a recovered claim could mark a step optional; an approval could be cut from a two-condition headline; waiting results could be fetched under two spellings.

**Release.** `5334d47`, deployment `dpl_4P5MKybXP7SRtJbTGQuiEi4axhGP`, READY on https://oauth-launch-guides.vercel.app/. Zero-cost checks: homepage, three reviewed guides and three earlier shares answered 200; no runtime errors. Rollback: `dpl_6cnsF1jgxhs635MrveCdNnLfaD1o` (`b704245`).

**Open.** Live behaviour is unmeasured until the owner authorises a run. It is unknown how long the aborted call needed. Testing becomes Conditional on the failed run's evidence only if the two open testing requirements are closed. A recovered quote could lack a condition the support check misses. A modest rise of the request limit (60 to 75) would absorb the duplicate empty pages seen in that run; not done.

## 2026-12-12 01:30 IST — Developer documentation read first (Dexcom 8.3)

**Cause (stored Dexcom record, read-only).** 32 pages read, none from the verified `developer.dexcom.com`. Its front page and the partner-intake page scored 0 and were parked as general documentation; consumer FAQs scored 6-8 because the bare word "app" counted as developer context ("share" → distribution 8, "permission" → scopes 8, "new-g7-app" → registration 6), filled the crawl and left parked pages only spare requests. Identity kept only the host of a model-proposed docs URL; both searches covered the whole `dexcom.com`.

**Fix (no new call, stage, cap or dependency).** `sources/devHost.ts`: one strict developer-host definition. `identity.ts`: model-proposed docs URLs that classify official for that exact URL join the candidate pool and an `early` set. `discovery.ts`: the developer-host front page scores 3 (`isBackgroundPage` itself unchanged); bare "app/apps" is no longer developer context in `linkTopic` (still counts beside review, approval, submission, registration, listing, distribution, publish/distribute/submit); `new-<word>-app` no longer matches the registration pattern; new "partnership" topic (4); a page below 3 never takes the registration lead; early pages are requested first through the same allowance and filters, twin spellings counted once. `run.ts`: setup search aimed at developer host(s) plus designated hosts; first concurrent crawl asks for score 2. `decide.ts`: with no validated registration page, a page already read on the provider's own developer host is offered as documentation (not machine files, sitemaps, legal or authorization pages), else the existing portal rule, else the homepage.

**Offline replay (stored candidate lists, clipped at 12 KB; Dexcom 54, Fortnox 48, Procore 50 addresses).** Dexcom: developer front page 0 → 3, partner-intake 0 → 4, partnerships page 1 → 4; 24 consumer FAQ addresses scored 3-8 now score 1 (decisive pages 26 → 5). Fortnox: one address moved (1 → 1, topic only); decisive 20 → 20. Procore: partner overview 2 → 5, developer front page 0 → 3; decisive 33 → 35; none lower. Procore replay (scripted model): same verdicts in every variant.

**Verification.** Root 690/690, Phase 1 125/125, three typechecks clean, production build; reviewed guides byte-identical (demo and cards hashes unchanged); 16 snapshots open with identical hashes in both directions. Existing assertions changed on purpose: `recovery.test.ts` looks up the diagnostics entry that is not a repeat; `decide-live` expects the "developer documentation at" wording.

**Independent reviews (two).** Correctness: early pages were not counted against the allowance when waiting results filled the rest; an early page and its waiting twin could both be requested; proposed addresses skipped the sign-in, protocol-endpoint, client_id and other-listing filters. Safety: no host-safety break; machine-readable files (`llms.txt`, `auth.md`, sitemap) could be offered as the documentation link; pages named for publishing or distributing an app lost context; the narrowed search dropped designated hosts. All fixed, with a failing test first where the code changed behaviour (the arithmetic fix is covered by reasoning only).

**Open.** Live Dexcom behaviour is unmeasured until the owner authorises the rerun. Pages named only with "app" and a topic word that no context rule lists can still be deferred to the crawl after the searches, which a small allowance may starve. A provider whose developer host is on another apex than its homepage gets no narrowing or link. Consumer partnership pages also score 4.

**Release.** `380c42b`, deployment `dpl_Cgc6B7g9N6nFowm1oPkuEeZJsVQN`, READY and aliased to https://oauth-launch-guides.vercel.app/. Zero-cost checks: homepage, three reviewed guides and four earlier shares (Procore, Fortnox, Twitch, Dexcom) answered 200; no runtime errors in the first minutes. No paid generation. Rollback: `dpl_5oBu4PsBCLu3etppNAC62zchvp9t` (`6977cf6`).

## 2026-12-12 11:45 IST — Blocked homepage and blocked documentation (Tesla, WHOOP)

**Cause (code plus the two live runs' logs, from the owner's investigation).** Both homepages answered 403. `identity.ts` treated any non-200 homepage as unverifiable and read the model's developer URLs only after a homepage verified; recovery covered only 200 shells and frames and was closed to identity. Both runs ended `identity_unresolved` after 8-10 s.

**Fix (no new call, search, service, limit or timeout).** Identity: for 401/403/429 only, developer pages on the homepage's own domain, then at most two rendered reads; otherwise unresolved as before. Recovery: official documentation answering 403 can use the existing llms.txt copy and reader, inside the shared per-run allowance; sign-in and wait signals are never worked around. Developer pages identity could not read (refused or shell) are handed to research's recovery. Guide evidence wording no longer says a rendered copy was needed because of a browser.

**Reader provenance.** From the public `jina-ai/reader` source: `URL Source` echoes the address sent unless `x-base: final` is set, so a redirect was invisible. Renders of refused pages send it. Not exercised against the live reader. The existing shell recovery does not send it and is unchanged.

**Verification.** Root 709/709 (19 new), Phase 1 125/125, three typechecks clean, production build; reviewed guides byte-identical; 16 snapshots open with identical hashes in both directions. Loopback site and loopback reader only; no paid run.

**Reviews.** Plan: unlisted suffixes could accept a neighbour's page; shells could verify and give no evidence; block-page title and links would survive a render; rate limits could be worked around; identity could use every read. Diff (all fixed, failing test first): a render ending on a forum page verified identity; a rendered homepage re-read after the address lookup lost its refused status and its links vouched for outside hosts; link-heavy marketing homepages failed the reader's navigation rule; developer shells were never handed to research; a header "Sign In" link rejected documents while two real wall forms passed; a `Retry-After` page was requested again.

**Open.** Whether the reader can read `whoop.com` or `tesla.com`, or honours `x-base: final`, is unmeasured. A site that blocks the reader and every developer host stays unresolved. Bot walls answering 503 or 200 are not covered. Website inputs on unlisted country suffixes get no fallback.

**Release.** `d911b57`, deployment `dpl_26Zo7o2M2HwiHim1yaM8ckLkCdJS`, READY and aliased to https://oauth-launch-guides.vercel.app/. Zero-cost checks: homepage, three reviewed guides and four earlier shares answered 200; no runtime errors in the first minutes. No paid generation. Rollback: `dpl_5n9jJ2ezd9KNyYVZmPeVf6sQaZN5` (`781db27`).
