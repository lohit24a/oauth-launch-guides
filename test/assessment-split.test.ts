// The first assessment is two scoped calls (2026-12-11): one call over every field exceeded the 60 s per-call timeout
// in both live runs and lost everything. A scripted model shows the pipeline behaviour, never real model latency.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RunGovernor } from "../src/lib/net/governor.ts";
import { assessFields } from "../src/lib/research/assess.ts";
import { defaultLimits } from "../src/lib/research/limits.ts";
import { runResearch, type ResearchOptions } from "../src/lib/research/run.ts";
import type { LlmCall, LlmReply } from "../src/lib/claude/port.ts";
import type { FieldId, Identity, PacketSource, ResearchPacket } from "../src/lib/research/types.ts";
import { startSite } from "./helpers/site.ts";
import { buildProvider, scriptedModel, TEXT } from "./helpers/provider.ts";
import { FakeLlm, cite, reply } from "./helpers/llm.ts";

const SETUP = ["registration", "authentication", "capabilities", "testing"];
const LAUNCH = ["production", "cost", "time", "human_handover"];
const asks = (c: LlmCall, f: string) => c.user.includes(`FIELD ${f} `);
const asked = (c: LlmCall) => [...SETUP, ...LAUNCH].filter((f) => asks(c, f)).sort();
const isSetup = (c: LlmCall) => asks(c, "authentication") && !asks(c, "production");
const isLaunch = (c: LlmCall) => asks(c, "human_handover") && !asks(c, "registration");
const isRetry = (c: LlmCall) => c.maxTokens === 3_500;
const aborted = (): LlmReply => reply({ ok: false, text: "", error: "Request was aborted.", usd: 0 });
const sourceOf = (c: LlmCall, path: string) => c.user.match(new RegExp(`### SOURCE (src_[0-9a-f]+) \\| [^\\s|]*${path} \\|`))?.[1] ?? "";

type OnAssess = (c: LlmCall, scripted: () => Promise<LlmReply>, n: number) => Promise<LlmReply> | LlmReply;
async function research(onAssess: OnAssess, opts: Partial<ResearchOptions> = {}) {
  const site = await startSite();
  try {
    buildProvider(site);
    const scripted = scriptedModel(site);
    let n = 0;
    const llm = new FakeLlm((c) => (c.purpose === "field_assessment" ? onAssess(c, () => scripted(c), ++n) : scripted(c)));
    const packet = await runResearch("Lichessish", { llm, http: { rules: site.rules, deps: site.deps }, ...opts });
    return { packet, llm, calls: llm.calls.filter((c) => c.purpose === "field_assessment") };
  } finally { await site.close(); }
}
const field = (p: ResearchPacket, id: FieldId) => p.fields.find((f) => f.field === id)!;
const unavailable = (p: ResearchPacket, id: FieldId) => !!field(p, id).gap?.reason.startsWith("assessment_unavailable");
/** Money for the two first calls only, so no retry or follow-up can start after them. */
const moneyForFirstCalls = () => { let started = 0; return { start: () => { started++; }, remainingUsd: () => (started >= 2 ? 0 : 5) }; };

test("the first assessment is two concurrent calls, setup and launch, each with a smaller reply and an explicit deadline", async () => {
  let running = 0, most = 0;
  const { calls, packet } = await research(async (_c, scripted) => {
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, 40));
    running--;
    return scripted();
  }, { cutoffMs: 175_000 });
  const [a, b] = calls;
  assert.deepEqual(asked(a!), [...SETUP].sort());
  assert.deepEqual(asked(b!), [...LAUNCH].sort());
  assert.ok(most >= 2, "the two calls run at the same time");
  for (const c of [a!, b!]) {
    assert.equal(c.maxTokens, 4_500);
    assert.ok(c.timeoutMs! > 60_000, `the 60 s default never applies: ${c.timeoutMs}`);
    assert.ok(c.timeoutMs! < 115_000, `validation and saving keep their time: ${c.timeoutMs}`);
  }
  assert.equal(packet.rounds[0]!.status, "completed");
  assert.ok(field(packet, "registration").findings.length && field(packet, "production").findings.length);
});

