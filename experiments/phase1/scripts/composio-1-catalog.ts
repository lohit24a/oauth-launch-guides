// E1-1 / E1-2: key works, rate-limit headers, toolkit identity + managed-auth metadata for gmail/slack/github.
import { composio, shape } from "./composio-client.ts";

const probe = await composio("E-1-1", "composio-access", "GET", "/api/v3.1/toolkits?limit=1");
console.log("E-1-1", probe.status, probe.elapsedMs + "ms", JSON.stringify(probe.headers));
console.log("catalog shape:", JSON.stringify(shape(probe.json, 3)).slice(0, 1200));

let n = 2;
for (const slug of ["gmail", "slack", "github"]) {
  const r = await composio(`E-1-2-${slug}`, "composio-toolkit-detail", "GET", `/api/v3.1/toolkits/${slug}`);
  console.log(`E-1-2-${slug}`, r.status, r.elapsedMs + "ms");
  console.log(JSON.stringify(shape(r.json, 3)).slice(0, 1500));
  n++;
}
