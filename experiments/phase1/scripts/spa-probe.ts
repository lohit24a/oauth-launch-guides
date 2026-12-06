// E2-6: find a public documentation page whose raw HTML lacks the main content (JS-rendered).
import { SourceStore } from "../src/packet/source.ts";
import { keep } from "./lib.ts";

const store = new SourceStore();
const cands: Array<[string, string]> = [
  ["salesforce-oauth-docs", "https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/intro_oauth_and_connected_apps.htm"],
  ["atlassian-rest-v3-issues", "https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/"],
  ["salesforce-identity-docs", "https://help.salesforce.com/s/articleView?id=sf.connected_app_create_basics.htm&type=5"],
];
for (const [name, url] of cands) {
  try {
    const s = await store.fetch(url, { requestedBy: "E2-6", timeoutMs: 15_000 });
    keep(s);
    console.log(JSON.stringify({ name, status: s.httpStatus, type: s.sourceType, bodyBytes: s.bodyBytes, textBytes: s.textBytes, ratio: s.textToBodyRatio, id: s.id, finalUrl: s.finalUrl === s.url ? undefined : s.finalUrl, head: s.text.slice(0, 220).replace(/\s+/g, " ") }));
  } catch (e) {
    console.log(JSON.stringify({ name, err: (e as { reason?: string }).reason ?? (e as Error).message }));
  }
}
