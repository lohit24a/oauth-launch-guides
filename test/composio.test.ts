import { test } from "node:test";
import assert from "node:assert/strict";
import { lookupComposio } from "../src/lib/composio/metadata.ts";
import { RunGovernor } from "../src/lib/net/governor.ts";
import { defaultLimits } from "../src/lib/research/limits.ts";
import type { ServiceRoute } from "../src/lib/net/policy.ts";
import { startSite, type Site } from "./helpers/site.ts";

const routes: ServiceRoute[] = [{ host: "composio.test", method: "GET", path: /^\/api\/v3\.1\/toolkits\/[A-Za-z0-9_-]+$/ }];
function setup(site: Site, hardMs = 5000) {
  const l = defaultLimits(); l.deadlineHardMs = hardMs;
  const gov = new RunGovernor(l, { rules: site.rules, deps: site.deps });
  const opts = (over: Record<string, unknown> = {}) => ({ enabled: true, apiKey: "KEY-NOT-A-REAL-SECRET", baseUrl: site.url("composio.test", "").replace(/\/$/, ""), rules: site.serviceRules, routes, ...over });
  return { gov, opts };
}

test("disabled by default: no network, an explicit reason, never fatal", async () => {
  const site = await startSite();
  const { gov } = setup(site);
  try {
    const r = await lookupComposio({ canonicalName: "Lichess" }, gov, { enabled: false });
    assert.equal(r.status, "disabled");
    assert.match(r.reason, /reuse_rights_unresolved/);
    assert.equal(site.log.length, 0);
    assert.equal(gov.counters().http.total, 0);
  } finally { gov.dispose(); await site.close(); }
});

test("enabled without an API key is skipped, not an error", async () => {
  const site = await startSite();
  const { gov, opts } = setup(site);
  try {
    const r = await lookupComposio({ canonicalName: "Lichess" }, gov, opts({ apiKey: undefined }));
    assert.equal(r.status, "skipped");
    assert.equal(site.log.length, 0);
  } finally { gov.dispose(); await site.close(); }
});

test("a found toolkit yields only minimal derived facts; raw metadata is never returned", async () => {
  const site = await startSite();
  const { gov, opts } = setup(site);
  try {
    site.set("composio.test", "/api/v3.1/toolkits/google_calendar", { headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: "google_calendar", meta: { tools_count: 40, triggers_count: 3, description: "RAW-DESCRIPTION-MUST-NOT-LEAK" }, composio_managed_auth_schemes: ["OAUTH2"], auth_config_details: [{ all_scopes: ["RAW-SCOPE-MUST-NOT-LEAK"] }] }) });
    const r = await lookupComposio({ canonicalName: "Google Calendar" }, gov, opts());
    assert.equal(r.status, "ok");
    assert.equal(r.found, true);
    assert.equal(r.toolsCount, 40);
    assert.equal(r.triggersCount, 3);
    assert.deepEqual(r.authSchemes, ["OAUTH2"]);
    assert.ok(!JSON.stringify(r).includes("MUST-NOT-LEAK"));
    assert.equal(site.log[0]!.headers["x-api-key"], "KEY-NOT-A-REAL-SECRET");
    assert.equal(site.log[0]!.method, "GET");
  } finally { gov.dispose(); await site.close(); }
});

test("a missing toolkit is 'not in catalog', which is not evidence that OAuth is unsupported", async () => {
  const site = await startSite();
  const { gov, opts } = setup(site);
  try {
    site.set("composio.test", "/api/v3.1/toolkits/lichess", { status: 404, headers: { "content-type": "application/json" }, body: JSON.stringify({ error: { slug: "Toolkit_ToolkitNotFound" } }) });
    const r = await lookupComposio({ canonicalName: "Lichess" }, gov, opts());
    assert.equal(r.status, "ok");
    assert.equal(r.found, false);
    assert.match(r.reason, /not_evidence_of_no_oauth/);
  } finally { gov.dispose(); await site.close(); }
});

test("server errors, malformed bodies, timeouts and redirects degrade to a controlled failure", { timeout: 8000 }, async () => {
  const site = await startSite();
  const { gov, opts } = setup(site, 400);
  try {
    site.set("composio.test", "/api/v3.1/toolkits/a1", { status: 500, body: "boom" });
    assert.equal((await lookupComposio({ canonicalName: "A1" }, gov, opts())).status, "failed");
    site.set("composio.test", "/api/v3.1/toolkits/a2", { headers: { "content-type": "application/json" }, body: "{not json" });
    assert.equal((await lookupComposio({ canonicalName: "A2" }, gov, opts())).status, "failed");
    site.set("composio.test", "/api/v3.1/toolkits/a3", { location: "http://evil.test/steal" });
    const red = await lookupComposio({ canonicalName: "A3" }, gov, opts());
    assert.equal(red.status, "failed");
    assert.ok(!site.log.some((l) => l.host === "evil.test"), "credentialed calls never follow redirects");
    site.set("composio.test", "/api/v3.1/toolkits/a4", { hang: true });
    const t = await lookupComposio({ canonicalName: "A4" }, gov, opts());
    assert.equal(t.status, "failed");
  } finally { gov.dispose(); await site.close(); }
});
