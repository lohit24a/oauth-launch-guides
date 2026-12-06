**Version 1.3 | 6 December 2026 | Active working reference**

This is the single source of truth for OAuth Launch Guides: objectives, requirements, decisions, rationale, engineering rules, methods, milestones and open questions. Version 1.3 retains the focused v1.2 MVP, evidence ledger and deterministic verdict, with a decision-first customer experience, concurrent independent retrieval, source-ID normalization and a browser-free deployed application. Approved active engineering budget: 16 hours, including a 90-minute technical spike. No fixed completion date. Current stage: prepare and run the spike; no implementation or hands-on verification has been confirmed.

# 1. Product objective and customer

Enable any developer to determine within a few minutes what it takes to get their OAuth app live with a given provider, with enough confidence to plan a launch. The problem is not the OAuth handshake itself; it is unpredictable provider-controlled registration, verification, permissions, distribution, approval, security assessment and waiting periods.

Primary customer: a developer or small team building an AI agent that acts in users' applications. Secondary customer: a founder or product lead planning a launch. The product answers what can ship, when, what can block it, and what to do next, rather than teaching OAuth fundamentals.

# 2. Goals and rationale

| ID | Goal | Why it matters |
| - | - | - |
| G1 | Lead with the launch verdict: shared versus own app, difficulty, timeline, biggest blocker | Developers need a decision before a tutorial. |
| G2 | Trust before completeness; evidence on every factual claim | Wrong approval estimates can delay a launch by weeks. |
| G3 | Run credential-free agent setup probes and register a few apps by hand; time steps, record surprises and identify human handover | Actual observations establish what can be automated, where a person must take over and how much effort is involved. |
| G4 | Repeatable research, checks and lightweight review/publishing now; describe scheduled rechecks and scaling in the playbook | Scale to 100 apps without silently accumulating stale guidance. |
| G5 | Start with 3–5 carefully chosen apps covering different barriers | Learn across difficulty types, not from redundant coverage. |
| G6 | Plain-language shareable guide pages, README and walkthrough | Teammates can act without the author explaining the guide. |

# 3. Scope and deliverables

## Build now

- Working app search and small curated library (3–5 guides); live generation from application name or website, including unfamiliar apps outside Composio; factual streaming activity, verdict-first guide pages and share links.

- Real credential-free agent setup attempts and early human hands-on setup, with observation logs.

- Curated scenario questions and simpler live capability personalization; merged eligibility/difficulty verdict; test-ready and production-ready effort and wait ranges; one evidence ledger with claim-level labels and five validation layers. Present a single plain-language decision, managed suitability, material upcoming policy changes and actual setup observations; expose detailed requirements and evidence on demand.

- Composio managed OAuth intelligence and candidate scope APIs, standard OAuth discovery, bounded gap research, repository-based review and corrections, frozen shared guide snapshots and a date-based review-due indicator.

- Sample claim check and approximately 10 awkward/unfamiliar live runs, with failures, fixes and findings recorded. Frontend polish follows a working vertical slice.

## Describe later in the one-page scaling playbook

How to grow to 100 apps: dedicated review workflow and reviewer authorization, scheduled rechecks, advanced version management and expiry policies, automated monitoring/dashboard, additional managed platforms, richer live scenario rules and timeline dependencies. Retain these as future directions, not first-build acceptance criteria. Also describe Promptfoo or equivalent evaluation tools, additional metadata sources and more sophisticated automation if needed. No runtime fallback registry, general-purpose multi-agent system, knowledge graph, custom rules engine, self-hosted crawler or interactive browser handover in the MVP. Defer Parallel (reconsider only if Claude search/fetch fails), programmatic tool calling, additional registries/Context7, general rule engines (GoRules/OPA), DeerFlow/archived LangChain research framework, WebMCP/Kitesurf/hosted browsers, Corsair runtime, citation/date-extraction frameworks, signed receipts and full abstention/staleness benchmark integrations; borrow concepts only, not new MVP dependencies.

**Out of scope:** 100 guides in the first release; general chat assistant; registering or getting apps approved on behalf of users; storing OAuth client secrets, tokens or user credentials; completed provider approvals; elaborate production infrastructure. Record additional exclusions and reasons as scope evolves.

**Deliverables:** working website (search, library, live generation, shareable guide pages); 3–5 checked guides across difficulty types; agent probe and human setup logs; sample verification and before/after correction log; evidence-backed findings in README or site; one-page `SCALING_PLAYBOOK.md`; source code and clear small commits; `README.md` with setup, key decisions, architecture, limits and findings; chronological `BUILD_LOG.md`; short walkthrough and deployable link.

# 4. Product experience and guide contract

An application is the unit of search, library coverage and canonical guide identity. The user searches by app name or website. Existing guides resolve to the canonical app; missing guides trigger research. Default to newly registered applications; explain assumptions. When choices are unanswered, lead with the supported range and fastest evidenced route, including caveats, then display questions only when answers materially alter the result. When a capability is selected, lead with one plain-language verdict sentence for that scenario.

Every guide must answer: difficulty; hands-on effort versus provider waiting time, each for test readiness and production readiness; prerequisites (such as privacy policy, domain, company documents, video or paid plan); mandatory and optional approval gates, blockers and remedies; where to start and ordered steps; each step's agent/human owner, supported by observed stopping points where possible; what is known, how it is known and what remains uncertain. Explain whether a Composio managed app can work now and when the developer may need their own. Do not imply an untested route is guaranteed.

## Verdict-first customer experience

Lead with the decision, not the research. Make every material assertion inspectable without forcing the developer to inspect it. The opening screen is the primary product differentiator. Within approximately 15 seconds of opening a guide, a developer should be able to understand the viable route, biggest blocker and next step (provisional walkthrough target, not measured).

1. Show the app, selected capability or supported range, a small visible Reviewed or AI-generated status and one concise evidence-backed verdict sentence. Include the biggest blocker, next action and essential test/production timing without implying unsupported certainty.

2. **Can Composio's managed app do this today?** Show three plain checks: actions and triggers covered, limits, and who holds the tokens. Clearly identify what is missing or Unknown.

3. **Heads-up before your launch:** show only relevant officially announced changes separately from currently effective requirements, with effective date and practical next action. Omit the box when no applicable announcement is established; do not claim that none exists without evidence.

4. **We tried it:** actual measured active minutes or elapsed probe time, exact observed stopping point and human next action. Distinguish human from code observations, hands-on time from provider waiting, and unattempted steps from attempts. Never imply setup succeeded or fabricate measurements.

5. **Evidence behind each line:** compact inspectable claim-level evidence and supporting passages on click. Keep scopes, internal verdict classes, full route comparisons, detailed test/production ranges, ordered setup steps, evidence labels and execution logs accessible through expandable details, not cluttering the opening screen.

Render this from the existing ledger and scenario rules; no separate feature engines, extra AI writing call or additional scenario questions. Preserve guide review status visibly, and show a supported range or Unknown when critical facts are missing.

