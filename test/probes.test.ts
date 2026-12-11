import { test } from "node:test";
import assert from "node:assert/strict";
import { standardOriginCandidates, documentedCandidates, advertisedCandidates, type OfficialText } from "../src/lib/probes/derive.ts";
import { runProbe, confirmIssuer, selectProbes } from "../src/lib/probes/run.ts";
import { describeOutcome } from "../src/lib/probes/observe.ts";
import { RunGovernor } from "../src/lib/net/governor.ts";
import { defaultLimits } from "../src/lib/research/limits.ts";
import type { ProbeCandidate, ProbeObservation } from "../src/lib/research/types.ts";
import { startSite } from "./helpers/site.ts";
import { FakeLlm, reply, fence } from "./helpers/llm.ts";

const official = (id: string, text: string): OfficialText => ({ id, text });

test("candidate origins produce RFC 8414 and OIDC probes labelled candidate-origin, never confirmed issuers", () => {
  const c = standardOriginCandidates(["https://provider.test", "https://api.provider.test"]);
  assert.equal(c.length, 4);
  for (const x of c) { assert.equal(x.issuerStatus, "candidate-origin"); assert.equal(x.basis, "derived-from-candidate-origin"); }
  assert.ok(c.some((x) => x.kind === "rfc8414" && x.url === "https://provider.test/.well-known/oauth-authorization-server"));
  assert.ok(c.some((x) => x.kind === "oidc" && x.url === "https://api.provider.test/.well-known/openid-configuration"));
});

test("documented endpoints are extracted literally from official text; nothing is invented", () => {
  const text = [
    "Discovery document: https://login.provider.test/.well-known/openid-configuration",
    "The authorization endpoint is https://provider.test/oauth/authorize and tokens are issued at https://provider.test/oauth/token.",
    'issuer: "https://login.provider.test"',
    "To get started, create a new application at https://provider.test/developer/apps.",
  ].join("\n");
  const c = documentedCandidates([official("src_a", text)]);
  const kinds = c.map((x) => `${x.kind}:${x.url}:${x.issuerStatus}`);
  assert.ok(kinds.includes("oidc:https://login.provider.test/.well-known/openid-configuration:documented"));
  assert.ok(kinds.some((k) => k.startsWith("authorize-dummy:") && k.includes("https://provider.test/oauth/authorize")));
  assert.ok(kinds.includes("rfc8414:https://login.provider.test/.well-known/oauth-authorization-server:documented"), "documented issuer derives the RFC 8414 URL");
  assert.ok(c.some((x) => x.kind === "console" && x.url === "https://provider.test/developer/apps"));
  assert.ok(c.every((x) => x.documentedIn === "src_a"));
  assert.ok(!c.some((x) => x.url.includes("/oauth/token")), "token endpoints are never probed");
  assert.deepEqual(documentedCandidates([official("src_b", "No endpoints are mentioned here. See our blog.")]), []);
});

test("issuer confirmation requires a valid RFC 8414 issuer match AND supporting evidence", () => {
  const meta = { issuer: "https://provider.test/", authorization_endpoint: "https://provider.test/oauth/authorize", token_endpoint: "https://provider.test/oauth/token" };
  assert.equal(confirmIssuer(meta, "https://provider.test", ["authorization endpoint https://provider.test/oauth/authorize"]).issuerStatus, "confirmed");
  assert.equal(confirmIssuer(meta, "https://provider.test", ["nothing relevant here"]).issuerStatus, "unconfirmed");
  assert.equal(confirmIssuer({ ...meta, issuer: "https://elsewhere.test" }, "https://provider.test", ["authorization endpoint https://provider.test/oauth/authorize"]).issuerStatus, "unconfirmed", "issuer mismatch is invalid");
  assert.equal(confirmIssuer(meta, "https://provider.test", ["issuer https://provider.test"], true).issuerStatus, "confirmed", "documented issuer + valid match");
});