test("a failed launch call keeps everything the setup call found, and only its own fields are marked not assessed", async () => {
  const money = moneyForFirstCalls();
  const { packet } = await research((c, scripted) => { money.start(); return isLaunch(c) ? aborted() : scripted(); }, { remainingUsd: money.remainingUsd });
  assert.ok(field(packet, "registration").findings.length > 0);
  assert.ok(field(packet, "authentication").findings.length > 0);
  for (const f of ["registration", "authentication", "capabilities", "testing"] as const) assert.ok(!unavailable(packet, f), `${f} is not touched by the other call's failure`);
  for (const f of ["production", "cost", "time", "human_handover"] as const) assert.ok(unavailable(packet, f), f);
  assert.equal(packet.rounds[0]!.status, "partial");
});

test("a failed setup call keeps everything the launch call found", async () => {
  const money = moneyForFirstCalls();
  const { packet } = await research((c, scripted) => { money.start(); return isSetup(c) ? aborted() : scripted(); }, { remainingUsd: money.remainingUsd });
  assert.ok(field(packet, "production").findings.length > 0);
  assert.ok(!unavailable(packet, "production"));
  assert.ok(unavailable(packet, "registration") && unavailable(packet, "testing"));
  assert.equal(packet.rounds[0]!.status, "partial");
});

test("both calls failing is recorded as a failed round, and no retry starts without the money for it", async () => {
  const money = moneyForFirstCalls();
  const { packet, calls } = await research(() => { money.start(); return aborted(); }, { remainingUsd: money.remainingUsd });
  assert.equal(calls.length, 2);
  assert.equal(packet.rounds[0]!.status, "failed");
  for (const f of [...SETUP, ...LAUNCH]) assert.ok(unavailable(packet, f as FieldId), f);
  assert.equal(packet.metrics.diagnostics?.admissions?.find((a) => a.step === "r0:recovery")?.reason, "no_budget");
  const states = (packet.metrics.diagnostics?.discovery ?? []).flatMap((s) => s.entries.map((e) => e.state ?? ""));
  assert.ok(states.length > 0 && !states.some((s) => s.includes("assessed")), "a page shown to a failed call was not assessed");
});

test("one smaller retry asks only for the lost consequential fields and restores them", async () => {
  let first = true;
  const { packet, calls } = await research((c, scripted) => {
    if (isLaunch(c) && !isRetry(c) && first) { first = false; return aborted(); }
    return scripted();
  });
  const retries = calls.filter(isRetry);
  assert.equal(retries.length, 1);
  assert.deepEqual(asked(retries[0]!), ["cost", "production", "time"], "never the fields that succeeded");
  assert.ok(retries[0]!.timeoutMs! > 0);
  assert.ok(!unavailable(packet, "production"));
  assert.ok(field(packet, "production").findings.some((f) => f.id.startsWith("retry:")));
  const admission = packet.metrics.diagnostics!.admissions!.find((a) => a.step === "r0:recovery")!;
  assert.equal(admission.ok, true);
  assert.equal(admission.estMs, 15_000, "a compact retry has its own estimate, with no 40 s floor");
});

test("an aborted call is no duration sample: after one, a full follow-up is not assumed to be quick", async () => {
  // the other calls answer in a few milliseconds, which alone would make the estimate tiny
  const { packet } = await research((c, scripted) => (isLaunch(c) ? aborted() : scripted()));
  const full = packet.metrics.diagnostics!.admissions!.find((a) => a.step === "r1:search")!;
  assert.ok(full.estMs >= 40_000, String(full.estMs));
});

test("a follow-up that returns nothing erases nothing, and its round says it failed", async () => {
  // the scripted searches report two uses each, so the search allowance is raised to leave a follow-up its call
  const { packet, calls } = await research((_c, scripted, n) => (n <= 2 ? scripted() : aborted()), { limits: { claude: { maxSearches: 20 } } as never });
  assert.ok(calls.length > 2, "a follow-up ran");
  assert.equal(field(packet, "registration").status, "supported");
  for (const f of [...SETUP, ...LAUNCH]) assert.ok(!unavailable(packet, f as FieldId), `${f} was assessed in the first round`);
  assert.equal(packet.rounds[1]!.status, "failed");
});