## Single launch difficulty rubric

Eligibility and difficulty are one categorical verdict, not separate scores. Code computes it from applicable, supported gate facts. Establish whether a route is viable before estimating duration. Keep the categorical rubric internal by default; the prominent verdict is a plain-language sentence rather than a badge hierarchy.

| Difficulty verdict | Meaning |
| - | - |
| Self-service | No external approval identified for the stated route, with adequate supporting evidence |
| Conditional | Documented prerequisites must be satisfied |
| Approval required | Provider or administrator approval is required |
| Restricted access | Partner, product-access or other eligibility restrictions apply |
| Not supported | Evidence establishes that the requested route is unavailable |
| Unknown | Insufficient evidence to establish the route |

In expandable details, display managed OAuth, own app for testing, and own app for production as applicable using existing managed-layer and two-stage timeline data. No standalone route-planning engine or extra score. Each route has the verdict, prerequisites, effort, provider waiting time, blocker and next action. A route can be self-service but laborious. Missing critical evidence must prevent a confident verdict. If the input is incomplete, show supported alternatives or Unknown rather than assuming eligibility.

## Scenario personalization

**Curated guides:** use human-checked scenario rules. Gmail is the showcase. Question 1: What does your agent need to do? Use plain capabilities, mapped to OAuth scopes and permission tiers with evidence.

- Question 2 (curated only): Who will connect? Just the developer/testers, their organization, or the public.

- Question 3 (curated only): Does data pass through the developer's servers? Capture relevant storage/transmission conditions accurately.

- Curated guides: show up to three questions, only where answers materially change outcomes. Live guides: show at most one capability question, only when official sources support a useful scope-tier mapping. Otherwise show a supported range with unknowns explicitly marked. Continue to explain audience and data-handling requirements in live guides when relevant, without making them interactive questions.

- Curated guides: calculate applicable steps, prerequisites, blockers, difficulty, time ranges and cheaper paths using simple typed, human-checked conditional rules. Live guides: use a minimal capability-to-scope mapping and supported ranges; do not require generated arbitrary conditional rules or a dependency engine. Hide steps only when applicability is resolved. Unanswered or insufficiently supported choices yield a range and uncertainty, never an assumed verdict. Prefer Composio's candidate action-to-scope mappings if the spike confirms availability and usefulness; corroborate against official provider requirements and preserve differences in account, product and scope context. Reverse scope coverage may support a lower-permission alternative where verified, but is optional and first-build cuttable. No new interactive feature is required.

- Preserve selected answers in shareable URLs and show assumptions at the top. Example conceptual URL: `/gmail/v/1?needs=read,send&users=public&data=server`. Exact route design is open.

Illustrative scenarios to verify during research: Gmail send-only versus read/modify/delete, internal versus public distribution, server handling of restricted data; Slack message history and Marketplace restrictions; Microsoft enterprise consent. These are examples, not independently tested requirements. A cheaper route might be send-only if it avoids restricted-scope obligations; do not imply public send-only is automatically approved in an hour.

**Rationale:** a generic app-wide number misleads where requirements split; separate use-case pages multiply work and violate app-level discovery. App-level guides plus a small evidence-backed decision model retain precision and scalability. If live research cannot establish the mapping, show the range or explicitly state unknown.

## Managed OAuth versus own app

The core guide is provider-independent. Managed platform options form an additional section, not the foundation. A managed OAuth app is registered by an integration platform, which may allow developers to inherit its approved scope and avoid their own registration. Research actual capabilities, approved permissions, distribution constraints, shared rate limits, branding, custom scope limits, quotas and migration/reconnection implications. Do not infer universal approval, unlimited access or production suitability from managed availability. Composio is the only managed platform evaluated in the first build. Verify its actual managed availability, actions, triggers, scopes and limitations with API metadata, documentation and logged probes as applicable. Name other platforms only as not checked; do not claim Composio is best or infer comparative superiority. Additional platform evaluation belongs in the scaling playbook. Retain the six internal distinctions below word for word. For customers, answer one question using three checks: actions and triggers covered through the specific managed app variant (authentication alone is insufficient), operational limits (rate limits, polling, quotas and account restrictions), and credential custody (who stores and refreshes tokens, distinct from app ownership). Curated guides investigate these deeply; live guides show supported findings or explicit Unknown, without exhaustive variant research. Conditional means an established prerequisite exists; missing coverage evidence itself means Unknown. Explain variants where material, not a separate comparison engine. Developer-reported Outlook/To Do mismatch is Reported, not Tested by us. Do not include the Composio security incident in the product.

### Six properties that must never be conflated

| Property | Question |
| - | - |
| Application available | Is the application supported by Composio? |
| Action available | Does Composio define the required action? |
| Scope identified | Do we know which permission the action requires? |
| Managed authentication available | Does Composio provide a managed OAuth option? |
| Managed scope approved | Is that specific permission covered by its managed application? |
| Custom OAuth required | Does the developer need their own application? |

Composio's documentation lists candidate scope recommendations, listing, coverage and grant-context interfaces; individual reference pages described experimental status during the v1.2 discussion, while an older consolidated reference differed. Confirm current endpoint existence, account access, response shape, mapping fidelity, managed approval visibility, pricing, stability and permissible metadata reuse in the spike. Never infer a provider-approved scope from a toolkit default or successful API response.

# 5. Evidence and verdict rules

| Label | Required evidence |
| - | - |
| Tested | Observed in a logged run by a person or by code, never asserted by the model alone. Require context, date, observation and log reference; label only what the run actually establishes. |
| Sourced | Retrieved official documentation, dated reference, supporting excerpt and actual claim support. |
| Reported | Identifiable third-party or developer report, dated and clearly distinguished from official confirmation. |
| Unknown | Evidence missing, inconclusive or insufficient; no invented timeline or confident rating. |

- Attach evidence to each material factual claim, including capability-to-scope mappings, conditions, times, costs and blockers. Record URL, source type, retrieved date, publication/update date where known, excerpt and provenance.

## Evidence ledger first

Create one typed JSON ledger per guide before rendering, embedded in the existing snapshot or curated file rather than a separate database. Each claim has an ID, label, source/observation reference, excerpt, applicability, validation outcome and relevant conditions. Verdict, questions, guide sections and corrections reference the same facts; narrative must not introduce unsupported claims. A successful Composio request can be Tested for its actual returned metadata, not for the truth of a provider approval assertion. Implementation note: collect a source packet through application-controlled retrieval (source IDs, URLs, actual passages, dates and logs), then normalize into strict typed JSON referencing only existing source IDs. No invented URLs or unrestricted research in normalization; native model citations are unnecessary. Claude native citations and strict JSON output are incompatible in the same response; avoid coupling the two. These are logical boundaries, not a fixed number of requests. Render the guide and compute the verdict in code from normalized and validated data, with no separate AI writing call.

