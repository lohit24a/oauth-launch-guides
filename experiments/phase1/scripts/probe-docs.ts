// Retrieve the provider documentation pages that document each probe target, and report which endpoint strings they contain.
import { SourceStore } from "../src/packet/source.ts";
import { keep } from "./lib.ts";

const docs: Array<[string, string, string[]]> = [
  ["https://developers.google.com/identity/openid-connect/openid-connect", "google-oidc", ["accounts.google.com/.well-known/openid-configuration"]],
  ["https://developers.google.com/identity/protocols/oauth2/web-server", "google-web-server", ["accounts.google.com/o/oauth2/v2/auth"]],
  ["https://docs.slack.dev/authentication/installing-with-oauth/", "slack-oauth", ["slack.com/oauth/v2/authorize"]],
  ["https://docs.slack.dev/authentication/sign-in-with-slack/", "slack-siws", ["openid-configuration", "slack.com/openid/connect/authorize"]],
  ["https://docs.slack.dev/reference/methods/apps.manifest.validate", "slack-manifest-validate", ["apps.manifest.validate", "token"]],
  ["https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps", "github-authorize", ["github.com/login/oauth/authorize"]],
  ["https://docs.joinmastodon.org/spec/oauth/", "mastodon-oauth", [".well-known/oauth-authorization-server", "/oauth/authorize"]],
  ["https://docs.joinmastodon.org/methods/apps/", "mastodon-apps", ["/api/v1/apps"]],
];
const store = new SourceStore();
for (const [url, name, needles] of docs) {
  try {
    const s = await store.fetch(url, { requestedBy: "probe-docs" });
    keep(s);
    const hits = needles.map((n) => `${n}=${s.text.includes(n)}`);
    console.log(`${name.padEnd(24)} ${s.httpStatus} ${s.id} ${s.sourceType} text=${s.textBytes} ${hits.join(" ")}`);
  } catch (e) { console.log(name, "ERR", (e as { reason?: string }).reason ?? (e as Error).message); }
}
