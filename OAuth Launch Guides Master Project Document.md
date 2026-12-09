**Repository Edition v1.4.1 | 7 December 2026 | Active working reference**

This is the single source of truth for OAuth Launch Guides: objectives, requirements, decisions, rationale, engineering rules, milestones and open questions. Version 1.4.1 retains v1.4's focus on useful and accurate launch decisions, prominent managed OAuth guidance and an intuitive customer experience throughout the remaining build. It retains the existing engine, five validation layers, six-category verdict and five-phase delivery sequence. The Implementation Knowledge Base v0.6 consolidates six competitor investigations; use it as a toolbox for actual problems, not a mandatory implementation backlog. Current stage: Phase 2A and 2B/C reported implemented; one known conditional-requirement correction remains unconfirmed; Phase 2D is next. The final targeted review adds four narrow refinements: canonical curated-guide reuse, opportunistic official specification retrieval, honest timeline presentation and scenario-based gate regression. No new phase or architecture.

# 1. Product objective and customer

Enable any developer to determine within a few minutes what it takes to get their OAuth app live with a given provider, with enough confidence to plan a launch. The problem is not the OAuth handshake itself; it is unpredictable provider-controlled registration, verification, permissions, distribution, approval, security assessment and waiting periods. The outcome is an actionable decision, not a research report: what the developer can do today, what prevents production, who needs to act, when a requirement applies and the next practical action.

Primary customer: a developer or small team building an AI agent that acts in users' applications. Secondary customer: a founder or product lead planning a launch. The product answers what can ship, when, what can block it, and what to do next, rather than teaching OAuth fundamentals.

# 2. Goals and rationale

| ID | Goal | Why it matters |
| - | - | - |
| G1 | Useful launch decision: managed versus own app, testing and production, biggest blocker, approval owner, applicable condition and next action | Developers need a decision they can act on, not a tutorial or a bare Unknown. |
| G2 | Intuitive verdict-first experience, with evidence one click away | A developer should understand the route, blocker and next step in approximately 15 seconds. |
| G3 | Differentiated managed OAuth guidance, including actual capability coverage, limitations and credential custody | Developers need to know whether they can avoid registering and getting their own app approved. |
| G4 | Trustworthy factual guidance, actual setup observations and honest uncertainty | Incorrect gates, unsupported timelines or fabricated setup results can derail a launch. |
| G5 | Scalable research for unfamiliar applications; three differentiated reviewed guides: Gmail, GitHub and Slack | Demonstrate variation and repeatability without provider-specific engineering. |
| G6 | Efficient delivery: preserve working components, borrow only when useful, deliver shareable guides, README, findings and walkthrough | Focus remaining work on customer outcomes and the path to 100 apps. |

# 3. Scope and deliverables

## Build now

- Working app search and curated library of three reviewed guides (Gmail, GitHub and Slack); live generation from application name or website, including unfamiliar apps outside Composio; factual streaming activity, verdict-first guide pages and share links. Fourth/fifth guides are optional only, not planned remaining work.

- Real credential-free agent setup attempts and early human hands-on setup, with observation logs.

- Curated scenario questions and simpler live capability personalization; merged eligibility/difficulty verdict; test-ready and production-ready effort and wait ranges; one evidence ledger with claim-level labels and five validation layers. Present a single plain-language decision, managed suitability, material upcoming policy changes and actual setup observations; expose detailed requirements and evidence on demand. Show who must approve and the condition that triggers the requirement. For consequential uncertainty, state what is known, what is not established and a practical next action.

- The Composio managed OAuth integration is implemented and stays disabled: managed OAuth assessment is not enabled in the current release, and provider-independent research works without it. Standard OAuth discovery, bounded gap research, repository-based review and corrections, frozen shared guide snapshots and a date-based review-due indicator.

- Existing automated tests, targeted regression checks for actual defects, approximately 10 difficult live runs and three human-reviewed guides; record failures, fixes, sample findings and real setup attempts. Frontend polish follows a working vertical slice. No separate delta-assessment report, independent line-by-line repository audit or new evaluation framework.

## Describe later in the one-page scaling playbook

How to grow to 100 apps: dedicated review workflow and reviewer authorization, scheduled rechecks, advanced version management and expiry policies, automated monitoring/dashboard, additional managed platforms, richer live scenario rules and timeline dependencies. Retain these as future directions, not first-build acceptance criteria. Also describe Promptfoo or equivalent evaluation tools, additional metadata sources and more sophisticated automation if needed. No runtime fallback registry, general-purpose multi-agent system, knowledge graph, custom rules engine, self-hosted crawler or interactive browser handover in the MVP. Defer Parallel (reconsider only if Claude search/fetch fails), programmatic tool calling, additional registries/Context7, general rule engines (GoRules/OPA), DeerFlow/archived LangChain research framework, WebMCP/Kitesurf/hosted browsers, Corsair runtime, citation/date-extraction frameworks, signed receipts and full abstention/staleness benchmark integrations; borrow concepts only, not new MVP dependencies.

**Out of scope:** 100 guides in the first release; general chat assistant; registering or getting apps approved on behalf of users; storing OAuth client secrets, tokens or user credentials; completed provider approvals; elaborate production infrastructure. Record additional exclusions and reasons as scope evolves.

**Deliverables:** working website (search, library, live generation, shareable guide pages); three checked guides (Gmail, GitHub, Slack) across distinct launch barriers; agent probe and human setup logs; sample verification and before/after correction log; evidence-backed findings in README or site; one-page `SCALING_PLAYBOOK.md`; source code and clear small commits; `README.md` with setup, key decisions, architecture, limits and findings; chronological `BUILD_LOG.md`; short walkthrough and deployable link.

# 4. Product experience and guide contract

An application is the unit of search, library coverage and canonical guide identity. The user searches by app name or website. Resolve equivalent application names and verified website aliases to the canonical reviewed guide before initiating live research. Use a small set of known aliases in the existing resolver; when a matching reviewed guide is available, load it and preserve applicable scenario selection without a paid research run. Missing guides trigger research. Do not merge materially different products or authentication mechanisms: Gmail API and Google Gmail may identify Gmail, but Google or Google Workspace alone is ambiguous; GitHub Apps and OAuth Apps are distinct. Default to newly registered applications; explain assumptions. When choices are unanswered, lead with the supported range and fastest evidenced route, including caveats, then display questions only when answers materially alter the result. When a capability is selected, lead with one plain-language verdict sentence for that scenario. Ambiguous product names prompt a concise disambiguation choice using supported candidates. If identity cannot be established, do not fabricate a guide; explain lookup or retrieval failure accurately. An established product with incomplete documentation can receive a useful partial guide.

Every guide must answer: difficulty; hands-on effort versus provider waiting time, each for test readiness and production readiness; prerequisites (such as privacy policy, domain, company documents, video or paid plan); mandatory and optional approval gates, blockers and remedies; where to start and ordered steps; each step's agent/human owner, supported by observed stopping points where possible; what is known, how it is known and what remains uncertain. Explain whether a Composio managed app can work now and when the developer may need their own. Do not imply an untested route is guaranteed. Keep approval ownership separate from execution ownership. Preserve conditional triggers, mandatory and optional paths, and operational or eligibility restrictions without another rules engine.

## Verdict-first customer experience