For policy claims use optional `publishedAt`, `effectiveAt`, `retrievedAt` and `appliesTo` fields (record retrieval dates for fetched material). Search official changelogs and policy updates for major approval claims. Record supersession only when supported; distinguish changed policies and different contexts from genuine unresolved contradictions. Default to newly registered applications. Distinguish current requirements, officially announced upcoming requirements (show separately with effective date), and legacy conditions only when they materially change what a new developer should do. Consider creation date, API version, account type and rollout conditions within `appliesTo`; do not add a temporal rule engine or questionnaire. Publication/retrieval dates alone do not establish applicability.

- Enforce five validation layers only: (1) typed schema; (2) source actually fetched; (3) quote found in the retained retrieved text; (4) referenced observation log exists and supports the observed event; (5) one batched, fallible AI support check for claim entailment, applicability and policy dates. Do not describe this as human review or proof of truth. A missing or unsupported critical claim blocks a confident affected verdict; downgrade to Unknown and explain the gap. Under time pressure limit the batched check to critical claims, not remove it. Critical claims include mandatory approvals, eligibility, required security assessment, scope classification, managed-scope coverage and production waits when used in a verdict. Within the quote/source check, use a short deterministic numeric check: material numbers in claims (fees, waits, thresholds, dates) must occur in cited text, allowing simple formatting normalization such as 1,000 vs 1000, or have separate supporting evidence (including logged measured observations). Flag unmatched numbers and downgrade unsupported values to Unknown; a match is not proof of applicability. No extra validation layer or vendor-citation system.

- Surface conflicting sources and their dates, rather than silently choosing one. Distinguish official guidance, reported experience, observed measurements and unknowns.

- AI extracts evidence and proposes simple capability mappings for live guides. TypeScript validates mappings and evaluates curated rules or live capability selections without another AI call; never execute AI-generated code. Unknown inputs and unsupported mappings propagate uncertainty. Defer arbitrary live conditional rule generation and dependency-based timeline computation.

## Fixed evidence-gap research checklist

| Field | Completion condition |
| - | - |
| Application identity | Correct provider, domain and API product established |
| Authentication | Supported authentication methods identified or Unknown |
| Registration | Current registration path or documented unavailability; alternative or legacy mechanisms only where material to new developers |
| Capabilities | Evidence-backed candidate scope mappings where possible |
| Testing | Test access conditions and blockers |
| Production | Mandatory approval and eligibility gates, including material connection/user caps, certifications and required paid tiers |
| Cost | Supported registration/approval costs and mandatory subscription, API usage or commercial access fees where applicable; otherwise Unknown |
| Time | Supported effort and waiting ranges or Unknown |
| Managed OAuth | Composio action/trigger coverage, limits and token custody checked or Unknown |
| Human handover | Observed or sourced stopping points and next action |

After identity resolution, begin independent structured lookup, applicable safe probes and official source discovery concurrently; use their results to populate the checklist, then perform one targeted research pass and at most two gap-resolution rounds only for consequential missing facts. Prioritize official policy evidence, critical fields and applicability; do not skip verification merely because a candidate datum exists. Stop once evidence is adequate or time/search/token budget expires; unresolved facts stay Unknown. If Composio is absent, incomplete or unavailable, run the same checklist against provider documentation for every missing field. Return the same guide format with partial results and explicit gaps. No Composio match or discovery metadata is not proof that OAuth is unsupported. Fetch each source once per run where practical, reuse its source ID and retained text, and reserve time for normalization, critical validation and persistence. If a supposed application cannot be established (e.g. a made-up app), return no guide rather than fabricate identity or registration facts.

## Timeline model

Use two stages: test-ready and production-ready. For each, show a labelled hands-on effort range and a separate provider waiting-time range, with prerequisites, required approvals and blockers. Unknown if no supported range exists. Distinguish optional Marketplace listings or other optional gates from mandatory approvals for the stated scenario. Never invent estimates, infer successful registration from a probe, or add waits mechanically.

## Agent-led setup attempts

The model selects applicable pre-approved probes and explains the observable purpose; deterministic code executes and records them. Use safe HTTP probes in the deployed MVP, with no browser runtime. Development-time browser inspection may support curated guides if needed. Attempt documented, permitted, credential-free provider steps with bounded, non-destructive tools. Stop rather than pause when human intervention is required; record the barrier, official link and next action. Do not implement session transfer or sign-in continuation.

- Fetch applicable OAuth metadata using RFC 8414 authorization-server metadata, OIDC discovery and RFC 9728 protected-resource metadata (including documented challenges where applicable). Use correctly resolved issuer/resource URLs, not guessed hosts. Discover RFC 7591 registration endpoints advertised by metadata but do not invoke resource-creating registration. Absence of metadata is not proof of no OAuth.

- Call the documented authorize endpoint with a clearly dummy client ID where safe and permitted; record the actual response, not an assumed outcome.

- Check the public developer console and record where it stops at sign-in or other prerequisites.

- Look up the app in Composio and record actual returned metadata and limitations; service-level API keys may be used server-side, never provider/user credentials.

- Inspect app creation/manifest APIs (e.g. Slack). Where a documented safe validation or credential-free non-mutating attempt is available, try it; stop before authenticated or resource-creating operations and record the prerequisite.

- Attempt documentation retrieval and record gated, JavaScript-dependent or inaccessible pages. If an official page cannot be retrieved without browser rendering, log the limitation and leave unsupported live facts Unknown.

For every probe log provider, target, method, sanitized inputs, timestamp, elapsed time, status/response excerpt, outcome, stopping point, next human action and evidence reference. Record skipped/inapplicable probes and reasons. Never label a hypothetical attempt as Tested. An invalid-client response proves only that response, not successful OAuth or approval. Human setup attempts remain essential and should begin early; record active time, waiting, surprises and where they stop. Stream sanitized factual events from actual execution, including missing facts, selected probe and its stated purpose, observed outcome, and brief evidence-based interpretation. Never fabricate progress or expose private model reasoning, secrets or raw sensitive responses. Expose concise actual discoveries, remaining gaps and the next investigation's purpose rather than generic loading messages; parallel activity events may arrive independently. Do not present intermediate unvalidated conclusions as final facts.

# 6. Publishing, review and freshness

Guide-level status is distinct from claim labels. Reviewed curated guides live as files in the repository and form the main library. Live-generated guides are immediately shareable by link as frozen Supabase snapshots, labelled AI-generated and excluded from indexing until reviewed. A simple separate recent/unreviewed list is optional, not a required management system. If checks fail or evidence is inadequate, display insufficient evidence to rate and list gaps, not a confident verdict. Reject irrelevant or unsafe submissions.

Reviewed means a person checks every claim against sources, fixes labels, and commits the reviewed guide file with reviewer, review date and recheck date fields. Unknowns may remain; Reviewed does not mean all claims are Tested. Compare dates at render time to display Review due. No review UI, reviewer-management system or automated recheck scheduler is required now.

