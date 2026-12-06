// E2-3 (llms.txt), E2-4 (auth.md), E2-6 candidates (JS-rendered pages). Content is read as untrusted data only.
import { SourceStore } from "../src/packet/source.ts";
import { emit, keep } from "./lib.ts";

const store = new SourceStore();
const hosts: Record<string, string[]> = {
  google: ["https://developers.google.com", "https://accounts.google.com"],
  slack: ["https://docs.slack.dev", "https://slack.com"],
  github: ["https://docs.github.com", "https://github.com"],
  mastodon: ["https://docs.joinmastodon.org", "https://mastodon.social"],
};
const rows: Array<Record<string, unknown>> = [];
async function probe(kind: "llms.txt" | "auth.md", provider: string, base: string) {
  const url = `${base}/${kind}`;
  try {
    const s = await store.fetch(url, { requestedBy: `E2-${kind === "llms.txt" ? 3 : 4}`, timeoutMs: 10_000, maxBytes: 1_048_576 });
    const looksReal = s.sourceType !== "html" && s.httpStatus === 200 && s.text.length > 20;
    if (looksReal) keep(s);
    rows.push({ kind, provider, url, status: s.httpStatus, type: s.sourceType, contentType: s.contentType, bytes: s.bodyBytes, looksReal, finalUrl: s.finalUrl === s.url ? undefined : s.finalUrl, head: looksReal ? s.text.slice(0, 80).replace(/\s+/g, " ") : undefined, id: looksReal ? s.id : undefined });
  } catch (e) {
    rows.push({ kind, provider, url, status: `ERR:${(e as { reason?: string }).reason ?? (e as Error).message}`, looksReal: false });
  }
}
for (const [provider, bases] of Object.entries(hosts)) for (const b of bases) for (const k of ["llms.txt", "auth.md"] as const) await probe(k, provider, b);

// JS-rendered page candidates: raw HTML text-to-body ratio and presence of a main-content marker
const spa: Array<[string, string]> = [
  ["meta-facebook-login-docs", "https://developers.facebook.com/docs/facebook-login/guides/access-tokens/"],
  ["google-oauth-playground", "https://developers.google.com/oauthplayground/"],
  ["slack-api-apps-console", "https://api.slack.com/apps"],
  ["github-new-oauth-app-console", "https://github.com/settings/applications/new"],
  ["google-cloud-consent-console", "https://console.cloud.google.com/apis/credentials/consent"],
];
for (const [name, url] of spa) {
  try {
    const s = await store.fetch(url, { requestedBy: "E2-6", timeoutMs: 15_000 });
    keep(s);
    rows.push({ kind: "spa-candidate", name, url, status: s.httpStatus, type: s.sourceType, bodyBytes: s.bodyBytes, textBytes: s.textBytes, ratio: s.textToBodyRatio, finalUrl: s.finalUrl === s.url ? undefined : s.finalUrl, head: s.text.slice(0, 160).replace(/\s+/g, " "), id: s.id });
  } catch (e) {
    rows.push({ kind: "spa-candidate", name, url, status: `ERR:${(e as { reason?: string }).reason ?? (e as Error).message}` });
  }
}
for (const r of rows) console.log(JSON.stringify(r));
const llms = rows.filter((r) => r["kind"] === "llms.txt");
const auth = rows.filter((r) => r["kind"] === "auth.md");
console.log(`llms.txt real: ${llms.filter((r) => r["looksReal"]).length}/${llms.length}; auth.md real: ${auth.filter((r) => r["looksReal"]).length}/${auth.length}; network calls ${store.stats.networkCalls}`);
emit({
  id: "E-2-3-4-6", experiment: "llms-authmd-spa-probes", provider: "multiple", target: "well-known doc files + SPA candidates", method: "GET",
  sanitizedInput: { hosts }, elapsedMs: 0, status: "batch", responseExcerpt: `llms.txt ${llms.filter((r) => r["looksReal"]).length}/${llms.length}; auth.md ${auth.filter((r) => r["looksReal"]).length}/${auth.length}`,
  outcome: "see data", data: rows,
});
