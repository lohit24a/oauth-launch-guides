// E2-2: measured concurrency (4 independent sources: parallel vs sequential, fresh stores) and real-network dedup.
import { SourceStore } from "../src/packet/source.ts";
import { emit } from "./lib.ts";

const urls = [
  "https://docs.slack.dev/changelog/2026/11/02/slack-marketplace-submission-criteria/",
  "https://github.blog/changelog/2026-12-04-require-expiring-user-tokens-for-new-github-apps-and-oauth-apps-ga-ga/",
  "https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification",
  "https://docs.joinmastodon.org/spec/oauth/",
];
const a = new SourceStore();
let t = performance.now();
const par = await Promise.all(urls.map((u) => a.fetch(u)));
const parMs = Math.round(performance.now() - t);
const b = new SourceStore();
t = performance.now();
const seq: Awaited<ReturnType<SourceStore["fetch"]>>[] = [];
for (const u of urls) seq.push(await b.fetch(u));
const seqMs = Math.round(performance.now() - t);
const c = new SourceStore();
t = performance.now();
const dd = await Promise.all([c.fetch(urls[0]!), c.fetch(urls[0]! + "#x"), c.fetch(urls[0]!), c.fetch(urls[0]!)]);
const ddMs = Math.round(performance.now() - t);
const sameIds = par.every((p, i) => p.id === seq[i]!.id);
const summary = { parallelMs: parMs, sequentialMs: seqMs, perSourceMs: par.map((p) => p.provenance.elapsedMs), idsStableAcrossStores: sameIds, dedup: { requests: 4, networkCalls: c.stats.networkCalls, dedupHits: c.stats.dedupHits, ms: ddMs, sameId: new Set(dd.map((d) => d.id)).size === 1 } };
console.log(JSON.stringify(summary));
emit({ id: "E-2-2-concurrency", experiment: "source-store-concurrency-dedup", provider: "multiple", target: "4 official docs", method: "GET", sanitizedInput: { urls }, elapsedMs: parMs, status: "local+network", responseExcerpt: JSON.stringify(summary).slice(0, 480), outcome: "measured wall-clock only; network latency varies per run", data: summary });
