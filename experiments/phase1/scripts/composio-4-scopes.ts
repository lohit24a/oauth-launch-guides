// E1-4 / E1-6: scope listing, grant contexts, recommended scopes, coverage (including coverage of the MANAGED app's available scopes).
import fs from "node:fs";
import path from "node:path";
import { composio, shape, composioRequestCount } from "./composio-client.ts";
import { EVIDENCE_DIR } from "./lib.ts";

const bundles: Record<string, Record<string, string[]>> = {
  gmail: { send_only: ["GMAIL_SEND_EMAIL"], read_only: ["GMAIL_FETCH_EMAILS", "GMAIL_LIST_LABELS"], read_modify: ["GMAIL_FETCH_EMAILS", "GMAIL_ADD_LABEL_TO_EMAIL", "GMAIL_MOVE_TO_TRASH"] },
  slack: { post_message: ["SLACK_CHAT_POST_MESSAGE"], read_history: ["SLACK_FETCH_CONVERSATION_HISTORY"], post_and_search: ["SLACK_CHAT_POST_MESSAGE", "SLACK_SEARCH_ALL"] },
  github: { create_issue: ["GITHUB_CREATE_AN_ISSUE"], close_issue: ["GITHUB_CLOSE_ISSUE"], issue_and_labels: ["GITHUB_CREATE_AN_ISSUE", "GITHUB_ADD_LABELS_TO_AN_ISSUE"] },
};
const out: Record<string, unknown> = {};

function managedAvailable(slug: string): string[] {
  const j = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "composio", `E-1-2-${slug}.json`), "utf8")) as { response: { composio_managed_auth?: Array<{ is_default: boolean; scopes?: { available?: string[] } }> } };
  return (j.response.composio_managed_auth ?? []).find((m) => m.is_default)?.scopes?.available ?? [];
}

for (const slug of Object.keys(bundles)) {
  const rec: Record<string, unknown> = {};
  const list = await composio(`E-1-4-${slug}-scopes`, "composio-scope-list", "GET", `/api/v3.1/toolkits/${slug}/scopes`);
  const lj = list.json as { scopes?: unknown[]; toolkit_version?: string } | null;
  console.log(slug, "scopes list:", list.status, list.elapsedMs + "ms", "count", lj?.scopes?.length, "version", lj?.toolkit_version, JSON.stringify(shape(lj, 3)).slice(0, 500));
  rec["scopeListCount"] = lj?.scopes?.length ?? null;

  const gc = await composio(`E-1-4-${slug}-grant-context`, "composio-grant-context", "GET", `/api/v3.1/toolkits/${slug}/scopes/grant_context`);
  console.log(slug, "grant_context:", gc.status, JSON.stringify(gc.json).slice(0, 400));
  rec["grantContext"] = gc.json;

  for (const [name, tools] of Object.entries(bundles[slug]!)) {
    const rc = await composio(`E-1-4-${slug}-rec-${name}`, "composio-scopes-recommended", "POST", `/api/v3.1/toolkits/${slug}/scopes/recommended`, { tools });
    const j = rc.json as { scopes?: { least_privilege?: string[]; fewest?: string[]; conditional?: unknown[] }; error?: unknown } | null;
    console.log(slug, name, "recommended:", rc.status, rc.elapsedMs + "ms", "least_privilege=", JSON.stringify(j?.scopes?.least_privilege), "fewest=", JSON.stringify(j?.scopes?.fewest), "conditional=", j?.scopes?.conditional?.length, j?.error ? JSON.stringify(j.error).slice(0, 200) : "");
    rec[`rec_${name}`] = j?.scopes ?? j;
  }
  // coverage of the first bundle's least-privilege scopes, and of the managed app's available scopes
  const first = Object.keys(bundles[slug]!)[0]!;
  const lp = ((rec[`rec_${first}`] as { least_privilege?: string[] } | null)?.least_privilege) ?? [];
  const cov1 = await composio(`E-1-4-${slug}-cov-${first}`, "composio-scope-coverage", "POST", `/api/v3.1/toolkits/${slug}/scopes/coverage`, { scopes: lp });
  const c1 = cov1.json as { covered_tools?: string[]; partially_covered_tools?: unknown[] } | null;
  console.log(slug, "coverage of", first, "scopes", JSON.stringify(lp), "->", cov1.status, "covered", c1?.covered_tools?.length, "partial", c1?.partially_covered_tools?.length);
  rec["cov_first"] = { scopes: lp, covered: c1?.covered_tools?.length ?? null, partial: c1?.partially_covered_tools?.length ?? null };

  const managed = managedAvailable(slug);
  const cov2 = await composio(`E-1-4-${slug}-cov-managed`, "composio-scope-coverage-managed", "POST", `/api/v3.1/toolkits/${slug}/scopes/coverage`, { scopes: managed });
  const c2 = cov2.json as { covered_tools?: string[]; partially_covered_tools?: unknown[] } | null;
  console.log(slug, "coverage of MANAGED available scopes (", managed.length, ") ->", cov2.status, "covered", c2?.covered_tools?.length, "partial", c2?.partially_covered_tools?.length);
  rec["cov_managed"] = { scopeCount: managed.length, covered: c2?.covered_tools?.length ?? null, partial: c2?.partially_covered_tools?.length ?? null, coveredSample: (c2?.covered_tools ?? []).slice(0, 8) };
  out[slug] = rec;
}
// single determinism repeat (Gmail recommended read_modify)
const again = await composio("E-1-4-gmail-rec-read_modify-repeat", "composio-scopes-recommended-repeat", "POST", "/api/v3.1/toolkits/gmail/scopes/recommended", { tools: bundles["gmail"]!["read_modify"] });
const same = JSON.stringify((again.json as { scopes?: unknown } | null)?.scopes) === JSON.stringify(((out["gmail"] as Record<string, unknown>)["rec_read_modify"]));
console.log("determinism (gmail read_modify repeat identical scopes object):", same);
out["determinismGmailReadModify"] = same;
fs.writeFileSync(path.join(EVIDENCE_DIR, "composio", "scope-results.json"), JSON.stringify(out, null, 1));
console.log("composio requests used:", composioRequestCount());
