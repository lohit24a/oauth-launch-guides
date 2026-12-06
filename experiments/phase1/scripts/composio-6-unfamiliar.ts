// E1-7: is the candidate unfamiliar app outside Composio's catalog? Absence is recorded as absence only.
import { composio } from "./composio-client.ts";

for (const name of ["mastodon", "bluesky", "lichess", "withings"]) {
  const d = await composio(`E-1-7-${name}-slug`, "composio-unfamiliar-slug-probe", "GET", `/api/v3.1/toolkits/${name}`);
  const s = await composio(`E-1-7-${name}-search`, "composio-unfamiliar-search", "GET", `/api/v3.1/toolkits?search=${name}&limit=10`);
  const sj = s.json as { items?: Array<{ slug?: string; name?: string }>; total_items?: number } | null;
  console.log(name, "| slug probe:", d.status, typeof d.json === "object" && d.json ? JSON.stringify((d.json as { error?: { slug?: string; message?: string } }).error ?? "found").slice(0, 120) : "", "| search:", s.status, "total", sj?.total_items, (sj?.items ?? []).map((i) => i.slug).join(","));
}
