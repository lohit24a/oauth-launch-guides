// Phase 1 path kept as a thin adapter over the promoted store (src/lib/sources/store.ts).
// The ONLY Phase 1-specific code here is the legacy hostname classifier and the `sourceClass` field that the
// historical scripts read. New code must use identity-scoped classification (src/lib/sources/classify.ts).
import {
  SourceStore as PromotedStore,
  type FetchOpts,
  type SourceRecord as PromotedRecord,
  type StoreOptions as PromotedOptions,
} from "../../../../src/lib/sources/store.ts";

export { normalizeUrl, sourceIdFor, htmlToText, saveSource, extractLinks } from "../../../../src/lib/sources/store.ts";
export type { SourceType, FetchOpts } from "../../../../src/lib/sources/store.ts";

export type SourceClass = "official" | "third-party" | "unknown";
export interface SourceRecord extends PromotedRecord { sourceClass: SourceClass }

const OFFICIAL_HOSTS = [
  "developers.google.com", "support.google.com", "accounts.google.com", "gmail.googleapis.com", "cloud.google.com",
  "www.googleapis.com", "docs.slack.dev", "api.slack.com", "slack.com", "docs.github.com", "github.blog", "github.com",
  "docs.composio.dev", "composio.dev", "backend.composio.dev", "platform.claude.com", "docs.anthropic.com", "claude.com",
  "vercel.com", "docs.joinmastodon.org", "joinmastodon.org", "atproto.com", "docs.bsky.app", "bsky.social",
  "lichess.org", "developer.atlassian.com", "developers.withings.com",
];
/** Legacy Phase 1 behavior (hostname allowlist). Deliberately NOT used by Phase 2A code. */
export function classifyHost(hostname: string): SourceClass {
  const h = hostname.toLowerCase();
  if (OFFICIAL_HOSTS.some((o) => h === o || h.endsWith("." + o))) return "official";
  if (["workos.com", "arxiv.org", "reddit.com", "stackoverflow.com", "medium.com", "dev.to"].some((o) => h === o || h.endsWith("." + o))) return "third-party";
  return "unknown";
}

export interface StoreOptions {
  rules?: PromotedOptions["rules"];
  deps?: PromotedOptions["deps"];
  classify?: (hostname: string) => SourceClass;
  maxTextBytes?: number;
}

export class SourceStore extends PromotedStore {
  private readonly legacyClassify: (hostname: string) => SourceClass;
  constructor(o: StoreOptions = {}) {
    super({ rules: o.rules, deps: o.deps, maxTextBytes: o.maxTextBytes });
    this.legacyClassify = o.classify ?? classifyHost;
  }
  override fetch(url: string, opts: FetchOpts = {}): Promise<SourceRecord> {
    return super.fetch(url, opts).then((r) => ({ ...r, sourceClass: this.legacyClassify(new URL(r.finalUrl).hostname) }));
  }
}