test("a candidate-origin probe observes metadata but stays unconfirmed without evidence", async () => {
  const site = await startSite();
  const gov = new RunGovernor(defaultLimits(), { rules: site.rules, deps: site.deps });
  try {
    site.set("provider.test", "/.well-known/oauth-authorization-server", { headers: { "content-type": "application/json" }, body: JSON.stringify({ issuer: "https://provider.test", authorization_endpoint: "https://provider.test/oauth/authorize", token_endpoint: "https://provider.test/oauth/token" }) });
    const cand: ProbeCandidate = { id: "P1", kind: "rfc8414", url: site.url("provider.test", "/.well-known/oauth-authorization-server"), purpose: "standard discovery", basis: "derived-from-candidate-origin", issuer: "https://provider.test", issuerStatus: "candidate-origin" };
    const o = await runProbe(cand, { gov, secrets: [], officialTexts: ["unrelated official text"], obsId: "O-1" });
    assert.equal(o.status, 200);
    assert.equal(o.issuerStatus, "unconfirmed");
    const o2 = await runProbe(cand, { gov, secrets: [], officialTexts: ["see authorization endpoint https://provider.test/oauth/authorize"], obsId: "O-2" });
    assert.equal(o2.issuerStatus, "confirmed");
    assert.equal(o2.metadata?.["registration_endpoint_advertised"], undefined);
  } finally { gov.dispose(); await site.close(); }
});

test("advertised endpoints feed dependent probes only from CONFIRMED metadata; unconfirmed yields a recorded skip", () => {
  const obs = (status: ProbeObservation["issuerStatus"]): ProbeObservation => ({
    id: "O-1", candidateId: "P1", kind: "rfc8414", target: "https://provider.test/.well-known/oauth-authorization-server", method: "GET", basis: "derived-from-candidate-origin",
    issuerStatus: status, sanitizedInputs: {}, timestampUtc: "t", timestampIst: "t", elapsedMs: 1, status: 200, responseExcerpt: "", outcome: "", stoppingPoint: "", nextHumanAction: "",
    metadata: { issuer: "https://provider.test", authorization_endpoint: "https://provider.test/oauth/authorize" },
  });
  const ok = advertisedCandidates([obs("confirmed")]);
  assert.equal(ok.candidates.length, 1);
  assert.equal(ok.candidates[0]!.kind, "authorize-dummy");
  assert.equal(ok.candidates[0]!.basis, "advertised-by-confirmed-metadata");
  const no = advertisedCandidates([obs("unconfirmed")]);
  assert.equal(no.candidates.length, 0);
  assert.deepEqual(no.skipped.map((s) => s.reason), ["issuer_unconfirmed"]);
});

test("the dummy authorize probe sends only the dummy client, never follows an unsafe redirect, and is observed as-is", async () => {
  const site = await startSite();
  const gov = new RunGovernor(defaultLimits(), { rules: site.rules, deps: site.deps });
  try {
    site.set("provider.test", "/oauth/authorize", { body: "<html><body>Error: invalid_client unknown client</body></html>" });
    const cand: ProbeCandidate = { id: "P2", kind: "authorize-dummy", url: site.url("provider.test", "/oauth/authorize?client_id=oauth-launch-guides-dummy-client&redirect_uri=https%3A%2F%2Fexample.invalid%2Fcallback&response_type=code"), purpose: "dummy", basis: "documented-in-source", documentedIn: "src_a", issuerStatus: "not_applicable" };
    const o = await runProbe(cand, { gov, secrets: [], officialTexts: [], obsId: "O-3" });
    assert.equal(o.status, 200);
    assert.match(o.outcome, /does not prove registration/);
    assert.equal(o.sanitizedInputs["client_id"], "oauth-launch-guides-dummy-client");
    assert.ok(!("client_secret" in o.sanitizedInputs));
    // redirect to an internal host is refused and recorded, not followed
    site.set("provider.test", "/redir", { location: "http://169.254.169.254/latest/meta-data/" });
    const bad = await runProbe({ ...cand, id: "P3", url: site.url("provider.test", "/redir") }, { gov, secrets: [], officialTexts: [], obsId: "O-4" });
    assert.match(String(bad.status), /error:non_public_ip_literal/);
    assert.ok(!site.log.some((l) => l.host.startsWith("169.")));
  } finally { gov.dispose(); await site.close(); }
});