Lead with the decision, not the research. Make every material assertion inspectable without forcing the developer to inspect it. The opening screen is the primary product differentiator. Within approximately 15 seconds of opening a guide, a developer should be able to understand the viable route, biggest blocker and next step (provisional walkthrough target, not measured).

1. Show the app, selected capability or supported range, visible Reviewed or AI-generated status and one concise evidence-backed verdict sentence, for example: 'You can test now. Public launch requires approval for the selected permissions.' Include the biggest blocker, essential testing/production timing and next action. Show 'Who has to say yes?' and when each relevant gate applies, using the actual applicable provider, customer administrator or other owner; distinguish ordinary end-user authorization from formal review. Keep the screen concise and derive everything from the existing validated ledger. Preserve known hands-on effort and known external wait independently in the opening verdict. Never turn an unknown required duration into zero, None, Instant or a closed launch total.

2. **Can Composio's managed app do this today?** Give this differentiator prominent first-screen placement. Show three plain checks: actions and triggers covered for the requested capability, operational limits, and who holds the tokens. Do not equate toolkit availability with scope approval or production suitability. Clearly explain unavailable or Unknown assessments, including any integration usage restriction.

3. **Heads-up before your launch:** show only relevant officially announced changes separately from currently effective requirements, with effective date and practical next action. Omit the box when no applicable announcement is established; do not claim that none exists without evidence.

4. **We tried it:** actual measured active minutes or elapsed probe time, exact observed stopping point and human next action. Distinguish human from code observations, hands-on time from provider waiting, and unattempted steps from attempts. Never imply setup succeeded or fabricate measurements.

5. **Evidence behind each line:** compact inspectable claim-level evidence and supporting passages on click. Keep scopes, internal verdict classes, full route comparisons, detailed test/production ranges, ordered setup steps, evidence labels and execution logs accessible through expandable details, not cluttering the opening screen.

Render from the existing ledger and scenario rules; no separate feature engine, extra AI writing call or additional scenario questions. Never end on a bare Unknown: show the supported facts or route, the unresolved question and the next practical action. Do not infer that a provider never publishes a requirement merely because our sources did not establish it, or suggest an unsupported planning timeline. Preserve known testing availability when production is unclear, and retain a known applicable approval gate even when its duration is Unknown.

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

In expandable details, display managed OAuth, own app for testing, and own app for production as applicable using existing managed-layer and two-stage timeline data. No standalone route-planning engine or extra score. Each route has the verdict, prerequisites, effort, provider waiting time, blocker and next action. A route can be self-service but laborious. Missing critical evidence must prevent a confident verdict. If the input is incomplete, show supported alternatives or Unknown rather than assuming eligibility. Use the existing gate facts to distinguish always required for the stated route, conditional (only if the documented condition applies) and optional. A missing condition is not Always. Optional marketplace listing does not contribute to required launch wait unless evidence makes it necessary for the chosen distribution or scale. Customer-admin approval, ordinary end-user authorization, partner eligibility, usage limits and provider review have distinct consequences. Only add a field if the current ledger cannot express the required distinction; no new approval engine.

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

The core guide is provider-independent. Managed platform options form a prominent first-screen section, not a dependency of the provider-independent core. A managed OAuth app is registered by an integration platform, which may allow developers to inherit its approved scope and avoid their own registration. Research actual capabilities, approved permissions, distribution constraints, shared rate limits, branding, custom scope limits, quotas and migration/reconnection implications. Do not infer universal approval, unlimited access or production suitability from managed availability. Composio is the only managed platform evaluated in the first build. Verify its actual managed availability, actions, triggers, scopes and limitations with API metadata, documentation and logged probes as applicable. Name other platforms only as not checked; do not claim Composio is best or infer comparative superiority. Additional platform evaluation belongs in the scaling playbook. Retain the six internal distinctions below word for word. For customers, answer one question using three checks: actions and triggers covered through the specific managed app variant (authentication alone is insufficient), operational limits (rate limits, polling, quotas and account restrictions), and credential custody (who stores and refreshes tokens, distinct from app ownership). Curated guides investigate these deeply; live guides show supported findings or explicit Unknown, without exhaustive variant research. Conditional means an established prerequisite exists; missing coverage evidence itself means Unknown. Explain variants where material, not a separate comparison engine. Developer-reported Outlook/To Do mismatch is Reported, not Tested by us. Do not include the Composio security incident in the product.

### Six properties that must never be conflated

| Property | Question |
| - | - |
| Application available | Is the application supported by Composio? |
| Action available | Does Composio define the required action? |
| Scope identified | Do we know which permission the action requires? |
| Managed authentication available | Does Composio provide a managed OAuth option? |
| Managed scope approved | Is that specific permission covered by its managed application? |
| Custom OAuth required | Does the developer need their own application? |

Phase 1 tested Composio API capabilities, actions, triggers and scope metadata according to the execution report. The integration is implemented and stays disabled: Composio's terms restrict derivative use of its contents and data gathering, no permission has been obtained, and the managed OAuth assessment is not enabled in the current release (user decision 2026-12-09). The guides state that the managed assessment is not available, continue own-app guidance and disclose the managed objective as incomplete at release. Use only authorized data and functionality and respect actual service terms. Never infer a provider-approved scope from a toolkit default or successful API response.

# 5. Evidence and verdict rules

| Label | Required evidence |
| - | - |
| Tested | Observed in a logged run by a person or by code, never asserted by the model alone. Require context, date, observation and log reference; label only what the run actually establishes. |
| Sourced | Retrieved official documentation, dated reference, supporting excerpt and actual claim support. |
| Reported | Identifiable third-party or developer report, dated and clearly distinguished from official confirmation. |
| Unknown | Evidence missing, inconclusive or insufficient; no invented timeline or confident rating. |

- Attach evidence to each material factual claim, including capability-to-scope mappings, conditions, times, costs and blockers. Record URL, source type, retrieved date, publication/update date where known, excerpt and provenance.

## Evidence ledger first

Create one typed JSON ledger per guide before rendering, embedded in the existing snapshot or curated file rather than a separate database. Each claim has an ID, label, source/observation reference, excerpt, applicability, validation outcome and relevant conditions. Verdict, questions, guide sections and corrections reference the same facts; narrative must not introduce unsupported claims. A successful Composio request can be Tested for its actual returned metadata, not for the truth of a provider approval assertion. Implementation note: collect a source packet through application-controlled retrieval (source IDs, URLs, actual passages, dates and logs), then normalize into strict typed JSON referencing only existing source IDs. No invented URLs or unrestricted research in normalization; native model citations are unnecessary. Claude native citations and strict JSON output are incompatible in the same response; avoid coupling the two. These are logical boundaries, not a fixed number of requests. Render the guide and compute the verdict in code from normalized and validated data, with no separate AI writing call. Retain the existing source-ID and quote-validation implementation. Span-ID grounding from the knowledge base is a possible simplification, not a required migration; reconsider only if actual failures or unnecessary Unknowns justify it.

