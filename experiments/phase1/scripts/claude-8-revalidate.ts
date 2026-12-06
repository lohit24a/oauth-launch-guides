// Free re-validation of saved normalization output with the current validators (no paid call).
import fs from "node:fs";
import path from "node:path";
import { validateClaims, type Context, type SourceInfo } from "../src/packet/validate.ts";
import { EVIDENCE_DIR, PACKET_DIR, emit } from "./lib.ts";

const rd = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
for (const m of process.argv.slice(2)) {
  const j = rd(path.join(EVIDENCE_DIR, "claude", `E-2-8-${m}.json`)) as { rawClaims: unknown[]; sources: string[] };
  const sources = new Map<string, SourceInfo>();
  for (const id of j.sources) {
    const s = rd(path.join(PACKET_DIR, `${id}.json`)) as { text: string; sourceClass: SourceInfo["sourceClass"]; url: string };
    sources.set(id, { id, text: s.text.slice(0, 24_000), sourceClass: s.url.includes("ComposioHQ/composio/issues") ? "third-party" : s.sourceClass });
  }
  const gm = rd(path.join(EVIDENCE_DIR, "composio", "E-1-2-gmail.json")).response;
  const managedGm = (gm.composio_managed_auth ?? []).find((x: any) => x.is_default)?.scopes?.available?.length;
  const ctx: Context = { sources, observations: new Map([
    ["E-1-2-gmail", { id: "E-1-2-gmail", numberKeys: [String(gm.meta.tools_count), String(gm.meta.triggers_count), String(managedGm)] }],
    ["E-1-4-gmail-rec-send_only", { id: "E-1-4-gmail-rec-send_only", numberKeys: ["3"] }],
    ["E-1-7-mastodon-slug", { id: "E-1-7-mastodon-slug", numberKeys: ["404", "date:2026-12-06"] }],
    ["E-2-6-native-fetch", { id: "E-2-6-native-fetch", numberKeys: ["63"] }],
  ]) };
  const v = validateClaims({ claims: j.rawClaims }, ctx);
  const byLayer: Record<string, number> = {};
  for (const x of v.rejections) byLayer[`L${x.layer}:${x.code}:${x.detail}`] = (byLayer[`L${x.layer}:${x.code}:${x.detail}`] ?? 0) + 1;
  console.log(`[${m}] total=${j.rawClaims.length} accepted=${v.accepted.length} rejected=${v.rejections.length}`, JSON.stringify(byLayer));
  emit({ id: `E-2-8-${m}-revalidated`, experiment: "strict-json-normalization-revalidation", provider: "local", target: `saved output E-2-8-${m}`, method: "LOCAL", sanitizedInput: {}, elapsedMs: 0, status: "local", responseExcerpt: `accepted=${v.accepted.length}/${j.rawClaims.length}`, outcome: JSON.stringify(byLayer), data: { accepted: v.accepted.length, rejections: v.rejections } });
}
