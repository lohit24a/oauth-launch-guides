// E2-10: policy status check against hand-written expectations, using the saved raw claims and the CURRENT validators.
import fs from "node:fs";
import path from "node:path";
import { validateClaims, type Context, type SourceInfo } from "../src/packet/validate.ts";
import { EVIDENCE_DIR, PACKET_DIR, emit } from "./lib.ts";

const rd = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
const exp: Array<[string, RegExp, string]> = [
  ["github-expiring-tokens (effective 2027-01-05)", /expiring (user )?(access )?tokens?/i, "upcoming"],
  ["github-redirect-fragments (effective 2027-02-01)", /fragment/i, "upcoming"],
  ["slack-low-usage-criteria (2026-11-02)", /low-usage|monthly active/i, "current"],
  ["slack-2025-threshold-5 (superseded by July 2026)", /\b5\b.*(workspace|install)|(workspace|install).*\b5\b/i, "superseded"],
];
const summary: Record<string, unknown> = {};
for (const m of ["haiku", "sonnet"]) {
  const j = rd(path.join(EVIDENCE_DIR, "claude", `E-2-8-${m}.json`)) as { rawClaims: unknown[]; sources: string[] };
  const sources = new Map<string, SourceInfo>();
  for (const id of j.sources) { const s = rd(path.join(PACKET_DIR, `${id}.json`)); sources.set(id, { id, text: s.text.slice(0, 24_000), sourceClass: s.url.includes("ComposioHQ/composio/issues") ? "third-party" : s.sourceClass }); }
  const ctx: Context = { sources, observations: new Map(["E-1-2-gmail", "E-1-4-gmail-rec-send_only", "E-1-7-mastodon-slug", "E-2-6-native-fetch"].map((id) => [id, { id, numberKeys: id === "E-1-2-gmail" ? ["61", "2", "11"] : id === "E-1-4-gmail-rec-send_only" ? ["3"] : id === "E-1-7-mastodon-slug" ? ["404", "date:2026-12-06"] : ["63"] }])) };
  const v = validateClaims({ claims: j.rawClaims }, ctx);
  const raw = j.rawClaims as Array<{ text: string; status: string; claimId: string }>;
  const rows = exp.map(([name, re, want]) => {
    const acc = v.accepted.filter((c) => re.test(c.text));
    const all = raw.filter((c) => re.test(c.text));
    return { name, expected: want, acceptedStatuses: acc.map((c) => c.status), rawStatuses: all.map((c) => c.status) };
  });
  summary[m] = rows;
  console.log(`[${m}]`);
  for (const r of rows) console.log(`  ${r.name}: expected=${r.expected} accepted=${JSON.stringify(r.acceptedStatuses)} raw(any validation)=${JSON.stringify(r.rawStatuses)}`);
}
emit({ id: "E-2-10-policy-status", experiment: "policy-applicability-check", provider: "local", target: "saved normalization outputs", method: "LOCAL", sanitizedInput: {}, elapsedMs: 0, status: "local", responseExcerpt: JSON.stringify(summary).slice(0, 480), outcome: "hand-written expectations vs model status labels, current validators", data: summary });