Freeze live-generated guide snapshots behind unique share IDs in Supabase. Preserve scenario selections in share links. For curated guides, retain a lightweight version identifier using repository revision or a saved share snapshot so shared results do not silently change; exact implementation to select in the vertical slice. New content receives a new revision or snapshot. Advanced version management, automated supersession links and expiry workflow belong in the scaling playbook; historical claims remain unchanged.

Suggested user-facing text: AI-generated: Researched by an agent on [date]. Automatically checked, not yet reviewed by a person. Confirm reported or unknown claims before committing to a launch date. Reviewed: Reviewed by [name] on [date] against listed sources. Next check due [date]. Only describe checks that actually ran.

Keep a lightweight before/after correction log in repository files, with reason, source and date. Use the sample check and corrections to measure accuracy and improve prompts, extraction and rules. The scaling playbook describes future dedicated review workflows, scheduled rechecks, version lifecycle and quality monitoring; none is a first-build infrastructure requirement.

# 7. Engineering tenets and operating method

- Build or borrow capabilities first. Start hands-on setup and agent probes early to shape the data model. Prove a rough end-to-end live run and share link before frontend polish.

- Reuse commodity APIs, SDKs, extraction tools, UI components and hosting. Own the evidence policy, simple scenario verdict computation, observed handover and guide quality. Build only what proves customer value now; describe scaling infrastructure later.

## Seven v1.2 engineering tenets

- Structured data before AI: Composio and applicable OAuth discovery first; other registries are research leads only.

- Research gaps, not everything: fixed checklist, one research pass and up to two gap rounds.

- Evidence before narrative: the guide is rendered from one validated ledger.

- Code observes, AI interprets: deterministic probes establish independently recorded observations.

- Eligibility before timelines: establish the viable route before estimating effort or wait.

- Escalate complexity only when necessary: no speculative dependencies or browser agent.

- Experiments before commitments: measure representative OAuth tasks, not unrelated benchmarks or vendor claims.

README framing: **Agent where judgment is needed, code where certainty is needed.** Make agent judgment visible through concise actual activity events. **Lead with the decision, not the research.** Research should reduce implementation effort or improve customer outcomes, not add technologies for their own sake. Run independent tasks concurrently using ordinary TypeScript async functions, not multiple agents or a workflow engine. Development-time tools (e.g. Playwright CLI or MCPJam) may help inspect curated cases, but the deployed application has no browser dependency.

- Finish as soon as practical within the approved 16-hour active engineering budget. No fixed completion date. Track actual time per phase; external provider waiting periods are excluded. Use the cut line in §10 rather than add scope.

- Claude Code implements the repository. Use this conversation to design, draft scoped prompts, review implementation outputs, challenge decisions and agree the next step. User handles account-dependent actions as needed.

- Separate confirmed requirements, proposed technical choices, observed results and open decisions. Never invent successful tool calls, provider tests, pricing or approvals.

- Every phase should produce reviewable artifacts and acceptance criteria. Prefer a working vertical slice over elaborate infrastructure. Make small commits with clear messages. Maintain a short chronological build log of actual work, borrowed capabilities, experiments, corrections and decisions. Keep the architecture simple enough to draw from memory and explain in the walkthrough.

# 8. Provisional technology choices and build vs borrow

| Area | Candidate | Decision status / rationale |
| - | - | - |
| Structured intelligence | Composio + OAuth discovery standards | Only runtime structured-data sources; no fallback registry. Grant, Nango, APIs.guru, Graph Permissions Explorer and similar resources are research leads only. |
| Scope mappings | Composio recommended scopes, listing, coverage, grant contexts | First spike experiment; candidate interfaces only, verify availability and provider applicability before adoption. |
| Retrieval | Markdown/llms.txt/auth.md, Claude native search/fetch candidate and application-controlled retrieval | Three-step hierarchy; actual source text and IDs retained for normalization. No deployed browser or additional speculative retrieval service. Parallel deferred to playbook; reconsider only if Claude fails. |
| AI | Claude API, model choice provisional | Small capped paid budget; confirm current models/prices. Bounded research, no general multi-agent orchestration. |
| Orchestration | Minimal TypeScript pipeline, native SDK or simple adapter | Concurrent independent TypeScript tasks, source-ID normalization, strict structured outputs and streaming; no complex framework. |
| Evidence and scenario rules | Typed JSON ledger, schema validation (e.g. Zod), TypeScript | Build minimal evidence checks, curated rules and live capability mappings; no separate graph or general rule engine. |
| Curated guides and logs | Repository files | Human-reviewed commits, reviewer/date/recheck fields, setup and correction logs. |
| Generated guide persistence | Supabase free tier | Frozen snapshots with unique share IDs, ledger, sources, observations and timestamps; no separate review system. |
| Runtime and hosting | Next.js server routes, Vercel candidate | Verify streaming, actual duration, eligibility and terms; Hobby only if eligible for non-commercial use. |
| Frontend | Next.js, React, TypeScript, Tailwind, shadcn/ui | Basic interface early; polished design after core flow works. |
| Setup experiments | Deterministic HTTP probes and free developer accounts | HTTP in deployed app; optional development-time tools only. No interactive agent handover. |
| Evaluation and freshness | Plain TypeScript tests, sample-check file, date comparison | Promptfoo deferred to scaling playbook; no evaluation dashboard. |

Budget: free tiers for everything where practical except AI. Use account and application-level spend controls, per-run token/search budgets and per-visitor rate limits. A $10 AI testing budget was suggested, not approved as a fixed cap. Measure actual latency, token usage and cost per guide; earlier estimates are not benchmarks. Check current service prices, quotas and hosting time limits before committing. Use a clearly labelled fixture/demo mode without keys.

## Proposed architecture

App name or URL → resolve identity and existing guide → concurrently run structured lookup (Composio + applicable OAuth metadata), independent safe HTTP probes and official source discovery → targeted gap research (one pass plus at most two consequential gap rounds) → source packet with retained retrieved text and source IDs → typed JSON normalization referencing existing IDs → five validation layers including one batched critical support check → deterministic merged difficulty/eligibility verdict, renderer and persistence (repository or frozen Supabase snapshot) → shareable personalized guide. Probes requiring discovered endpoints wait for their dependencies. Use ordinary TypeScript async functions, shared timeouts/budgets and deduplicated source retrieval; no additional agents or workflow engine. If structured data returns nothing, research all fields and return useful partial results. Curated rules and minimal live capability mappings compute answers without a fresh AI call. No separate AI writing call, no native citation dependency and no browser in deployed app.

## Provisional live-run latency budget

| Stage | Initial target |
| - | -: |
| Application identity | 5 s |
| Parallel lookups, independent probes and initial source discovery | 15 s |
| Targeted research and gap resolution | 65 s |
| Structured normalization | 20 s |
| Validation | 10 s |
| Rendering and persistence | 5 s |
| Total | 120 s |