For policy claims use optional `publishedAt`, `effectiveAt`, `retrievedAt` and `appliesTo` fields (record retrieval dates for fetched material). Search official changelogs and policy updates for major approval claims. Record supersession only when supported; distinguish changed policies and different contexts from genuine unresolved contradictions. Default to newly registered applications. Distinguish current requirements, officially announced upcoming requirements (show separately with effective date), and legacy conditions only when they materially change what a new developer should do. Consider creation date, API version, account type and rollout conditions within `appliesTo`; do not add a temporal rule engine or questionnaire. Publication/retrieval dates alone do not establish applicability.

- Enforce five validation layers only: (1) typed schema; (2) source actually fetched; (3) quote found in the retained retrieved text; (4) referenced observation log exists and supports the observed event; (5) one batched, fallible AI support check for claim entailment, applicability and policy dates. Do not describe this as human review or proof of truth. A missing or unsupported critical claim blocks a confident affected verdict; downgrade to Unknown and explain the gap. Under time pressure limit the batched check to critical claims, not remove it. Critical claims include mandatory approvals, eligibility, required security assessment, scope classification, managed-scope coverage and production waits when used in a verdict. Within the quote/source check, use a short deterministic numeric check: material numbers in claims (fees, waits, thresholds, dates) must occur in cited text, allowing simple formatting normalization such as 1,000 vs 1000, or have separate supporting evidence (including logged measured observations). Flag unmatched numbers and downgrade unsupported values to Unknown; a match is not proof of applicability. No extra validation layer or vendor-citation system. Correct the reported may-versus-must false pass now: semantic support must preserve required, conditional, recommended and optional wording, actual scenario and trigger. Exact matching text or numbers cannot establish a stronger obligation than the source. Use a small scenario-based regression in the existing test suite against actual support, gate applicability, verdict and timing logic, not an ordinal obligation-strength classifier. Cover both directions: may request documents is not an unconditional must; an explicitly applicable mandatory gate remains mandatory; testing exception versus applicable public production; required marketplace review for the selected marketplace route versus genuinely optional listing on another route; required approval with Unknown duration. Verify final output after downgrades. Use existing recorded responses where useful for deterministic tests, not as proof of model behavior. No additional paid evaluation program or standalone classifier.

- Surface conflicting sources and their dates, rather than silently choosing one. Distinguish official guidance, reported experience, observed measurements and unknowns.

- AI extracts evidence and proposes simple capability mappings for live guides. TypeScript validates mappings and evaluates curated rules or live capability selections without another AI call; never execute AI-generated code. Unknown inputs and unsupported mappings propagate uncertainty. Defer arbitrary live conditional rule generation and dependency-based timeline computation. After downgrades or corrected applicability, recompute affected route, timeline, blocker, instructions and explanation from the same final ledger; do not carry forward unsupported conclusions.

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

Use two stages: test-ready and production-ready. For each, show a labelled hands-on effort range and a separate provider waiting-time range, with prerequisites, required approvals and blockers. Unknown if no supported range exists. Distinguish optional Marketplace listings or other optional gates from mandatory approvals for the stated scenario. Never invent estimates, infer successful registration from a probe, or add waits mechanically. Keep application deadlines, usage caps, eligibility thresholds and token expiry separate from actual waiting duration. Distinguish stage-specific provider or customer-admin wait from active effort; do not imply a review duration from a deadline or partial review stage. Across verdict, guide summary, library card and shared guide, render the known components independently: for example, 2 hours of work plus unknown external wait, or effort unknown plus a supported 5–10-day review. Never treat missing or unknown required duration as zero, None, Instant or a closed total. State no external wait only when adequate applicable evidence establishes it; even then, developer effort may remain substantial. No unsupported numerical total. A dashed open-ended timeline indicator is an optional Phase 4 presentation choice if it improves comprehension without significant effort.

## Agent-led setup attempts

The model selects applicable pre-approved probes and explains the observable purpose; deterministic code executes and records them. Use safe HTTP probes in the deployed MVP, with no browser runtime. Development-time browser inspection may support curated guides if needed. Attempt documented, permitted, credential-free provider steps with bounded, non-destructive tools. Stop rather than pause when human intervention is required; record the barrier, official link and next action. Do not implement session transfer or sign-in continuation.

- Fetch applicable OAuth metadata using RFC 8414 authorization-server metadata, OIDC discovery and RFC 9728 protected-resource metadata (including documented challenges where applicable). Use correctly resolved issuer/resource URLs, not guessed hosts. Discover RFC 7591 registration endpoints advertised by metadata but do not invoke resource-creating registration. Absence of metadata is not proof of no OAuth.

- Call the documented authorize endpoint with a clearly dummy client ID where safe and permitted; record the actual response, not an assumed outcome.

- Check the public developer console and record where it stops at sign-in or other prerequisites.

- Look up the app in Composio and record actual returned metadata and limitations; service-level API keys may be used server-side, never provider/user credentials.

- Inspect app creation/manifest APIs (e.g. Slack). Where a documented safe validation or credential-free non-mutating attempt is available, try it; stop before authenticated or resource-creating operations and record the prerequisite.

- Attempt documentation retrieval and record gated, JavaScript-dependent or inaccessible pages. When an official page is inaccessible or truncated, opportunistically follow an applicable official specification or documentation source repository through the existing bounded safe retrieval process (§8). If evidence remains unavailable, log the limitation and leave unsupported live facts Unknown.

For every probe log provider, target, method, sanitized inputs, timestamp, elapsed time, status/response excerpt, outcome, stopping point, next human action and evidence reference. Record skipped/inapplicable probes and reasons. Never label a hypothetical attempt as Tested. An invalid-client response proves only that response, not successful OAuth or approval. Human setup attempts remain essential and should begin early; record active time, waiting, surprises and where they stop. Stream sanitized factual events from actual execution, including missing facts, selected probe and its stated purpose, observed outcome, and brief evidence-based interpretation. Never fabricate progress or expose private model reasoning, secrets or raw sensitive responses. Expose concise actual discoveries, remaining gaps and the next investigation's purpose rather than generic loading messages; parallel activity events may arrive independently. Do not present intermediate unvalidated conclusions as final facts. Reuse the existing Gmail record without inventing timing or later steps. For remaining human attempts, record actual flow, scope, owner, completed/failed/not-attempted steps and cleanup as applicable; a configuration observation is not a completed OAuth flow. Competitor observations are Reported, never our Tested evidence.

# 6. Publishing, review and freshness

Guide-level status is distinct from claim labels. Reviewed curated guides live as files in the repository and form the main library. Established live-generated guides are shareable by link as frozen Supabase snapshots, labelled AI-generated and excluded from indexing until reviewed. A separate recent/unreviewed list is optional. A real established application with inadequate evidence may receive an actionable partial guide, not a confident unsupported verdict. Ask for disambiguation when identity is ambiguous; distinguish unreachable documentation from nonexistence. Do not persist a fabricated product guide or publish synthetic fixture data. Enforce identity, provenance and reviewed-only publication server-side, using existing logic and Phase 2D persistence rather than a new subsystem.

Reviewed means a person checks every claim against sources, fixes labels, and commits the reviewed guide file with reviewer, review date and recheck date fields. Unknowns may remain; Reviewed does not mean all claims are Tested. Compare dates at render time to display Review due. No review UI, reviewer-management system or automated recheck scheduler is required now.

