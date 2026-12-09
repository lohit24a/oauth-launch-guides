// Research-progress model (Phase 4B). Stages come only from real event kinds, and a stage counts as succeeded only when its
// own closing message says so. The fixture below is DEVELOPMENT-ONLY: a trimmed synthetic sequence modelled on the shape of
// a recorded run. It is never published and stands for no real research.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canStart, connection, describeOutcome, readableGap, reduceProgress } from "../src/lib/app/progress.ts";
import type { ActivityLine, Stage, TerminalLine } from "../src/lib/app/protocol.ts";

let seq = 0;
const line = (stage: Stage, kind: string, message: string): ActivityLine => ({ type: "activity", seq: ++seq, atMs: seq * 100, stage, kind, message });
const R = (kind: string, message: string) => line("research", kind, message);
const E = (kind: string, message: string) => line("evidence", kind, message);
const status = (p: ReturnType<typeof reduceProgress>, id: string) => p.nodes.find((n) => n.id === id)!.status;

// DEVELOPMENT-ONLY fixture (synthetic, modelled on a recorded run's event kinds and message shapes)
const identity = [R("run_started", "Research run started"), R("identity_resolving", "Resolving application identity for example.test"), R("identity_resolved", 'Resolved "Example" at example.test')];
const research = [
  R("lookup_started", "official-sources: native search restricted to official domains"),
  R("source_retrieved", "Retrieved example.test/docs/oauth (HTTP 200, 4000 bytes of text, official)"),
  R("source_retrieved", "Retrieved docs.example.test/api (HTTP 200, 2000 bytes of text, unverified)"),
  R("source_failed", "Not available: example.test/auth.md (HTTP 404); nothing retained"),
  R("probe_observed", "rfc8414 probe example.test/.well-known/oauth-authorization-server -> 200 (issuer unconfirmed)"),
  R("field_assessed", "Preliminary assessment of Registration: supported (2/2 components)"),
  R("round_started", "Round 1 (targeted): researching production, cost"),
  R("gap_identified", "Production: components_missing:eligibility_gates,certifications,paid_tiers"),
];
const finished = (s: string) => R("run_finished", `Run finished with status ${s}`);
const evidence = [E("validation_started", "Checking every finding against the retrieved text before it can affect the guide"), E("ledger_started", "Evidence ledger started for Example"), E("normalization_finished", "Normalization ok: 8 candidate claims"), E("semantic_check_finished", "AI support check ok: 7 claims checked"), E("ledger_finished", "Evidence ledger built: 19 validated, 0 unvalidated, 3 rejected claims")];
const saving = line("persist", "saving", "Saving a frozen copy of the guide");

test("nothing is active, or done, before an event supports it", () => {
  const p = reduceProgress([]);
  assert.deepEqual(p.nodes.map((n) => [n.id, n.status]), [["identity", "waiting"], ["research", "waiting"], ["evidence", "waiting"], ["saving", "waiting"]]);
  const early = reduceProgress(identity.slice(0, 2));
  assert.equal(status(early, "identity"), "active");
  assert.equal(status(early, "research"), "waiting", "no research event yet: never shown as active");
});

test("identity succeeds only at identity_resolved; ambiguity or an unresolved identity marks where it stopped", () => {
  assert.equal(status(reduceProgress(identity), "identity"), "succeeded");
  assert.equal(status(reduceProgress([...identity.slice(0, 2), R("identity_ambiguous", "3 distinct applications match")]), "identity"), "stopped");
  assert.equal(status(reduceProgress([...identity.slice(0, 2), R("identity_unresolved", "No verified application")]), "identity"), "stopped");
});

test("research lanes overlap and are counted from events; pages retrieved never claims to be official", () => {
  const p = reduceProgress([...identity, ...research]);
  assert.equal(status(p, "research"), "active");
  const lane = (id: string) => p.lanes.find((l) => l.id === id)!;
  assert.equal(lane("pages").count, 2);
  assert.doesNotMatch(lane("pages").label, /official/i, "a retrieved page may be unverified or third-party");
  assert.match(p.pagesNote, /not every retrieved page is an official source/i);
  assert.equal(lane("failed").count, 1);
  assert.equal(lane("requests").count, 1);
  assert.equal(p.round, 1);
  assert.equal(status(p, "evidence"), "waiting");
});

test("run_finished is read for its real status: only 'complete' is success", () => {
  const base = [...identity, ...research];
  assert.equal(status(reduceProgress([...base, finished("complete")]), "research"), "succeeded");
  assert.equal(status(reduceProgress([...base, finished("partial")]), "research"), "finished_unresolved");
  for (const s of ["deadline", "cancelled", "identity_unresolved", "rejected_input"]) assert.equal(status(reduceProgress([...base, finished(s)]), "research"), "stopped", s);
  assert.equal(status(reduceProgress([...base, finished("mystery")]), "research"), "finished_unclear", "an unrecognised status is never success");
  assert.equal(status(reduceProgress([...base, R("run_finished", "Run finished")]), "research"), "finished_unclear");
});

test("ledger_finished means the ledger was built, not that every check succeeded", () => {
  const okLine = [...identity, ...research, finished("complete"), ...evidence];
  assert.equal(status(reduceProgress(okLine), "evidence"), "succeeded");
  const failed = evidence.map((e) => (e.kind === "normalization_finished" ? E("normalization_finished", "Normalization failed (llm_timeout): 0 candidate claims") : e));
  const p = reduceProgress([...identity, ...research, finished("complete"), ...failed]);
  assert.equal(status(p, "evidence"), "finished_problem");
  assert.match(p.nodes.find((n) => n.id === "evidence")!.note ?? "", /Normalization failed \(llm_timeout\)/);
  const noSupport = evidence.filter((e) => e.kind !== "semantic_check_finished");
  assert.equal(status(reduceProgress([...identity, ...research, finished("complete"), ...noSupport]), "evidence"), "finished_unclear", "a missing check is not a pass");
  const checking = reduceProgress([...identity, ...research, finished("complete"), ...evidence.slice(0, 3)]);
  assert.equal(status(checking, "evidence"), "active");
});