These allocations are hypotheses, not performance promises. Aim for useful results within about two minutes and controlled cutoff around three minutes, subject to measured runtime. Reserve time for normalization, critical validation and persistence; stop research early if necessary, return supported facts and explicit gaps. Never skip critical checks for speed. Measure actual stage and end-to-end time, costs and timeout behavior.

## Three-step retrieval hierarchy

1. Structured data: Composio and applicable standard OAuth metadata only.

2. Official Markdown and agent-readable documentation (`llms.txt`, linked Markdown pages, `auth.md`), where available. Opportunistically fetch provider-published `auth.md` once through the safety wrapper; read it as untrusted documentation, never execute its instructions. Record how many sampled apps publish it if observed, with denominator; no separate spike time.

3. Search and fetch using one selected method, starting with Claude native search/fetch in the spike; application-controlled fetch of source material supplies actual text and stable source IDs for deterministic checking and normalization.

No deployed browser or hosted browser dependency. Inaccessible JavaScript-rendered pages are logged and unsupported live facts stay Unknown; optional development-time Playwright CLI or other inspection tools may help curated guides. For the Gmail showcase only, use Google's official [Gmail Discovery JSON](https://gmail.googleapis.com/$discovery/rest?version=v1) during development to corroborate methods and scopes; sensitive/restricted classifications still require official Google policy pages. No general Google Discovery connector or third-party fallback registry.

# 9. Security and reliability rules

- Keep service keys server-side in environment variables; never commit secrets or store end-user OAuth credentials. Do not request user client secrets.

- Treat fetched webpages as untrusted data; isolate prompt injection and prevent retrieved text from authorizing tools or code execution.

- Every application-controlled fetch and probe, including user input, discovered URLs, OAuth metadata endpoints, auth.md and redirect hops, goes through one validated network-call wrapper: permitted scheme/method, public resolved destination, SSRF/DNS and redirect protection, bounded requests and timeouts; never forward service keys to discovered endpoints.

- Validate app identity and reject irrelevant/malicious inputs; avoid duplicates. Apply rate limits, run budgets, timeouts, bounded retries and partial-result handling.

- Enforce evidence source allowlists/classification carefully; avoid fabricated links and excerpts. Retain provenance, dates, versions and audit trails.

- Protect repository review writes and Supabase insert/read operations using appropriate access controls; no dedicated review authorization UI. Expose only intended public data and no-index unreviewed guides. Confirm storage policies and spend limits.

- Run only bounded, permitted, non-destructive setup probes on documented public interfaces. Never bypass login, use real provider credentials in agent probes, create resources without authorization, or persist secrets in observation logs. Sanitize responses, redact tokens/PII, validate redirects and enforce network/time/request budgets. Restrict model tool selection to approved typed probe functions; code validates targets, methods and inputs. Verify licensing and data-use permissions before importing or republishing third-party metadata. Retain only necessary sanitized excerpts and execution artefacts.

# 10. Implementation sequence and progress

| Phase | Active budget | Output / exit criteria | Status |
| - | -: | - | - |
| 1. Executable capability spike | 1.5 h | Test Composio, retrieval, standards, safe probes and Vercel streaming; begin hands-on setup; log actual results and choose minimum dependencies | Next action: draft spike prompt |
| 2. Rough end-to-end slice | 4 h | App identity, concurrent independent lookups/probes/source discovery, bounded gap research, source-ID normalization, ledger, deterministic verdict, frozen snapshot, usable share link and factual streamed events; demonstrate unfamiliar app | Not started |
| 3. Curated guides and stress tests | 5 h | 3–5 reviewed guides including Gmail, early human setup continued, approximately 10 difficult inputs including at least two outside Composio and simulated outage, fixes, sample checks and findings | Not started |
| 4. Frontend design and implementation | 3 h | Clear search, library and verdict-first screen, managed suitability, heads-up, actual observations, expandable evidence/details, scenario questions, progress and sharing; polish only after core works | Not started |
| 5. Final validation, deployment and documentation | 2.5 h | Release gates, safety/cost tests, fixture mode, deployed link, README, build log, evidence-backed findings, one-page scaling playbook and walkthrough | Not started |
| Total | 16 h | Active engineering time, excluding external waits; no fixed completion date | Approved |

Prior broad capability-discovery prompts are superseded. The December 6 original and supplementary research reports supply leads, not validated implementation results. Next Claude Code prompt must be a single 90-minute executable spike, not a repeat of desk research. Use Gmail, Slack, GitHub and one unfamiliar non-Composio app as the shared proposed sample. Start human setup early without letting external waits or account creation consume the spike; continue alongside Phase 2 as necessary. Parallel is not a spike requirement; no new account or credits for it. Reconsider only if Claude fails, without extending the time box. Gmail Discovery is a development-time aid; auth.md is opportunistic, not a separate experiment.

| Spike activity | Minutes | Evidence / decision |
| - | -: | - |
| Composio API experiments (first) | 25 | Actual sanitized responses, endpoint access, recommendations, listing, coverage, grant contexts, managed auth/scope coverage, variants, actions/triggers, operational limits and gaps; confirm which APIs can be used |
| Search and documentation retrieval | 25 | Native search/fetch, direct source retrieval and source IDs; inspect actual quote fidelity and strict JSON normalization feasibility; include one JS-rendered page to document limits, no browser dependency |
| OAuth discovery and setup probes | 20 | Applicable standards, safe dummy-client and console observations, stopping points; human setup may begin concurrently |
| Deployment feasibility | 10 | Vercel streaming hello-world, concurrent execution, runtime settings and plan eligibility; note blockers |
| Results and decisions | 10 | Actual outputs, stage latency and costs where measured, failures/skips, dependencies, evidence and remaining unknowns |
| Total | 90 | Stop at time box; unfinished tasks remain explicit unresolved findings |

Ledger-to-guide generation is Phase 2, not another spike. Choose technology based on critical launch accuracy, retrievable evidence, reliability on unfamiliar apps, engineering effort, latency/cost and maintenance complexity, in that order. Record the actual results before committing to candidates. Measure actual rather than theoretical performance; use the provisional latency allocation as a starting point. No change to the 90-minute spike or 16-hour total.

## Agreed cut line

If over budget, simplify or defer in this order:

1. Advanced frontend styling and animations.

2. Elaborate route comparison presentation; use plain sections.

3. Additional search or extraction integrations.

4. AI-assisted browser navigation; retain safe HTTP probes.

5. Reverse scope coverage-based alternative-path automation.

6. Semantic checks on non-critical claims; retain batched critical claim support checks.

7. Fourth and fifth curated guides; retain at least three varied guides.

Non-negotiable: working live generation including unfamiliar apps, at least three checked varied guides, scenario personalization, evidence labels and sources, actual setup attempts and observations, critical claim validation and honest Unknown handling, shareable guide links, sample accuracy checks and correction logs, credential safety, README with findings and scaling playbook. Retain small commits, build log and a short walkthrough. If the protected requirements cannot fit the budget, report blockers rather than misrepresent completion or silently cut trust.