Freeze live-generated guide snapshots behind unique share IDs in Supabase. Preserve scenario selections in share links. For curated guides, retain a lightweight version identifier using repository revision or a saved share snapshot so shared results do not silently change; exact implementation to select in the vertical slice. New content receives a new revision or snapshot. Advanced version management, automated supersession links and expiry workflow belong in the scaling playbook; historical claims remain unchanged.

Suggested user-facing text: AI-generated: Researched by an agent on [date]. Automatically checked, not yet reviewed by a person. Confirm reported or unknown claims before committing to a launch date. Reviewed: Reviewed by [name] on [date] against listed sources. Next check due [date]. Only describe checks that actually ran.

Keep a lightweight before/after correction log in repository files, with reason, source and date. Use the sample check and corrections to measure accuracy and improve prompts, extraction and rules. The scaling playbook describes future dedicated review workflows, scheduled rechecks, version lifecycle and quality monitoring; none is a first-build infrastructure requirement.

# 7. Engineering tenets and operating method

- Build or borrow capabilities first. Start hands-on setup and agent probes early to shape the data model. Prove a rough end-to-end live run and share link before frontend polish.

- Reuse commodity APIs, SDKs, extraction tools, UI components and hosting. Own the evidence policy, simple scenario verdict computation, observed handover and guide quality. Build only what proves customer value now; describe scaling infrastructure later. Preserve implemented code where it works. Use the Implementation Knowledge Base v0.6 selectively for exact code, research leads and regression cases when solving actual issues. No separate repository delta-assessment report, mandatory migration, broad verification project or additional competitor investigation.

## Seven engineering tenets (retained from v1.2)

- Structured data before AI: Composio and applicable OAuth discovery first; other registries are research leads only.

- Research gaps, not everything: fixed checklist, one research pass and up to two gap rounds.

- Evidence before narrative: the guide is rendered from one validated ledger.

- Code observes, AI interprets: deterministic probes establish independently recorded observations.

- Eligibility before timelines: establish the viable route before estimating effort or wait.

- Escalate complexity only when necessary: no speculative dependencies or browser agent.

- Experiments before commitments: measure representative OAuth tasks, not unrelated benchmarks or vendor claims.

README framing: **Agent where judgment is needed, code where certainty is needed.** Make agent judgment visible through concise actual activity events. **Lead with the decision, not the research.** Research should reduce implementation effort or improve customer outcomes, not add technologies for their own sake. Run independent tasks concurrently using ordinary TypeScript async functions, not multiple agents or a workflow engine. Development-time tools (e.g. Playwright CLI or MCPJam) may help inspect curated cases, but the deployed application has no browser dependency.

- Finish as soon as practical. Use the cut line in §10 rather than add scope.

- Claude Code implements the repository. Use this conversation to design, draft scoped prompts, review implementation outputs, challenge decisions and agree the next step. User handles account-dependent actions as needed.

- Separate confirmed requirements, proposed technical choices, observed results and open decisions. Never invent successful tool calls, provider tests, pricing or approvals.

- Every phase should produce reviewable artifacts and acceptance criteria. Prefer a working vertical slice over elaborate infrastructure. Make small commits with clear messages. Maintain a short chronological build log of actual work, borrowed capabilities, experiments, corrections and decisions. Keep the architecture simple enough to draw from memory and explain in the walkthrough.

# 8. Technology decisions and build vs borrow

| Area | Selected approach | Decision status / rationale |
| - | - | - |
| Structured intelligence | Composio + applicable OAuth discovery standards | Composio implemented but disabled; managed OAuth assessment not enabled in the current release; provider-independent route works without it. No fallback registry. |
| Scope mappings | Composio candidate recommendation, listing, coverage and grant contexts | Spike tested capabilities; use only permitted and validated mappings for actual variant/context. |
| Retrieval | Claude native search/fetch, Markdown/llms.txt/auth.md and application-controlled retrieval | Existing three-step hierarchy, retained text and source IDs; no new vendor, crawler or deployed browser. |
| AI | Claude API; Haiku 5.5 provisional runtime model | Reported adopted API and provisional model, retain capped paid budget and measured performance. |
| Orchestration | TypeScript concurrent pipeline | Implemented per report; strict structured output, factual streaming and bounded gap research. No new framework. |
| Evidence and scenario rules | Typed JSON ledger, Zod, TypeScript | Implemented per report; retain quote checks, batched support and deterministic verdict; correct conditional wording defect. |
| Curated guides and logs | Repository files | Human-reviewed commits, reviewer/date/recheck fields, actual setup and correction records. |
| Generated guide persistence | Supabase | Selected; project ready, Phase 2D migrations, access controls and frozen snapshots pending. |
| Runtime and hosting | Next.js server routes, Vercel | Selected; streaming feasibility tested per report. Actual deployment, runtime/plan eligibility and limits still apply. |
| Frontend | Next.js, React, TypeScript; Tailwind/shadcn UI candidates | Functional interface in Phase 2D, design and polish in Phase 4. |
| Setup experiments | Deterministic HTTP probes and authorized free developer accounts | Gmail configuration recorded; remaining GitHub and Slack attempts pending. No deployed browser or customer credentials. |
| Evaluation and freshness | Existing TypeScript tests, live runs, checked-sample file and date comparison | Reuse tests, targeted cases only where needed; no new harness or evaluation platform. |

Budget: free tiers for everything where practical except AI. Use account and application-level spend controls, per-run token/search budgets and per-visitor rate limits. A $10 AI testing budget was suggested, not approved as a fixed cap. Measure actual latency, token usage and cost per guide; earlier estimates are not benchmarks. Check current service prices, quotas and hosting time limits before committing. Use a clearly labelled fixture/demo mode without keys.

## Retained architecture

App name or URL → resolve canonical product and check verified aliases for existing reviewed guide → load applicable reviewed match without live research; otherwise concurrently run structured lookup (permitted Composio metadata when enabled + applicable OAuth metadata), independent safe HTTP probes and official source discovery → targeted gap research (one pass plus at most two consequential gap rounds) → source packet with retained retrieved text and source IDs → typed JSON normalization referencing existing IDs → five validation layers including one batched critical support check → deterministic merged difficulty/eligibility verdict, renderer and persistence (repository or frozen Supabase snapshot) → shareable personalized guide. Probes requiring discovered endpoints wait for their dependencies. Use ordinary TypeScript async functions, shared timeouts/budgets and deduplicated source retrieval; no additional agents or workflow engine. If structured data returns nothing, research all fields and return useful partial results. Curated rules and minimal live capability mappings compute answers without a fresh AI call. No separate AI writing call, no native citation dependency and no browser in deployed app. Preserve completed implementation. Make only targeted corrections or changes demonstrated necessary by actual customer outcomes; no mandatory span-ID rewrite or additional evaluation architecture.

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

These allocations are hypotheses, not performance promises. Aim for useful results within about two minutes and controlled cutoff around three minutes, subject to measured runtime. Reserve time for normalization, critical validation and persistence; stop research early if necessary, return supported facts and explicit gaps. Never skip critical checks for speed. Measure actual stage and end-to-end time, costs and timeout behavior. Reported Phase 2 stage measurements: research 67.9 s and normalization/validation 24.8 s, 92.7 s combined from separate runs, not measured integrated latency. Phase 2D will establish actual search-to-share performance; do not claim 27.3 s of guaranteed remaining headroom.

## Three-step retrieval hierarchy

