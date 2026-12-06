// E1-8 / E2-2: direct retrieval into the source packet (discovery lane), with concurrency and dedup measurements.
import fs from "node:fs";
import path from "node:path";
import { SourceStore, type SourceRecord } from "../src/packet/source.ts";
import { EVIDENCE_DIR, emit, keep } from "./lib.ts";

const T: Record<string, string> = {
  "composio-pricing": "https://composio.dev/pricing/platform",
  "composio-rate-limits": "https://docs.composio.dev/reference/rate-limits",
  "composio-managed-vs-custom": "https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app",
  "composio-scopes-recommended-ref": "https://docs.composio.dev/reference/api-reference/toolkits/recommendToolkitScopes",
  "composio-terms": "https://composio.dev/terms",
  "composio-llms-txt": "https://docs.composio.dev/llms.txt",
  "google-restricted-scope-verification": "https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification",
  "google-unverified-apps": "https://support.google.com/cloud/answer/7454865",
  "slack-marketplace-criteria-2026-11-02": "https://docs.slack.dev/changelog/2026/11/02/slack-marketplace-submission-criteria/",
  "slack-changelog": "https://docs.slack.dev/changelog/",
  "github-expiring-tokens-2026-12-04": "https://github.blog/changelog/2026-12-04-require-expiring-user-tokens-for-new-github-apps-and-oauth-apps-ga-ga/",
  "github-redirect-fragments-2026-11-30": "https://github.blog/changelog/2026-11-30-deprecating-redirect-uri-fragments-for-oauth-and-github-apps/",
  "github-oauth-scopes": "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps",
  "mastodon-oauth-spec": "https://docs.joinmastodon.org/spec/oauth/",
  "mastodon-apps-method": "https://docs.joinmastodon.org/methods/apps/",
  "vercel-duration": "https://vercel.com/docs/functions/configuring-functions/duration",
  "vercel-hobby": "https://vercel.com/docs/plans/hobby",
  "vercel-limits": "https://vercel.com/docs/functions/limitations",
  "vercel-streaming": "https://vercel.com/docs/functions/streaming-functions",
  "vercel-fair-use": "https://vercel.com/docs/limits/fair-use-guidelines",
  "vercel-terms": "https://vercel.com/legal/terms",
  "claude-pricing": "https://platform.claude.com/docs/en/about-claude/pricing",
  "claude-web-search": "https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool",
  "claude-web-fetch": "https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool",
  "claude-structured-outputs": "https://platform.claude.com/docs/en/build-with-claude/structured-outputs",
  "atlassian-oauth-3lo-spa-candidate": "https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/",
};
const only = process.argv.slice(2);
const names = only.length ? only : Object.keys(T);

async function pool<A, B>(items: A[], n: number, f: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]!); } }));
  return out;
}

const store = new SourceStore();
const t0 = performance.now();
const rows = await pool(names, 4, async (name) => {
  const url = T[name]!;
  try {
    const s = await store.fetch(url, { requestedBy: `retrieve:${name}` });
    keep(s);
    return { name, id: s.id, status: s.httpStatus, cls: s.sourceClass, type: s.sourceType, bodyBytes: s.bodyBytes, textBytes: s.textBytes, ratio: s.textToBodyRatio, ms: s.provenance.elapsedMs, final: s.finalUrl === s.url ? "" : s.finalUrl, trunc: s.truncated };
  } catch (e) {
    return { name, id: "-", status: `ERR:${(e as { reason?: string }).reason ?? (e as Error).message}`, cls: "-", type: "-", bodyBytes: 0, textBytes: 0, ratio: 0, ms: 0, final: "", trunc: false };
  }
});
const wall = Math.round(performance.now() - t0);
for (const r of rows) console.log(`${r.name.padEnd(38)} ${String(r.status).padEnd(12)} ${r.id} ${r.cls.padEnd(10)} ${r.type.padEnd(8)} body=${r.bodyBytes} text=${r.textBytes} ratio=${r.ratio} ${r.ms}ms ${r.final}`);
console.log("network calls", store.stats.networkCalls, "dedup hits", store.stats.dedupHits, "wall ms (pool of 4)", wall);
const prev = fs.existsSync(path.join(EVIDENCE_DIR, "retrieval-index.json")) ? (JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, "retrieval-index.json"), "utf8")) as Record<string, unknown>) : {};
for (const r of rows) prev[r.name] = { url: T[r.name], ...r };
fs.writeFileSync(path.join(EVIDENCE_DIR, "retrieval-index.json"), JSON.stringify(prev, null, 1));
emit({
  id: `E-2-2-${Date.now()}`, experiment: "direct-retrieval-source-packet", provider: "multiple", target: `${rows.length} URLs`, method: "GET",
  sanitizedInput: { names }, elapsedMs: wall, status: "batch", responseExcerpt: rows.map((r) => `${r.name}=${r.status}`).join("; "),
  outcome: `fetched ${rows.length} URLs, networkCalls=${store.stats.networkCalls}, wall=${wall}ms`, evidenceRefs: rows.map((r) => r.id).filter((x) => x !== "-"),
});