test("saving succeeds only on the terminal 'complete'; a failure after 'saving' stops there", () => {
  const all = [...identity, ...research, finished("partial"), ...evidence, saving];
  assert.equal(status(reduceProgress(all), "saving"), "active");
  const done: TerminalLine = { type: "complete", shareId: "abc", path: "/g/abc", metrics: {} };
  const p = reduceProgress(all, done);
  assert.equal(status(p, "saving"), "succeeded");
  assert.equal(status(p, "research"), "finished_unresolved", "completion does not rewrite how research ended");
  const failed = reduceProgress(all, { type: "error", code: "persistence_failed", message: "The guide could not be saved", });
  assert.equal(status(failed, "saving"), "stopped");
});

test("an interrupted stream marks where the connection ended and claims nothing about what happened after", () => {
  const p = reduceProgress([...identity, ...research], { type: "interrupted" });
  assert.equal(status(p, "research"), "connection_lost", "the server may have carried on: this is not 'stopped'");
  assert.match(p.nodes.find((n) => n.id === "research")!.note ?? "", /connection ended/i);
  // a user's own cancel and a server-reported cancel really are stops
  assert.equal(status(reduceProgress([...identity, ...research], { type: "cancelled", message: "m" }), "research"), "stopped");
  assert.equal(status(p, "evidence"), "waiting");
  assert.equal(status(p, "saving"), "waiting");
});

test("open questions are readable and kept provisional; nothing is numbered as a percentage", () => {
  assert.equal(readableGap("Production: components_missing:eligibility_gates,certifications,paid_tiers"), "Production: not yet established: eligibility gates, certifications, paid tiers");
  assert.equal(readableGap("Cost: no_supported_evidence"), "Cost: no supported evidence");
  assert.equal(readableGap("Managed OAuth: composio_disabled"), "Managed OAuth: composio disabled");
  const p = reduceProgress([...identity, ...research]);
  assert.deepEqual(p.gaps, ["Production: not yet established: eligibility gates, certifications, paid tiers"]);
  assert.ok(!("percent" in p) && !("eta" in p) && !("progress" in p));
});

test("the connection note counts every received line, not only heartbeats", () => {
  assert.deepEqual(connection(null, 10_000), { state: "waiting", seconds: 0 });
  assert.deepEqual(connection(7_000, 10_000), { state: "live", seconds: 3 });
  assert.deepEqual(connection(10_000 - 40_000, 10_000), { state: "quiet", seconds: 40 });
});

test("a run cannot be started twice while one is active", () => {
  assert.equal(canStart("running"), false);
  assert.equal(canStart("idle"), true);
  assert.equal(canStart("ended"), true);
});

test("every terminal outcome has its own honest presentation; interruption never says no guide exists", () => {
  const t = (x: unknown) => describeOutcome(x as never);
  assert.match(t({ type: "complete", shareId: "a", path: "/g/a", metrics: {} }).title, /Guide saved/);
  assert.match(t({ type: "curated", path: "/guides/gmail", name: "Gmail" }).title, /reviewed guide exists/i);
  assert.equal(t({ type: "disambiguation", message: "Which one?", choices: [] }).tone, "info");
  assert.match(t({ type: "no_guide", category: "rejected_input", message: "m" }).title, /can.t be researched/i);
  assert.match(t({ type: "no_guide", category: "not_verified", message: "m" }).title, /verify/i);
  assert.match(t({ type: "no_guide", category: "lookup_failed", message: "m" }).title, /lookup/i);
  assert.match(t({ type: "no_guide", category: "site_unreachable", message: "m" }).title, /retriev/i);
  assert.match(t({ type: "refused", reason: "generation_disabled", message: "m" }).title, /switched off/i);
  assert.match(t({ type: "refused", reason: "visitor_day_limit", message: "m" }).title, /limit/i);
  assert.match(t({ type: "refused", reason: "concurrency_limit", message: "m" }).title, /limit/i);
  assert.match(t({ type: "refused", reason: "daily_budget", message: "m" }).title, /budget/i);
  assert.match(t({ type: "refused", reason: "limits_unavailable", message: "m" }).title, /limits/i);
  assert.match(t({ type: "refused", reason: "something_new", message: "m" }).title, /not started/i);
  assert.match(t({ type: "cancelled", message: "m" }).title, /cancel/i);
  assert.match(t({ type: "error", code: "persistence_failed", message: "m" }).title, /saved/i);
  assert.match(t({ type: "error", code: "deadline", message: "m" }).title, /time limit/i);
  const i = t({ type: "interrupted" });
  assert.match(i.body, /could not be confirmed|can.t tell whether a guide was saved/i);
  assert.doesNotMatch(`${i.title} ${i.body}`, /no guide (was|has been|exists)|there is no guide|nothing was saved/i, "the server may have saved a guide after the connection was lost");
  assert.match(i.body, /new research run/i);
  assert.match(t({ type: "request_failed", message: "x", reachable: false }).title, /reach/i);
  assert.equal(t({ type: "refused", reason: "visitor_hour_limit", message: "Server words." }).body, "Server words.", "the server's own message is kept");
});