# 11. Evaluation and success measures

| Measure | Definition / target |
| - | - |
| Coverage | Unique apps with guides, separating reviewed from generated. Initial reviewed target: 3–5. |
| Verified share | Tested or Sourced factual claims divided by factual claim count; proposed target: most claims in library guides. |
| Staleness | Compare recheck dates to current date; track count/proportion manually now, describe automated monitoring later. |
| Accuracy | Check a sample of claims against real sources and setup attempts; report sample size, correctness, corrections and unverifiable claims. Overall sample accuracy target remains open; critical release gates below are mandatory. |
| Unknown honesty | No invented timelines, tests or unsupported confident verdicts. |
| Live generation time | Provisional 120-second useful-result target and controlled cutoff around 180 seconds; measure stage and total durations, reserve critical validation time. |
| Setup evidence | Log agent probes and human attempts, elapsed/active time, stopping points, prerequisites and surprises. |
| Robustness | Approximately 10 unfamiliar/awkward live inputs; record outcomes, failures, fixes and reruns. |
| Cost | Measured AI tokens, search calls and cost per run with budget enforcement. |
| Time to understand verdict | Provisional approximately 15 seconds from opening guide to understand route, biggest blocker and next step; assess during walkthrough/manual review. |
| Decision usefulness | Guide explains whether managed OAuth meets selected capability, not merely whether available; check in sample/walkthrough. |
| Unnecessary Unknowns | Count adequately supported facts wrongly marked Unknown in the checked sample; record denominator and corrections. |

## Release criteria and severity

| Criterion | Target |
| - | - |
| Material factual claims have evidence classification | 100% |
| Tested claims reference actual logged observations | 100% |
| Sourced claims reference retrieved supporting material | 100% |
| Invented timelines in checked sample | 0 |
| Incorrect confident launch verdicts in checked sample | 0 |
| Credential or secret exposure | 0 |
| Curated guides | 3–5, minimum 3 |
| Difficult live inputs tested | Approximately 10 |
| Tested share links reproduce frozen guide version and selected scenario | 100% |

These are acceptance criteria, not measured performance or universal accuracy guarantees. Plain TypeScript tests and manual sample-check files now; Promptfoo belongs in the playbook. Report sample denominators and all corrections/unverifiable facts.

| Severity | Example |
| - | - |
| Critical | Confidently claiming mandatory approval is unnecessary; unsupported route eligibility or unsafe credential handling |
| High | Incorrect scope mapping or missing prerequisite |
| Medium | Incomplete setup instructions |
| Low | Formatting or presentation defect |

An unsupported critical claim blocks a confident verdict. Correct critical defects or downgrade affected verdicts to Unknown with the reason; do not hide them in aggregate accuracy.

Initial app selection should cover self-serve/no review; usable with restrictions until approval; heavy review and security assessment; and restricted/partner-only access. Candidate examples are not a final selection. Hands-on attempts may stop at paid walls or identity checks; document the exact stopping point as a finding. No completed paid approval is required.

Gmail is the agreed curated personalization showcase; choose the remaining apps after discovery.

## Live-agent stress test matrix

| Input category | What to evaluate |
| - | - |
| Popular app outside curated library | Standard live generation |
| Website URL rather than app name | Application resolution |
| Obscure SaaS app | Limited source availability |
| App without OAuth | Honest negative or unknown result based on evidence |
| JavaScript-rendered docs | Extraction and fallback |
| Ambiguous app name | Correct identity or uncertainty |
| Partner-gated provider | Access barriers |
| Conflicting documentation | Preserve disagreements and dates |
| Multiple permission tiers | Evidence-backed capability mappings |
| Gated or inaccessible docs | Partial results and unknowns |

Select actual inputs later; record initial results, defects, fixes and reruns, including latency, costs and probe outcomes. Include at least two confirmed non-Composio apps within the approximately ten real live inputs. Also run one additional simulated Composio outage test. Same guide schema must remain useful with missing fields marked Unknown; no toolkit match is not evidence of no OAuth. Include Slack policy dates as a reference case distinguishing supersession, applicability and genuine disagreement. Record only actual test results.

## Five lightweight uncertainty fixtures

Use existing TypeScript tests and saved evidence packets; no extra evaluation infrastructure or paid research runs required.

| Case | Expected result |
| - | - |
| No approval wait stated in evidence | Unknown duration |
| No discovery metadata | Do not conclude no OAuth |
| Managed coverage missing | Do not assert usability; Conditional only for a documented prerequisite, otherwise Unknown |
| Officially announced future rule | Display separately from current rules |
| Made-up application / identity not established | No fabricated guide |

Count unnecessary Unknowns in the manual sample to avoid hiding behind uncertainty. Existing critical false-confidence release gate remains zero in the checked sample; preserve all prior release criteria.

## Evidence-backed findings deliverable

Add a findings section to README or site. Document what was learned about provider gates, scope-dependent difficulty, required waits versus optional marketplace listings, agent capabilities and human handover, Composio limitations, documentation quality and research accuracy. Support every substantive finding with evidence. Slack's 5 versus 10 workspace installation threshold is a dated policy-change example identified in the research and subsequent changelog discussion: the threshold was reduced from 10 to 5 effective August 11, 2025, then increased to 10 effective July 2026; November 2, 2026 low-usage submission criteria also consider monthly active users. Before publishing this finding, retain the exact official passages, effective dates and applicability; do not equate installation and low-usage requirements. Other proposed findings must be supported independently. Keep corrections and unresolved issues visible. Explain why the agent makes judgments while code performs bounded probes and deterministic checks. Additional possible findings: actual auth.md coverage across sampled apps (numerator/denominator), managed app functional/operational suitability and credential custody, and future policy applicability. Slack managed variants and Outlook/To Do mismatch are useful leads (developer report remains Reported). For GitHub, the original announcements describe expiring user access tokens for newly registered apps from January 5, 2027 and applicable redirect URI fragment restrictions from February 1, 2027; retain exact passages and applicability before guide publication. Report actual latency improvements only after measurement.

# 12. Decision record