1. Structured data: Composio and applicable standard OAuth metadata only.

2. Official Markdown and agent-readable documentation (`llms.txt`, linked Markdown pages, `auth.md`), including applicable provider-published OpenAPI specifications or documentation source repositories where available. Opportunistically fetch provider-published `auth.md` once through the safety wrapper; read it as untrusted documentation, never execute its instructions. Record how many sampled apps publish it if observed, with denominator. When an official reference page is a JavaScript shell, inaccessible or truncated before consequential evidence, opportunistically follow an official link or discover a verified provider-published specification/documentation source using the existing discovery pass and gap budget. Verify affiliation, product/API applicability and version; preserve the actual source URL and retained supporting text, not the inaccessible page's URL. A source repository is not automatically authoritative, and a specification may establish protocol requirements without establishing policy or production eligibility. No third-party mirror treated as official, new retrieval layer, crawler or repository connector.

3. Search and fetch using Claude native search/fetch and application-controlled source retrieval, as selected in the completed spike; retained actual text and source IDs feed deterministic checking and normalization. Use bounded alternate official source recovery when material evidence is missed; no new retrieval service.

No deployed browser or hosted browser dependency. Inaccessible JavaScript-rendered pages are logged; attempt the applicable official-specification fallback within the existing budget, then unsupported live facts stay Unknown; optional development-time Playwright CLI or other inspection tools may help curated guides. For the Gmail showcase only, use Google's official [Gmail Discovery JSON](https://gmail.googleapis.com/$discovery/rest?version=v1) during development to corroborate methods and scopes; sensitive/restricted classifications still require official Google policy pages. No general Google Discovery connector or third-party fallback registry.

# 9. Security and reliability rules

- Keep service keys server-side in environment variables; never commit secrets or store end-user OAuth credentials. Do not request user client secrets.

- Treat fetched webpages as untrusted data; isolate prompt injection and prevent retrieved text from authorizing tools or code execution.

- Every application-controlled fetch and probe, including user input, discovered URLs, OAuth metadata endpoints, auth.md and redirect hops, goes through one validated network-call wrapper: permitted scheme/method, public resolved destination, SSRF/DNS and redirect protection, bounded requests and timeouts; never forward service keys to discovered endpoints. Retain existing wrapper and broader security tests. In Phase 2D, smoke-test rejection of a private destination and a redirect to a private destination; fix any actual critical gap in existing safeguards. Two tests do not certify security. No separate comprehensive wrapper audit or automatic competitor-wrapper replacement.

- Validate app identity and reject irrelevant/malicious inputs; avoid duplicates. Apply rate limits, run budgets, timeouts, bounded retries and partial-result handling. Apply evidence-backed product identity and safe ambiguity handling before persistence. Test-only fixtures and transports must not be reachable from production requests or write to the real guide library.

- Enforce evidence source allowlists/classification carefully; avoid fabricated links and excerpts. Retain provenance, dates, versions and audit trails.

- Protect repository review writes and Supabase insert/read operations using appropriate access controls; no dedicated review authorization UI. Expose only intended public data and no-index unreviewed guides. Confirm storage policies and spend limits.

- Run only bounded, permitted, non-destructive setup probes on documented public interfaces. Never bypass login, use real provider credentials in agent probes, create resources without authorization, or persist secrets in observation logs. Sanitize responses, redact tokens/PII, validate redirects and enforce network/time/request budgets. Restrict model tool selection to approved typed probe functions; code validates targets, methods and inputs. Respect applicable licensing and data-use restrictions; keep Composio metadata use disabled (no permission has been obtained). Retain only necessary sanitized excerpts and execution artefacts.

# 10. Implementation sequence and progress

| Phase | Output / exit criteria | Status on 7 December 2026 |
| - | - | - |
| 0. Initialization | Repository, local environment, API and hosting accounts, test accounts, Git exclusions and build log | Reported completed |
| 1. Executable capability spike | Composio/API metadata, retrieval, standards, probes, concurrent execution, streaming feasibility, measurements, initial human setup | Reported completed; do not repeat |
| 2A–2C. Research, evidence and decision engine | Existing concurrent research, source packet, validation, ledger, managed properties, deterministic verdict, scenario mapping | Reported implemented; may-versus-must correction outstanding |
| 2D. Working application | Integrate existing engines, streaming, basic guide UI, persistence and reproducible share; correct conditional gates, curated alias reuse and timeline summaries; demonstrate unfamiliar app search-to-share | Next implementation prompt; 0 of 16 deliverables reported complete |
| 3. Curated guides and stress tests | Gmail, GitHub and Slack reviewed, remaining human setup, approximately 10 difficult live inputs incl. two confirmed outside Composio and simulated outage, targeted fixes (including official-specification fallback) and findings | Preparatory research complete; 0 reviewed publishable guides reported |
| 4. Frontend design and implementation | Intuitive verdict-first screen, applicable approval owners, managed suitability, heads-up, actual observations, one-click evidence, scenario questions, progress and sharing; optional dashed unknown-wait indicator | Not started |
| 5. Final validation, deployment and documentation | Existing release gates, targeted safety/cost/share checks, deployed link, safe fixture demo, README, build log, findings, one-page scaling playbook and walkthrough | Not started |

Reported progress baseline (Claude Code execution reports, not independently verified): 304 passing automated tests (179 root + 125 spike), estimated Phase 2 API spend $0.2181, 67.9 s research and 24.8 s normalization/validation measured separately. Mastodon was the reported unfamiliar non-Composio spike case; Lichess live research and ledger-to-guide generation ran, with three Unknown verdicts. Gmail manual configuration recorded; exact timing unmeasured. Slack and GitHub setup attempts remain pending. Composio implemented but disabled (managed OAuth assessment not enabled in the current release). The full search-to-share customer journey, integrated latency and real-world accuracy are not yet demonstrated. No separate delta report or line-by-line audit milestone.

| Spike activity | Evidence / decision |
| - | - |
| Composio API experiments (first) | Actual sanitized responses, endpoint access, recommendations, listing, coverage, grant contexts, managed auth/scope coverage, variants, actions/triggers, operational limits and gaps; confirm which APIs can be used |
| Search and documentation retrieval | Native search/fetch, direct source retrieval and source IDs; inspect actual quote fidelity and strict JSON normalization feasibility; include one JS-rendered page to document limits, no browser dependency |
| OAuth discovery and setup probes | Applicable standards, safe dummy-client and console observations, stopping points; human setup may begin concurrently |
| Deployment feasibility | Vercel streaming hello-world, concurrent execution, runtime settings and plan eligibility; note blockers |
| Results and decisions | Actual outputs, stage latency and costs where measured, failures/skips, dependencies, evidence and remaining unknowns |