test("probe selection is code: every offered probe runs when they fit, so nothing the old model choice could pick is lost", () => {
  const offered: ProbeCandidate[] = ["a", "b", "c"].map((x, i) => ({ id: `P${i}`, kind: "authorize-dummy", url: `https://h${x}.test/oauth/authorize`, purpose: "x", basis: "documented-in-source", issuerStatus: "not_applicable" }));
  assert.deepEqual(selectProbes(offered, { maxProbes: 12, maxPerHost: 2 }).selected.map((x) => x.candidate.id), ["P0", "P1", "P2"]);
});

test("probe selection over the limit takes one of each kind first (console, authorization, metadata), within the per-host limit", () => {
  const c = (id: string, kind: ProbeCandidate["kind"], host: string): ProbeCandidate => ({ id, kind, url: `https://${host}/x`, purpose: id, basis: "documented-in-source", issuerStatus: "not_applicable" });
  const offered = [c("m1", "rfc8414", "a.test"), c("m2", "oidc", "a.test"), c("m3", "rfc8414", "b.test"), c("z1", "authorize-dummy", "c.test"), c("z2", "authorize-dummy", "d.test"), c("con", "console", "e.test")];
  const got = selectProbes(offered, { maxProbes: 3, maxPerHost: 2 });
  assert.deepEqual(got.selected.map((x) => x.candidate.id), ["con", "z1", "m1"]);
  assert.equal(got.dropped.length, 3);
  const oneHost = selectProbes([c("a1", "authorize-dummy", "a.test"), c("a2", "authorize-dummy", "a.test"), c("a3", "authorize-dummy", "a.test")], { maxProbes: 12, maxPerHost: 2 });
  assert.deepEqual(oneHost.selected.map((x) => x.candidate.id), ["a1", "a2"]);
});

// Probe wording may state only what the response shows (live finding 2026-12-07).
test("probe wording: a rejected dummy client does not imply that registration or approval is required", () => {
  const d = describeOutcome("authorize-dummy", 400, "text/html", "Error 400 invalid_client", "https://app.acme.com/oauth/authorize?client_id=x", null);
  const said = `${d.outcome} ${d.stoppingPoint} ${d.nextHumanAction}`;
  assert.match(d.stoppingPoint, /HTTP 400/);
  assert.doesNotMatch(said, /registration is required|if approved|real client/i);
  assert.match(d.nextHumanAction, /does not show/i);
});

test("probe wording: an HTTP 200 page is never described as a rejection or a reachable console", () => {
  const page = describeOutcome("authorize-dummy", 200, "text/html", "The Authorization header. 400 Bad Request is returned when", "https://docs.acme.com/Headers/Authorization", null);
  assert.doesNotMatch(`${page.outcome} ${page.stoppingPoint}`, /rejected|reports an error/i);
  const shell = describeOutcome("console", 200, "text/html", "Loading", "https://app.acme.com/app/settings", null);
  assert.doesNotMatch(shell.stoppingPoint, /console reachable/i);
  const meta = describeOutcome("rfc9728", 200, "application/json", "{}", "https://api.acme.com/.well-known/oauth-protected-resource", { resource: "https://api.acme.com" });
  assert.doesNotMatch(meta.nextHumanAction, /advertised endpoints/i);
});

test("a documentation placeholder host is never a probe destination (Mastodon docs: social.example)", () => {
  const text = "Your server is the issuer: https://social.example and users are sent to https://social.example/oauth/authorize to approve. See also https://mastodon.example/oauth/authorize, https://api.example.com/oauth/authorize and https://x.invalid/oauth/authorize. The real authorization endpoint is https://real.acme.test/oauth/authorize.";
  const hosts = documentedCandidates([{ id: "src_m", text }]).map((c) => new URL(c.url).hostname);
  assert.ok(hosts.length > 0 && hosts.every((h) => h === "real.acme.test"), hosts.join(","));
});