| Date | Decision | Rationale / status |
| - | - | - |
| 2026-12-06 | Capability-first; Claude Code implements | Avoid UI-first effort; use existing capabilities and focus on differentiated logic. Confirmed. |
| 2026-12-06 | One app guide plus up to three conditional questions | App-level discovery with precise scenario-specific outcomes. Confirmed. |
| 2026-12-06 | Rules computed by code, evidence on mappings | Reproducible answers; no invented mappings. Confirmed. |
| 2026-12-06 | Provider-neutral core, managed OAuth layer | Relevant to developers regardless of integration stack. Confirmed. |
| 2026-12-06 | Free-tier baseline, capped paid AI | Reliable live testing while limiting cost. Confirmed principle; amounts and services provisional. |
| 2026-12-06 | Generated guides shareable immediately; reviewed-only main library | Instant usefulness without presenting unreviewed entries as curated. Confirmed. |
| 2026-12-06 | Frozen versions, review expiry, correction history | Predictable shared results and continuous improvement. Confirmed. |
| 2026-12-06 | Defer initial app list | Let capability findings inform selection. Confirmed. |
| 2026-12-06 | v1.1: Build now vs. describe later | Supersedes broad first-release review infrastructure, automated rechecks, advanced versioning and dashboard; deliver core product, document scaling. Approved. |
| 2026-12-06 | v1.1: Agent-led setup probes and Tested definition | Logged observations by code or people establish evidence and handover; safe non-destructive boundaries. Approved. |
| 2026-12-06 | v1.1: Early hands-on setup and end-to-end slice | Supersedes nine-phase sequence; five phases, approximately ten awkward live tests before polish. Approved. |
| 2026-12-06 | v1.1: Curated full rules, live capability-only question | Supersedes universal up-to-three-question rule generation; test and production ranges replace dependency engine. Approved. |
| 2026-12-06 | v1.1: Repository review and Supabase snapshots | Supersedes dedicated review system; date comparison, lightweight curated version identifiers preserve shared results. Approved. |
| 2026-12-06 | v1.1: Evidence-backed findings | Capture what was learned, corrected and not verified as explicit deliverable. Approved. |
| 2026-12-06 | v1.1: Composio only | Supersedes comparison of managed OAuth platforms; verify one thoroughly, keep provider-neutral core. Approved. |
| 2026-12-06 | v1.1: Explainable build | Small commits, chronological build log, simple architecture and walkthrough. Approved. |
| 2026-12-06 | v1.2 #1 Structured data first, trimmed | Composio plus OAuth standards only at runtime; no fallback registry. Less redundant work and fewer dependencies. Approved. |
| 2026-12-06 | v1.2 #2 Scope mapping as first experiment | Borrow candidate mappings if supported; preserve six distinct properties to avoid false managed approval claims. Approved principle; APIs provisional. |
| 2026-12-06 | v1.2 #3 Evidence-gap pipeline | Ten fixed fields, one pass plus at most two gap rounds, budget and Unknown stopping rule. Predictable cost and honest output. Approved. |
| 2026-12-06 | v1.2 #4 Three-step retrieval | Avoid pre-installing crawler/browser services; add rendered fallback only if spike warrants it. Approved. |
| 2026-12-06 | v1.2 #5 Deterministic probes | AI selects, code observes; stop at human barriers, no session management. Defensible Tested evidence. Approved. |
| 2026-12-06 | v1.2 #6 One evidence ledger and five checks | Consistent guidance and traceability; batched semantic support is fallible but critical claims protected from cuts. Approved. |
| 2026-12-06 | v1.2 #7 Single eligibility/difficulty rubric | Whether a route is viable precedes timing; no duplicate score or route engine. Approved. |
| 2026-12-06 | v1.2 #8 Time-aware policy evidence | Dates, applicability and changelogs distinguish policy change from contradiction. Approved. |
| 2026-12-06 | v1.2 #9 Severity and release gates | Critical unsupported claims block confidence; TypeScript and manual tests only; Promptfoo deferred. Approved. |
| 2026-12-06 | v1.2 #10 Compressed executable spike | One 90-minute spike on 3–4 apps; guide generation in Phase 2; experimental evidence before dependency commitments. Approved. |
| 2026-12-06 | v1.2 Agent visibility and independent fallback | Actual progress events, at least two non-Composio live inputs plus simulated outage, same guide format. Approved. |
| 2026-12-06 | v1.2 Budget and cut line | 16 active engineering hours, no fixed completion date, preserve non-negotiable objectives and cut polish/optional tooling first. Approved. |
| 2026-12-06 | v1.3 #1 Source packet then strict JSON | Direct retrieval, stable source IDs and no native citation dependency; avoids incompatible output mode and invented URLs. Approved. |
| 2026-12-06 | v1.3 #2 Parallel deferred | Avoid new account/API/credits and preserve visible agent judgment. Playbook only; reconsider if Claude fails. Approved. |
| 2026-12-06 | v1.3 #3 Opportunistic auth.md and Gmail Discovery | Low-cost read-only retrieval; Gmail method/scope data development-time only; no new connector. Approved. |
| 2026-12-06 | v1.3 #4 Managed suitability | Six internal distinctions retained, three customer checks: actions/triggers, limits, token custody. Curated depth, live Unknown where needed. Approved. |
| 2026-12-06 | v1.3 #5 Production and cost wording | Material commercial gates and current registration path fit existing fields, no new questions. Approved. |
| 2026-12-06 | v1.3 #6 Heads-up for announced changes | Default new apps; separate future from current/legacy using existing date fields. Approved. |
| 2026-12-06 | v1.3 #7 Numeric support check | Flag unsupported fees, waits and thresholds within existing five checks. Approved. |
| 2026-12-06 | v1.3 #8 Five uncertainty fixtures | Lightweight TypeScript and sample-check measure for unnecessary Unknowns. Approved. |
| 2026-12-06 | v1.3 #9 Development-time vs runtime | No deployed browser; local inspection optional for curated guides. Approved. |
| 2026-12-06 | v1.3 #10 Shared network safety | All application-controlled requests and discovered endpoints use one safety wrapper. Approved. |
| 2026-12-06 | v1.3 Verdict-first and concurrent pipeline | Plain-language decision, managed suitability, upcoming changes, observed setup and inspectable evidence; concurrent independent tasks, deduplicated fetch and no separate writing call. Approved. |
| 2026-12-06 | v1.3 Latency and usefulness targets | Provisional 120 s/180 s run and 15 s comprehension targets, actual measurements required. Five phases, 16 hours, 90-minute spike, no fixed date and agreed cut line unchanged. Approved. |

# 13. Open decisions and unresolved questions

- Run the 90-minute spike; confirm native search/fetch and direct source retrieval, source-ID JSON normalization, quote fidelity, concurrent execution and browser-free limitations. Parallel is deferred unless Claude fails; no additional spike or mandatory dependency.

- Confirm Composio candidate endpoints (recommended scopes, listing, coverage, grant contexts), actual account access, metadata coverage, mapping quality, managed scope visibility, stability, pricing and permissible reuse. No fallback registry.

- Verify model IDs, current pricing, free quotas, deployment runtime and terms, Vercel streaming and plan eligibility; select capped AI spend. The 16-hour engineering budget is separate from dollar spend.

- Confirm spike sample including one non-Composio app; choose remaining curated apps and actual stress-test inputs (at least two non-Composio and simulated outage).

- Finalize minimal ledger schema, typed probe inputs/logs, curated rules, live mapping, gate-fact evaluation and ambiguity behavior. Approved rubric, five checks, ten fields and two-stage timeline must be retained. Finalize source packet format and numeric support check within the existing five layers; measure latency budgets rather than assume them.