test("a requirement the setup call reports for a lost launch field is kept, without making that field look assessed", async () => {
  const money = moneyForFirstCalls();
  const { packet } = await research((c) => {
    money.start();
    if (isLaunch(c)) return aborted();
    const passages = cite(c.user, sourceOf(c, "/docs/oauth"), TEXT.tokens);
    return reply({ text: JSON.stringify({ fields: [], requirements: [{ text: "Launch uses the authorization code flow with PKCE.", stage: "production", kind: "prerequisite", passages }] }) });
  }, { remainingUsd: money.remainingUsd });
  const production = field(packet, "production");
  assert.deepEqual(production.findings.map((f) => f.text), ["Launch uses the authorization code flow with PKCE."]);
  assert.ok(unavailable(packet, "production"));
});

test("both calls number their requirements from one: the ids stay distinct and keep their requirement form", async () => {
  const money = moneyForFirstCalls();
  const { packet } = await research((c) => {
    money.start();
    const passages = cite(c.user, sourceOf(c, "/docs/oauth"), TEXT.tokens);
    return reply({ text: JSON.stringify({ fields: [], requirements: [{ text: isLaunch(c) ? "Launch rule." : "Setup rule.", stage: "testing", kind: "prerequisite", passages }] }) });
  }, { remainingUsd: money.remainingUsd });
  const ids = field(packet, "testing").findings.map((f) => f.id).sort();
  assert.deepEqual(ids, ["launch:req1", "req1"]);
});

test("with money for only one call, one compact call covers every field", async () => {
  const { calls } = await research((_c, scripted) => scripted(), { remainingUsd: () => 0.2 });
  assert.deepEqual(asked(calls[0]!), [...SETUP, ...LAUNCH].sort());
});

test("the assessment may run past the research limit only when the request still has time to validate and save", async () => {
  const bounded = await research((_c, scripted) => scripted(), { limits: { deadlineHardMs: 20_000, deadlineTargetMs: 18_000 } });
  assert.ok(bounded.calls[0]!.timeoutMs! <= 20_000, "no later stages known: the research limit holds");
  const slow = await research(async (_c, scripted) => { await new Promise((r) => setTimeout(r, 3_200)); return scripted(); }, { limits: { deadlineHardMs: 3_000, deadlineTargetMs: 2_500 }, cutoffMs: 175_000 });
  assert.notEqual(slow.packet.status, "deadline");
  assert.ok(field(slow.packet, "registration").findings.length > 0, "a reply that arrives after the research limit is used");
});

test("the run deadline can be moved later, never earlier", async () => {
  const gov = new RunGovernor({ ...defaultLimits(), deadlineHardMs: 40 });
  gov.extendDeadline(250);
  gov.extendDeadline(10);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(gov.abortReason(), null);
  assert.ok(gov.remainingToHardMs() > 50);
  await new Promise((r) => setTimeout(r, 220));
  assert.equal(gov.abortReason(), "deadline");
  gov.dispose();
});

test("a requirement that affects testing reaches both calls, even from a page only one of them would pick", async () => {
  const identity = { status: "resolved", input: { raw: "X", kind: "name" }, canonicalName: "X", officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;
  const doc = (id: string, path: string, text: string) => ({ id, finalUrl: `https://x.test${path}`, httpStatus: 200, text, textSha256: id, pageMeta: {}, classification: { class: "official", basis: "verified_apex" } }) as unknown as PacketSource;
  const filler = (topic: string) => Array.from({ length: 150 }, (_, i) => `The ${topic} guide explains detail number ${i} of the ${topic} process for the API.`).join("\n");
  const RULE = "A paid developer licence is required before you can create a sandbox application.";
  const sources = [
    ...Array.from({ length: 8 }, (_, i) => doc(`src_a${i}`, `/docs/oauth-${i}`, filler("OAuth authorization scopes tokens sandbox register"))),
    ...Array.from({ length: 8 }, (_, i) => doc(`src_b${i}`, `/docs/app-review-${i}`, filler("review approval marketplace distribution admin"))),
    doc("src_fee", "/docs/misc-notes", `Release notes for the API.\n${RULE}\nNothing else changes.`),
  ];
  for (const fields of [SETUP, LAUNCH] as FieldId[][]) {
    const llm = new FakeLlm(() => reply({ text: JSON.stringify({ fields: [] }) }));
    await assessFields({ identity, sources, observations: [], fields }, llm);
    assert.ok(llm.calls[0]!.user.includes(RULE), `shown to the call for ${fields.join(",")}`);
  }
});

test("only real sentences that state a condition are shared: a sidebar's list of page names is not", async () => {
  const identity = { status: "resolved", input: { raw: "X", kind: "name" }, canonicalName: "X", officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;
  const doc = (id: string, path: string, text: string) => ({ id, finalUrl: `https://x.test${path}`, httpStatus: 200, text, textSha256: id, pageMeta: {}, classification: { class: "official", basis: "verified_apex" } }) as unknown as PacketSource;
  const NAV = "Verification and Production Access Your First API Call Sandboxes How to Install Apps OAuth Credentials Management Marketplace and Partnership Plan";
  const RULE = "Apps must be approved before they can use sandbox credentials.";
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({ fields: [] }) }));
  const r = await assessFields({ identity, observations: [], fields: ["cost"], sourceBudget: 6_000, sources: [
    doc("src_big", "/docs/fees", Array.from({ length: 200 }, (_, i) => `The price list entry ${i} shows a fee in the pricing plan.`).join("\n")),
    doc("src_nav", "/docs/other", `${NAV}\n\n${RULE}\n\n${"Unrelated remarks follow here. ".repeat(100)}`),
  ] }, llm);
  assert.ok(llm.calls[0]!.user.includes(RULE));
  assert.ok(!llm.calls[0]!.user.includes(NAV));
  assert.ok(r.selection!.chosen.find((c) => c.id === "src_nav")!.unread, "a page shown only for its sentence does not count as read");
});