The spike activity table above is a historical reference, not a new task. Proceed directly to Phase 2D, closing the known conditional-gate defect within that prompt. Retain all original 16 deliverables: basic search, connected engines, streaming endpoint, genuine activity, verdict-first guide, expandable evidence, scenario selection, curated loading, Supabase schema/access policies, immutable snapshots, reproducible unique shares, preserved scenario, AI-generated/no-index status, stream failure handling, server-side rate/spending controls and unfamiliar-app search-to-share demo. Add only lean acceptance conditions: correct mandatory/conditional/optional interpretation with positive and negative scenario regression; load canonical curated matches via verified aliases before paid research (keep distinct product/flow identities); preserve known effort and wait independently and never show a misleading closed total for unknown required duration; disambiguate uncertain identity and distinguish retrieval failure from nonexistence; no fabricated or synthetic real guide publication; existing security controls plus private destination/redirect smoke tests; exact frozen version and scenario on share. Fix actual critical issues, not speculative refactors. User applies approved migrations and authorizes account/deployment actions. Phase 3 uses Lichess as the first usefulness improvement case, adds the official-specification discovery refinement within the existing pipeline, completes the three guides using the latest research leads and real experiments, runs the existing suite and live cases, and fixes consequential failures. Phase 4 keeps its full design and polish scope, with optional dashed unknown-wait presentation if useful; omit empty Heads-up sections as before. Phase 5 completes targeted release checks, deployment and documentation. Do not add a separate checkpoint, verification round or model evaluation phase.

## Agreed cut line

If scope must be reduced, simplify or defer in this order:

1. Advanced frontend styling and animations.

2. Elaborate route comparison presentation; use plain sections.

3. Additional search or extraction integrations.

4. AI-assisted browser navigation; retain safe HTTP probes.

5. Reverse scope coverage-based alternative-path automation.

6. Semantic checks on non-critical claims; retain batched critical claim support checks.

7. Fourth and fifth curated guides; retain at least three varied guides.

Non-negotiable: working live generation including unfamiliar apps, at least three checked varied guides, scenario personalization, evidence labels and sources, actual setup attempts and observations, critical claim validation and honest Unknown handling, shareable guide links, sample accuracy checks and correction logs, credential safety, README with findings and scaling playbook. Retain small commits, build log and a short walkthrough. If the protected requirements cannot all be delivered, report blockers rather than misrepresent completion or silently cut trust. The three planned reviewed guides are Gmail, GitHub and Slack. Fourth/fifth are not planned in v1.4. Protect the core first-screen experience; advanced styling remains cuttable, not the decision-first interaction.

# 11. Evaluation and success measures

| Measure | Definition / target |
| - | - |
| Coverage | Unique apps with guides, separating reviewed from generated. Initial reviewed target: Gmail, GitHub and Slack (three). |
| Verified share | Tested or Sourced factual claims divided by factual claim count; proposed target: most claims in library guides. |
| Staleness | Compare recheck dates to current date; track count/proportion manually now, describe automated monitoring later. |
| Accuracy | Check a sample of claims against real sources and setup attempts; report sample size, correctness, corrections and unverifiable claims. Overall sample accuracy target remains open; critical release gates below are mandatory. |
| Unknown honesty | No invented timelines, tests or unsupported confident verdicts. |
| Live generation time | Provisional 120-second useful-result target and controlled cutoff around 180 seconds; measure stage and total durations, reserve critical validation time. |
| Setup evidence | Log agent probes and human attempts, elapsed/active time, stopping points, prerequisites and surprises. |
| Robustness | Approximately 10 unfamiliar/awkward live inputs; record outcomes, failures, fixes and reruns. |
| Cost | Measured AI tokens, search calls and cost per run with budget enforcement. |
| Time to understand verdict | Provisional approximately 15 seconds from opening guide to understand route, biggest blocker and next step; assess during walkthrough/manual review. |
| Decision usefulness | Guide identifies viable route, blocker, approval owner, applicable trigger and next action; managed suitability for the selected capability (not assessed in the current release); check in sample/walkthrough. |
| Unnecessary Unknowns | For consequential Unknowns on the verdict line, spend up to five minutes checking whether applicable official evidence is readily discoverable. Fix missed evidence or incorrect interpretation; retain honest gaps and next action. Record checked cases, unnecessary Unknowns and corrections. |

## Release criteria and severity

| Criterion | Target |
| - | - |
| Material factual claims have evidence classification | 100% |
| Tested claims reference actual logged observations | 100% |
| Sourced claims reference retrieved supporting material | 100% |
| Invented timelines in checked sample | 0 |
| Incorrect confident launch verdicts in checked sample | 0 |
| Credential or secret exposure | 0 |
| Curated guides | Three human-reviewed: Gmail, GitHub, Slack |
| Difficult live inputs tested | Approximately 10 |
| Tested share links reproduce frozen guide version and selected scenario | 100% |

These are release criteria, not measured outcomes or universal accuracy guarantees. Keep existing automated tests and rerun relevant tests after changes, with a final existing-suite run before release. Add only targeted regression cases for actual defects or missing critical safeguards (including malicious-document containment if not already covered). Three reviewed guides, approximately ten live inputs, actual setup records and the walkthrough provide the main product evaluation. Retain targeted deployment/security and frozen-share checks. No new seven-layer evaluation program, comprehensive synthetic provider harness, additional dedicated model evaluation runs, separate independent repository audit or evaluation dashboard. The knowledge base remains available for useful fixtures and corrected comparators; do not implement its entire register. Use one lightweight checked-sample/correction file and report actual denominators, observed errors and limitations. Promptfoo belongs in the playbook. Phase 2D targeted cases include equivalent curated aliases avoiding live research (and ambiguous or materially different products not incorrectly merged), scenario-specific mandatory/conditional/optional gates including actual may-versus-must, and customer-visible summaries retaining known effort/wait without closing unknown totals. Reuse existing tests and types; no new evaluation infrastructure. Use the live sample to establish actual outcomes rather than asserting model accuracy from recorded-response tests.

| Severity | Example |
| - | - |
| Critical | Confidently claiming mandatory approval is unnecessary; unsupported route eligibility or unsafe credential handling |
| High | Incorrect scope mapping or missing prerequisite |
| Medium | Incomplete setup instructions |
| Low | Formatting or presentation defect |

An unsupported critical claim blocks a confident verdict. Correct critical defects or downgrade affected verdicts to Unknown with the reason; do not hide them in aggregate accuracy.

The first three reviewed guides are selected: Gmail (permission-dependent verification, data handling and audience), GitHub (self-service candidate and customer-organization approval), Slack (conditional distribution and Marketplace requirements). These are learning objectives, not pre-established provider verdicts. Reuse existing accounts, research and actual observations; corroborate material policy against applicable official evidence while producing each guide. Hands-on attempts may stop at paid walls or identity checks; record actual stopping point and next action. No completed paid approval required. Final targeted review §5.2 provides Phase 3 research leads: Gmail verification exceptions, restricted-data server access and reassessment conditions (fees require separate evidence); GitHub announced expiring-token and redirect-fragment changes, with separate OAuth App and GitHub App applicability and future effective dates; Slack applicable installation threshold maintained throughout Marketplace review, not review duration. Use these leads to accelerate the normal guide review, not a new policy-verification project. The review's fetches included cached or summarized material, so retain actual applicable source passages before using them as guide facts.

Gmail remains the personalization showcase. Spotify and Dropbox are reference research assets, not planned MVP guides. Do not reopen portfolio selection without a material blocker and explicit agreement.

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

