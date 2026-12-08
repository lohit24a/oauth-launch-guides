// An API description can be far larger than the retention cap, with its security scheme (flows, endpoints, scopes) near
// the end. When such a source is cut, that one block is kept as well, copied verbatim from the published text.

const MAX_BLOCK = 20_000;
const KEY = /securitySchemes|securityDefinitions/;

function yamlBlock(text: string): string | null {
  const m = text.match(/^([ \t]*)(?:securitySchemes|securityDefinitions):[ \t]*\r?$/m);
  if (!m || m.index === undefined) return null;
  const indent = m[1]!.length;
  const lines = text.slice(m.index).split("\n");
  const kept = [lines[0]!];
  let size = lines[0]!.length;
  for (const line of lines.slice(1)) {
    const content = line.trimStart();
    if (content && line.length - content.length <= indent) break;
    size += line.length + 1;
    if (size > MAX_BLOCK) break;
    kept.push(line);
  }
  return kept.join("\n").trimEnd();
}

function jsonBlock(text: string): string | null {
  const m = text.match(new RegExp(`"(?:${KEY.source})"\\s*:\\s*\\{`));
  if (!m || m.index === undefined) return null;
  let depth = 0, inString = false, escaped = false;
  for (let i = m.index + m[0].length - 1; i < text.length && i - m.index < MAX_BLOCK; i++) {
    const ch = text[i]!;
    if (inString) { if (escaped) escaped = false; else if (ch === "\\") escaped = true; else if (ch === '"') inString = false; continue; }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return text.slice(m.index, i + 1);
  }
  return null;
}

/** The security-scheme block of an OpenAPI or Swagger description, or null when the text is not one. */
export function specSecurityBlock(text: string): string | null {
  const head = text.slice(0, 600);
  if (/^\s*["']?(?:openapi|swagger)["']?:/m.test(head) && !head.trimStart().startsWith("{")) return yamlBlock(text);
  if (head.trimStart().startsWith("{") && /"(?:openapi|swagger)"\s*:/.test(head)) return jsonBlock(text);
  return null;
}

const MARKER = "\n# [retained excerpt of a longer source: security scheme]\n";

/** Cut `text` to `maxBytes`, keeping the security scheme of an API description when the cut would drop it. */
export function cutKeepingScheme(text: string, maxBytes: number): string {
  const head = Buffer.from(text).subarray(0, maxBytes).toString("utf8");
  const block = specSecurityBlock(text);
  if (!block || head.includes(block)) return head;
  const room = maxBytes - Buffer.byteLength(MARKER + block);
  return room > 0 ? Buffer.from(text).subarray(0, room).toString("utf8") + MARKER + block : head;
}