test("a page that got only the last scraps of a call's room is left for a follow-up to read", async () => {
  const identity = { status: "resolved", input: { raw: "X", kind: "name" }, canonicalName: "X", officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;
  const doc = (id: string, path: string) => ({ id, finalUrl: `https://x.test${path}`, httpStatus: 200, text: Array.from({ length: 200 }, (_, i) => `Detail ${i} of the API rate limit and quota for ${id}.`).join("\n\n"), textSha256: id, pageMeta: {}, classification: { class: "official", basis: "verified_apex" } }) as unknown as PacketSource;
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({ fields: [] }) }));
  const r = await assessFields({ identity, observations: [], fields: ["production"], sourceBudget: 11_500, sources: [doc("src_one", "/docs/rate-limits"), doc("src_two", "/docs/quotas")] }, llm);
  assert.deepEqual(r.selection!.chosen.map((c) => !!c.unread), [false, true]);
});

test("plan and tier conditions on testing are shared, from pricing pages too; another company's listing is not", async () => {
  const identity = { status: "resolved", input: { raw: "X", kind: "name" }, canonicalName: "X", officialHosts: ["x.test"], officialApexes: ["x.test"], officialPathPrefixes: [], oauthEvidence: "unknown", assumptions: [], candidates: [], discarded: [], evidence: [] } satisfies Identity;
  const doc = (id: string, path: string, text: string) => ({ id, finalUrl: `https://x.test${path}`, httpStatus: 200, text, textSha256: id, pageMeta: {}, classification: { class: "official", basis: "verified_apex" } }) as unknown as PacketSource;
  const filler = Array.from({ length: 150 }, (_, i) => `The OAuth authorization guide explains detail ${i} of scopes, tokens and the sandbox for the API.`).join("\n\n");
  const PLAN = "You need an Enterprise plan to get a sandbox.";
  const TIER = "Sandbox access is only available on the Enterprise tier.";
  const LISTING = "No approval is required to test, only register with us.";
  // the room is filled by one documentation page, so the others can appear only through a shared sentence
  const padded = (s: string) => `${s}\n\n${"Our story continues on this page. ".repeat(100)}`;
  const llm = new FakeLlm(() => reply({ text: JSON.stringify({ fields: [] }) }));
  await assessFields({ identity, observations: [], fields: SETUP as FieldId[], sourceBudget: 9_200, sources: [
    doc("src_a", "/docs/oauth", filler),
    doc("src_editions", "/editions", padded(PLAN)),
    doc("src_pricing", "/pricing", padded(TIER)),
    doc("src_listing", "/integrations/otherco", padded(LISTING)),
  ] }, llm);
  const shown = llm.calls[0]!.user;
  assert.ok(shown.includes(PLAN), "a plan condition");
  assert.ok(shown.includes(TIER), "a tier condition on the pricing page");
  assert.ok(!shown.includes(LISTING), "a listing is not forced into the call");
});