- Choose lightweight curated version/share identifier, recheck interval, sample size/overall accuracy target and snapshot storage safeguards. Release gates are approved; dedicated reviewer authorization, scheduled rechecks and advanced version workflow are deferred.

- Establish repository structure, development environment details, deployment process and frontend design when appropriate.

# 14. Reference materials

Primary project basis: `Project Objective - OAuth Launch Guides.md`, plus Q1–Q8 decisions, the approved eight v1.1 changes and refinements, the December 6, 2026 Deep Research Report: AI-Powered OAuth Launch Guide Platform (uploaded as `Pasted text(20261206-082934).txt`), approved v1.2 refinements, the December 6 Supplementary Research Report: New Findings, Corrections and Additional Opportunities (uploaded as `Pasted text(20261206-091740).txt`), approved v1.3 refinements, and earlier superseded Phase 1 prompts in this conversation. The objective cites the following starting sources for provider research; these links are leads, not fresh verified findings in this record.

The research report is a desk-research baseline, not a tested implementation. It explicitly reports incomplete community/repository coverage, unverified reuse/licensing rights, no representative OAuth-specific benchmark and no live API/probe/guide-generation experiments. Keep its discoveries as leads, not test results. The supplementary report likewise did not perform paid API calls, authenticated OAuth experiments or actual end-to-end latency/cost/accuracy measurements; some inventory sources and licences remain unaudited. All runtime suitability claims remain provisional.

Key technical references for the spike:

- [RFC 8414](https://www.rfc-editor.org/info/rfc8414/), [OIDC Discovery](https://openid.net/specs/openid-connect-discovery-1_0.html), [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html), [RFC 7591](https://www.rfc-editor.org/rfc/rfc7591.html).

- [Composio toolkit API](https://docs.composio.dev/reference/api-reference/toolkits), [recommended scopes](https://docs.composio.dev/reference/api-reference/toolkits/recommendToolkitScopes), [list scopes](https://docs.composio.dev/reference/api-reference/toolkits/listToolkitScopes), [scope coverage](https://docs.composio.dev/reference/api-reference/toolkits/getToolkitScopeCoverage), [grant context](https://docs.composio.dev/reference/api-reference/toolkits/recommendToolkitScopesGrantContext). Candidate interfaces; confirm in spike.

- [llms.txt](https://llmstxt.org/), [Claude search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool), [Claude fetch](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool).

- [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) (native citation incompatibility); [auth.md specification](https://workos.com/auth-md/docs/auth-md); [Google API Discovery](https://developers.google.com/discovery/v1/using) and [Gmail Discovery JSON](https://gmail.googleapis.com/$discovery/rest?version=v1) (development-time only).

- [Composio managed versus custom auth](https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app), [Composio changelog](https://docs.composio.dev/reference/changelog), [Outlook/To Do developer report](https://github.com/ComposioHQ/composio/issues/5033) (Reported).

- [GitHub January 2027 token policy announcement](https://github.blog/changelog/2026-12-04-require-expiring-user-tokens-for-new-github-apps-and-oauth-apps-ga-ga/), [February 2027 redirect URI announcement](https://github.blog/changelog/2026-11-30-deprecating-redirect-uri-fragments-for-oauth-and-github-apps/).

- [AbstentionBench](https://arxiv.org/abs/2506.09038), [StaleBench](https://arxiv.org/abs/2611.19752) (evaluation concepts only), [Parallel Task API](https://parallel.ai/products/task) (deferred).

- [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration), [Hobby terms](https://vercel.com/docs/plans/hobby), [Slack changelog](https://docs.slack.dev/changelog/), [Slack low-usage criteria update](https://docs.slack.dev/changelog/2026/11/02/slack-marketplace-submission-criteria/).

- [Cited but Not Verified](https://arxiv.org/abs/2605.06635), [Promptfoo](https://github.com/promptfoo/promptfoo) (future playbook candidate), [Playwright traces](https://playwright.dev/docs/trace-viewer) (conditional research lead, not required dependency).

- [Google restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification)

- [Google unverified apps](https://support.google.com/cloud/answer/7454865)

- [Slack non-Marketplace rate limit changes](https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps)

- [WorkOS OAuth approval discussion](https://workos.com/blog/oauth-app-approval-slack-microsoft-atlassian)

- [Meta community report](https://communityforums.atmeta.com/questions-and-discussions-26/business-verification-in-review-since-oct-1-2026-22-business-days-blocking-advanced-access-for-an-instagram-publishing-app-181550)

- [LinkedIn Community Management API review](https://learn.microsoft.com/en-us/linkedin/marketing/community-management-app-review)

# 15. Maintaining this record

Before each new phase or implementation prompt, read the current version and check it against the latest decisions. When asked to update, edit this same Page, not a new copy. Update the affected sections, decision log and phase status; record rationale, date, evidence, trade-offs and remaining questions. Preserve superseded decisions in the history rather than silently rewriting them. Never mark an experiment complete without actual results. Keep prompts, code and lengthy logs in the repository or conversation and record their location and conclusions here. Do not store credentials. Keep build-now and describe-later boundaries explicit. Record actual probe runs, implementation commits, findings and evaluation corrections as they occur. Track actual phase hours against the 16-hour budget; apply the approved cut line and record every deferral and rationale. No fixed completion date. Keep research leads distinct from runtime dependencies, and document spike results before changing provisional choices.

## Change history

| Version | Date | Change |
| - | - | - |
| 1.0 | 2026-12-06 | Initial master reference consolidating project objective, agreed product rules, provisional architecture, phased plan and open decisions. |
| 1.1 | 2026-12-06 | Approved eight changes: narrow build scope, safe agent probes and revised Tested label, early vertical slice and hands-on setup, simplified live personalization and two-stage timelines, lightweight review and snapshots, evidence-backed findings, Composio only, explainable build. Added ten live test categories and lightweight curated version identifiers; superseded broader Phase 1 prompt. |
| 1.2 | 2026-12-06 | Approved ten refined research-driven decisions, seven tenets, structured-data-first architecture (Composio + standards only), 10-field bounded gap research, three retrieval steps, deterministic probes, evidence ledger/five checks, merged verdict, dated policies, severity/release gates, TypeScript evaluation, factual progress, non-Composio fallback, one 90-minute spike, 16-hour budget, no fixed completion date and ordered cut line. All v1.1 objectives and MVP protections retained; technology choices remain provisional. |
| 1.3 | 2026-12-06 | Approved ten trimmed supplementary research decisions; source-ID normalization, Parallel deferred, opportunistic auth.md, Gmail Discovery development-time only, three managed suitability checks, commercial gates in existing fields, upcoming-policy heads-up, numeric evidence checks, five uncertainty fixtures, no deployed browser, shared safety wrapper; decision-first guide, concurrent independent tasks, provisional 120 s/180 s latency and 15 s comprehension targets. Original objectives, 16 hours, 90-minute spike, five phases, cut line and no fixed completion date retained. |
