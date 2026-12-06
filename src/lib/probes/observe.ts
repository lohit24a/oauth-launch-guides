// Pure helpers that turn a probe response into a sanitized observation (shared by Phase 1 and Phase 2A runners).
export function summarizeMetadata(body: string): Record<string, unknown> | null {
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    const pick = ["issuer", "authorization_endpoint", "token_endpoint", "registration_endpoint", "revocation_endpoint", "jwks_uri", "userinfo_endpoint"];
    const out: Record<string, unknown> = {};
    for (const k of pick) if (k in j) out[k] = j[k];
    for (const k of ["scopes_supported", "response_types_supported", "grant_types_supported", "code_challenge_methods_supported", "token_endpoint_auth_methods_supported"]) if (Array.isArray(j[k])) out[`${k}_count`] = (j[k] as unknown[]).length;
    if (Array.isArray(j["scopes_supported"])) out["scopes_supported_sample"] = (j["scopes_supported"] as string[]).slice(0, 12);
    if ("registration_endpoint" in j) out["registration_endpoint_advertised"] = true;
    out["keys"] = Object.keys(j).slice(0, 40);
    return out;
  } catch { return null; }
}

export function visibleText(body: string): string {
  return body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, " ").replace(/\s+/g, " ").trim();
}

export function describeOutcome(kind: string, status: number, ctype: string, visible: string, finalUrl: string, meta: Record<string, unknown> | null): { outcome: string; stoppingPoint: string; nextHumanAction: string } {
  const low = visible.toLowerCase();
  if (kind === "rfc8414" || kind === "oidc" || kind === "rfc9728") {
    if (status === 200 && meta) {
      const issuerOk = typeof meta["issuer"] === "string" ? ` issuer=${meta["issuer"]}` : "";
      return { outcome: `observed: metadata document returned (${Object.keys(meta).length} summarized fields).${issuerOk}${meta["registration_endpoint_advertised"] ? " registration_endpoint advertised (not invoked)." : " no registration_endpoint advertised."}`, stoppingPoint: "none for discovery; registration/approval not established by this probe", nextHumanAction: "Use the advertised endpoints for human setup planning; verify scope and approval requirements in official docs." };
    }
    return { outcome: `observed: HTTP ${status} (${ctype || "no content-type"}); no parseable metadata. Absence of metadata is not evidence that OAuth is unsupported.`, stoppingPoint: "no discovery metadata at this documented/derived URL", nextHumanAction: "Rely on provider documentation for endpoints and registration steps." };
  }
  if (kind === "authorize-dummy") {
    const hint = low.length === 0 ? "visible text is EMPTY (JavaScript-rendered or blank page: the actual rejection message is not retrievable browser-free)" : /invalid[_ ]client|unknown client|application not found|not found|error 400|bad request|invalid_request/.test(low) ? "visible text reports an error/invalid request" : /sign in|log in|login/.test(low) ? "visible text is a sign-in page (no client validation message shown before sign-in)" : "no recognizable client error text in visible text";
    return { outcome: `observed: HTTP ${status} final=${finalUrl.split("?")[0]}; ${hint}. This proves only this response with a dummy client id; it does not prove registration, approval or a working flow.`, stoppingPoint: "dummy client rejected or routed to sign-in; real client registration is required", nextHumanAction: "Register an application in the provider console (human), then repeat only with that client's public client_id if approved." };
  }
  if (kind === "console") {
    const login = /sign in|log in|login|signin|accounts\.google\.com|\/login/.test(`${finalUrl.toLowerCase()} ${low}`);
    return { outcome: `observed: HTTP ${status} final=${finalUrl.split("?")[0]}; ${login ? "stops at a sign-in page" : "content returned without an obvious sign-in prompt"}.`, stoppingPoint: login ? "sign-in required before the developer console is usable" : "console reachable; no authenticated steps attempted", nextHumanAction: "Sign in with the provider test account and create/configure the OAuth application (human)." };
  }
  return { outcome: `observed: HTTP ${status}`, stoppingPoint: "n/a", nextHumanAction: "n/a" };
}