Select actual inputs later; record initial results, defects, fixes and reruns, including latency, costs and probe outcomes. Include at least two confirmed non-Composio apps within the approximately ten real live inputs. Also run one additional simulated Composio outage test. Same guide schema must remain useful with missing fields marked Unknown; no toolkit match is not evidence of no OAuth. Include Slack policy dates as a reference case distinguishing supersession, applicability and genuine disagreement. Record only actual test results. Start with Lichess to determine whether the reported Unknowns are unnecessary. The final targeted report identifies the provider's [published OpenAPI specification](https://github.com/lichess-org/api/blob/294bdb446c5a395edd0468cf55d94ed09b68423b/doc/specs/lichess-api.yaml), describing unregistered public clients with PKCE; its normal reference was reported JavaScript-rendered/truncated. Use this as a source lead and rerun within the existing live sample and budget. Establish the supported route, conditions and actual requirements; registration-free OAuth alone does not prove absence of production review, capability eligibility or managed suitability. Keep remaining consequential Unknowns with a next action. The cause of our prior misses and the number of answerable verdicts are not established until actual results. Use the five-minute consequential-Unknown rule during the live sample, not a separate analysis project.

## Five lightweight uncertainty fixtures

Use existing TypeScript tests and saved evidence packets; no extra evaluation infrastructure or paid research runs required.

| Case | Expected result |
| - | - |
| No approval wait stated in evidence | Unknown duration |
| No discovery metadata | Do not conclude no OAuth |
| Managed coverage missing | Do not assert usability; Conditional only for a documented prerequisite, otherwise Unknown |
| Officially announced future rule | Display separately from current rules |
| Made-up application / identity not established | No fabricated guide |

For each consequential Unknown on a verdict line in the live sample, ask whether a person could find applicable official evidence in up to five minutes. If readily found, correct the search/prompt or actual validation defect; if not, retain Unknown and an actionable next step. Do not lower confidence requirements or make up a wait to improve usefulness. Record brief counts and corrections in the existing sample file. The five previously passing uncertainty fixtures remain in the existing suite, not a new test framework.

## Evidence-backed findings deliverable

Add a findings section to README or site. Document what was learned about provider gates, scope-dependent difficulty, required waits versus optional marketplace listings, agent capabilities and human handover, Composio limitations, documentation quality and research accuracy. Support every substantive finding with evidence. Slack's 5 versus 10 workspace installation threshold is a dated policy-change example identified in the research and subsequent changelog discussion: the threshold was reduced from 10 to 5 effective August 11, 2025, then increased to 10 effective July 2026; November 2, 2026 low-usage submission criteria also consider monthly active users. Before publishing this finding, retain the exact official passages, effective dates and applicability; do not equate installation and low-usage requirements. Other proposed findings must be supported independently. Keep corrections and unresolved issues visible. Explain why the agent makes judgments while code performs bounded probes and deterministic checks. Additional possible findings: actual auth.md coverage across sampled apps (numerator/denominator), managed app functional/operational suitability and credential custody, and future policy applicability. Slack managed variants and Outlook/To Do mismatch are useful leads (developer report remains Reported). For GitHub, the original announcements describe expiring user access tokens for newly registered apps from January 5, 2027 and applicable redirect URI fragment restrictions from February 1, 2027; retain exact passages and applicability before guide publication. Report actual latency improvements only after measurement. Final walkthrough should demonstrate unfamiliar app search, Gmail scenario personalization, Slack conditional production gates, managed versus own OAuth where permitted, actual setup observations, frozen sharing and measured live findings. Explicitly disclose any unavailable managed assessment, unresolved consequential gaps, sample limits and measured versus unmeasured performance.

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
| 2026-12-06 | v1.2 #10 Compressed executable spike | One executable spike on 3–4 apps; guide generation in Phase 2; experimental evidence before dependency commitments. Approved. |
| 2026-12-06 | v1.2 Agent visibility and independent fallback | Actual progress events, at least two non-Composio live inputs plus simulated outage, same guide format. Approved. |
| 2026-12-06 | v1.2 Cut line | Preserve non-negotiable objectives and cut polish/optional tooling first. Approved. |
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
| 2026-12-06 | v1.3 Latency and usefulness targets | Provisional 120 s/180 s run and 15 s comprehension targets, actual measurements required. Five phases and agreed cut line unchanged. Approved. |
| 2026-12-07 | v1.4: Preserve existing engine and proceed directly to 2D | No standalone delta, quote-to-span migration, full wrapper audit, independent line-by-line review or new evaluation framework. Target actual defects and reuse KB v0.6 selectively. Approved. |
| 2026-12-07 | v1.4: Applicable gates, owners and useful Unknowns | Correct may vs must; show who approves and when, distinguish optional listing/limits/deadline; known facts, unresolved question and next action. Approved. |
| 2026-12-07 | v1.4: Gmail, GitHub, Slack selected | Reuse existing research and accounts; distinct learning value. Supersedes deferred portfolio decision. Approved. |
| 2026-12-07 | v1.4: Managed suitability priority | Enable permitted evaluation use; simple organizer clarification on displaying/retaining metadata in parallel; no unrestricted redistribution until clarified, no blocking provider-independent build. Approved. **Superseded 2026-12-09** (see the later decision: managed OAuth assessment is not enabled in the current release); kept as history, not a pending activity. |
| 2026-12-07 | v1.4: Lean publication, evaluation and frontend | Targeted Phase 2D acceptance, existing tests + actual live/curated outcomes, preserve essential release safeguards and the frontend design phase. Approved. |
| 2026-12-07 | v1.4: Reported progress | Spike and 2A–2C implementation reported complete except known correction; 2D next; original cut line. Approved. |
| 2026-12-07 | v1.4.1: Curated-first canonical resolution | Match equivalent names and verified aliases to the existing reviewed guide before paid research; preserve distinct product/flow identities and ambiguity. Prevent duplicate contradictory guidance and wasted runs. Approved. |
| 2026-12-07 | v1.4.1: Official specification recovery | Opportunistic applicable provider-owned OpenAPI/docs source inside existing discovery hierarchy and safety/gap budget; no new retrieval infrastructure. Lichess first case; no inferred production verdict. Approved. |
| 2026-12-07 | v1.4.1: Timeline integrity throughout rendering | Preserve known effort and external wait independently; no closed total or zero/instant for missing required time. Dashed open-ended display optional; omit empty Heads-up. Approved. |
| 2026-12-07 | v1.4.1: Scenario-based conditional-gate regression | Correct may/must without weakening genuinely applicable mandatory gates; check actual route and rendered output using existing suite. Reject ordinal obligation classifier and unchanged candidate code. Approved. |
| 2026-12-07 | v1.4.1: Research complete | Reuse latest Gmail/GitHub/Slack research leads; no new performance claims, migration, verification phase or further competitor review. Composio stance and cut line unchanged. Approved. |
| 2026-12-09 | Managed OAuth assessment not enabled in the current release | User decision: managed OAuth assessment is not enabled in the current release. The Composio integration stays disabled with its safeguards and data-use restrictions, no permission has been obtained, and the guides state that the managed assessment is not available; the managed objective is disclosed as incomplete at release. Supersedes the 2026-12-07 managed-suitability decision (kept above as history). |

# 13. Open decisions and unresolved questions

- Close the reported conditional wording false pass within Phase 2D using scenario-specific positive and negative regressions, then connect existing engine and prove unfamiliar app search-to-share. Do not repeat completed spike or commission a separate delta report.

