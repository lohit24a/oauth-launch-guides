// An open item closes only when the support check judges that a fully validated requirement claim establishes the same
// requirement on that route (owner safeguard, 2026-12-11): never on keywords, never from a rejected or exempting claim.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { gapChecks, openRoutes, gapClaim, gapRoutes } from "../src/lib/evidence/openItems.ts";
import type { SemanticReport } from "../src/lib/evidence/semantic.ts";
import type { OpenItem } from "../src/lib/research/types.ts";
import { gateClaim, resetClaimIds } from "./helpers/claims.ts";

beforeEach(() => resetClaimIds());
const item: OpenItem = { id: "req1", routes: ["own_test", "own_production"], kind: "approval", statement: "Apps must be certified before use." };
const report = (pairs: Array<[string, "yes" | "no" | "unclear"]>): SemanticReport => ({ status: "ok", checked: [], items: new Map(), pairs: new Map(pairs), usage: { inputTokens: 0, outputTokens: 0, usd: 0 }, elapsedMs: 0 });

test("every requirement claim on a matching route is offered to the check; exemptions and availability never are", () => {
  const review = gateClaim("mandatory_approval", "own_production", { requirement: "certification" });
  const exempt = gateClaim("no_approval_required", "own_production", {});
  const avail = gateClaim("route_available", "own_test", { mechanism: "oauth_app" });
  const checks = gapChecks([item], [review, exempt, avail]);
  assert.deepEqual(checks.map((c) => c.claimId), [review.id]);
});

test("a route closes only on a yes from the check for a validated claim; no, unclear, failed check or unvalidated claim leave it open", () => {
  const launch = gateClaim("mandatory_approval", "own_production", { requirement: "certification" });
  const checks = gapChecks([item], [launch]);
  const id = checks[0]!.id;
  assert.deepEqual(openRoutes(item, checks, report([[id, "yes"]]), [launch]), ["own_test"], "only the route the claim is about closes");
  assert.deepEqual(openRoutes(item, checks, report([[id, "no"]]), [launch]), item.routes);
  assert.deepEqual(openRoutes(item, checks, report([[id, "unclear"]]), [launch]), item.routes);
  assert.deepEqual(openRoutes(item, checks, { ...report([[id, "yes"]]), status: "failed" }, [launch]), item.routes);
  const unvalidated = { ...launch, validation: { ...launch.validation, outcome: "unvalidated" as const } };
  assert.deepEqual(openRoutes(item, checks, report([[id, "yes"]]), [unvalidated]), item.routes);
});

test("the gap claim names the kind, routes and page in plain words and never carries the rejected statement", () => {
  const c = gapClaim(item, 0, ["own_production"], "https://acme.test/docs/review?utm=1");
  assert.equal(c.topic, "unknown_gap");
  assert.match(c.text, /^An approval requirement for launch is mentioned on https:\/\/acme\.test\/docs\/review but could not be verified\.$/);
  assert.ok(!c.text.includes("certified"));
  assert.deepEqual(gapRoutes(c.gap), ["own_production"]);
  assert.deepEqual(gapRoutes("assessment_unavailable:truncated_output — x"), []);
});
