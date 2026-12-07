// Deterministic input gate. Rejected input causes zero network and zero paid calls.
import { DISCOVERY_RULES, validateUrl, type LaneRules } from "../net/policy.ts";

export type NormalizedInput =
  | { ok: true; kind: "name"; name: string }
  | { ok: true; kind: "url"; url: string }
  | { ok: false; reason: "empty" | "too_short" | "too_long" | "control_characters" | "no_letters_or_digits" | "unsupported_scheme" | "unsafe_url" | "malformed_url" };

const CONTROL = /[\u0000-\u001f\u007f]/;
const OTHER_SCHEME = /^(?:[a-z][a-z0-9+.-]*:\/\/|(?:javascript|data|file|vbscript|mailto|blob|about):)/i;
const BARE_DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?:[/?#]\S*)?$/i;

/** `rules` defaults to the production discovery rules; the same rules the run's network wrapper enforces are passed in. */
export function normalizeInput(raw: string, rules: LaneRules = DISCOVERY_RULES): NormalizedInput {
  const s = String(raw ?? "");
  if (CONTROL.test(s.trim())) return { ok: false, reason: "control_characters" };
  const t = s.trim();
  if (t.length === 0) return { ok: false, reason: "empty" };
  const isHttp = /^https?:\/\//i.test(t);
  if (!isHttp && OTHER_SCHEME.test(t)) return { ok: false, reason: "unsupported_scheme" };
  if (isHttp || BARE_DOMAIN.test(t)) {
    if (t.length > 2048) return { ok: false, reason: "too_long" };
    let url: URL;
    try { url = new URL(isHttp ? t : `https://${t}`); } catch { return { ok: false, reason: "malformed_url" }; }
    const v = validateUrl(url.toString(), rules);
    if (!v.ok) return { ok: false, reason: "unsafe_url" };
    return { ok: true, kind: "url", url: v.url.toString() };
  }
  const name = t.replace(/\s+/g, " ");
  if (name.length < 2) return { ok: false, reason: "too_short" };
  if (name.length > 80) return { ok: false, reason: "too_long" };
  if (!/[\p{L}\p{N}]/u.test(name)) return { ok: false, reason: "no_letters_or_digits" };
  return { ok: true, kind: "name", name };
}