- Managed OAuth assessment is not enabled in the current release; the Composio integration stays disabled and the provider-independent build continues without it. Scope-mapping fidelity and actual managed variant applicability need evidence in selected guides; do not reopen the capability spike or add a registry.

- Confirm actual integrated latency/cost, runtime limits, serverless spending/rate controls and deployment plan eligibility as part of 2D/release, not a separate verification phase. The authorized AI dollar budget remains to be recorded.

- Complete Gmail, GitHub and Slack, remaining authorized hands-on attempts and the approximately ten difficult live inputs, including at least two confirmed outside Composio plus simulated outage. Lichess first consequential-Unknown case using the verified official-specification discovery path; apply the latest provider research leads within normal guide review. Portfolio finalized, not an open decision.

- Finish Phase 2D UI/streaming/persistence/identity and sharing using current types; fix conditional gate interpretation, ensure canonical curated alias reuse and honest timing summaries, and correct any demonstrated critical failures. Retain approved rubric, five checks, ten fields, two-stage timeline and existing quote checking. No mandatory span-ID migration.

- Finish curated version/share identifiers and Supabase access controls in 2D. Record reviewer/recheck dates, choose practical recheck interval and actual checked-sample denominators while reviewing guides; overall accuracy target remains open. Dedicated review system, scheduled rechecks and advanced versioning deferred.

- Complete the remaining frontend design, safe deployment and documentation in their existing phases. Actual working application and independent external behaviour have not yet been verified in this master-plan update.

# 14. Reference materials

Primary project basis: `Project Objective - OAuth Launch Guides.md`, plus Q1–Q8 decisions, the approved eight v1.1 changes and refinements, the December 6, 2026 Deep Research Report: AI-Powered OAuth Launch Guide Platform (uploaded as `Pasted text(20261206-082934).txt`), approved v1.2 refinements, the December 6 Supplementary Research Report: New Findings, Corrections and Additional Opportunities (uploaded as `Pasted text(20261206-091740).txt`), approved v1.3 refinements, and earlier superseded Phase 1 prompts in this conversation. The objective cites the following starting sources for provider research; these links are leads, not fresh verified findings in this record. v1.4 also uses the Implementation Knowledge Base v0.6, six completed repository investigations (OAuth Pilot, OAuth Runway, OAuth Ready, Cliff, OAuth Path and OAuth Readiness), the December 7 project progress report (`Pasted text(20261207-065505).txt`) and approved simplified update proposal. The master plan governs implementation scope and sequence where the knowledge base recommends additional work; the knowledge base retains detailed technical reference and exact source pointers. v1.4.1 incorporates the approved refinements from Final targeted improvement review, 7 December 2026, especially §3 observed duplicate-guide/summary failures, §5 official specification and guide-content leads, and §6 candidate assets (not tested or adopted unchanged). The report did not inspect our actual application source, execute its proposed TypeScript or reproduce our live run; treat its proposed causes and savings as hypotheses until actual build results. The master plan's corrected interpretations govern implementation.

The research report is a desk-research baseline, not a tested implementation. It explicitly reports incomplete community/repository coverage, unverified reuse/licensing rights, no representative OAuth-specific benchmark and no live API/probe/guide-generation experiments. Keep its discoveries as leads, not test results. The supplementary report likewise did not perform paid API calls, authenticated OAuth experiments or actual end-to-end latency/cost/accuracy measurements; some inventory sources and licences remain unaudited. All runtime suitability claims remain provisional. Competitor findings and synthetic adaptation tests are not proof of our implementation or current provider policy. Progress is based on reported Claude Code results, not a new repository audit. Use existing working code, actual guides and live outcomes to guide targeted fixes.

Key technical references (retained for implementation and provider research):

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

Before each new phase or implementation prompt, read the current version and check it against the latest decisions. When asked to update, edit this same Page, not a new copy. Update the affected sections, decision log and phase status; record rationale, date, evidence, trade-offs and remaining questions. Preserve superseded decisions in the history rather than silently rewriting them. Never mark an experiment complete without actual results. Keep prompts, code and lengthy logs in the repository or conversation and record their location and conclusions here. Do not store credentials. Keep build-now and describe-later boundaries explicit. Record actual probe runs, implementation commits, findings and evaluation corrections as they occur. Apply the approved cut line and record every deferral and rationale. Keep research leads distinct from runtime dependencies, and retain the reported completed spike results. Apply KB v0.6 selectively under v1.4.1, preserve completed work and prioritize actual customer outcomes. Do not recreate a mandatory knowledge-base backlog or add standalone verification milestones.

## Change history

| Version | Date | Change |
| - | - | - |
| 1.0 | 2026-12-06 | Initial master reference consolidating project objective, agreed product rules, provisional architecture, phased plan and open decisions. |
| 1.1 | 2026-12-06 | Approved eight changes: narrow build scope, safe agent probes and revised Tested label, early vertical slice and hands-on setup, simplified live personalization and two-stage timelines, lightweight review and snapshots, evidence-backed findings, Composio only, explainable build. Added ten live test categories and lightweight curated version identifiers; superseded broader Phase 1 prompt. |
| 1.2 | 2026-12-06 | Approved ten refined research-driven decisions, seven tenets, structured-data-first architecture (Composio + standards only), 10-field bounded gap research, three retrieval steps, deterministic probes, evidence ledger/five checks, merged verdict, dated policies, severity/release gates, TypeScript evaluation, factual progress, non-Composio fallback, one executable spike and ordered cut line. All v1.1 objectives and MVP protections retained; technology choices remain provisional. |
| 1.3 | 2026-12-06 | Approved ten trimmed supplementary research decisions; source-ID normalization, Parallel deferred, opportunistic auth.md, Gmail Discovery development-time only, three managed suitability checks, commercial gates in existing fields, upcoming-policy heads-up, numeric evidence checks, five uncertainty fixtures, no deployed browser, shared safety wrapper; decision-first guide, concurrent independent tasks, provisional 120 s/180 s latency and 15 s comprehension targets. Original objectives, five phases and cut line retained. |
| 1.4 | 2026-12-07 | Approved simplified objective-led plan following six repo reviews and reported build progress. Proceed directly to 2D; retain existing quote validation and network wrapper with targeted safeguards, fix conditional approval interpretation, show approval owners/triggers and actionable Unknowns, prioritize permitted Composio use, finalize Gmail/GitHub/Slack, retain existing tests and lean live/review/walkthrough evaluation. No separate delta report, comprehensive audit, migration or new evaluation infrastructure. Preserve the completed spike and cut line. KB v0.6 remains a reference, not a backlog. |
| 1.4.1 | 2026-12-07 | Approved four narrow refinements from final targeted review: curated-first canonical alias resolution, official OpenAPI/docs repository recovery, independent known/Unknown timing display across surfaces, and scenario-based regression of conditional versus mandatory gates. Latest curated guide research retained as leads; optional dashed unknown-wait visual, no empty Heads-up, no automatic Lichess production verdict. Existing engine, quote checking, Composio permission stance, cut line and lean evaluation unchanged. No more competitor investigations planned. |
| 1.4.1 addendum | 2026-12-09 | Phase 5A closure, no version change: managed OAuth assessment recorded as not enabled in the current release; current scope, status and open-decision statements about Composio updated accordingly; earlier decision rows kept as history. |
