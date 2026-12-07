// Single audit script. Prints COUNTS and pass/fail only; never prints secret values.
//   node --env-file=../../.env.local scripts/audit.ts
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { collectSecrets, normalizeForAudit } from "./audit-lib.ts";
import { normalizeQuoteText } from "../src/packet/validate.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const REPO = path.resolve(ROOT, "..", "..");
const results: Array<[string, boolean, string]> = [];
const check = (name: string, ok: boolean, detail: string) => { results.push([name, ok, detail]); console.log(`${ok ? "PASS" : "FAIL"}  ${name}: ${detail}`); };

// (a) evidence records carry request metadata, status and IST timestamp
const evDir = path.join(ROOT, "evidence");
const evFiles = [...fs.readdirSync(evDir).filter((f) => /^E-.*\.json$/.test(f)).map((f) => path.join(evDir, f)), ...fs.readdirSync(path.join(evDir, "probes")).filter((f) => /^E-.*\.json$/.test(f)).map((f) => path.join(evDir, "probes", f))];
let bad = 0;
for (const f of evFiles) {
  const j = JSON.parse(fs.readFileSync(f, "utf8")) as Record<string, any>;
  const ok = j["id"] && j["method"] && (j["status"] !== undefined) && /IST$/.test(String(j["timestampIst"] ?? "")) && j["target"] !== undefined;
  if (!ok) { bad++; console.log("   incomplete:", path.basename(f)); }
}
check("evidence records complete", bad === 0, `${evFiles.length} records, ${bad} incomplete`);

// (b) accepted normalized claims: every quote exists in its OWN retained source
let claims = 0, badQ = 0;
for (const m of ["haiku", "sonnet"]) {
  const f = path.join(evDir, "claude", `E-2-8-${m}.json`);
  if (!fs.existsSync(f)) continue;
  const j = JSON.parse(fs.readFileSync(f, "utf8")) as { accepted: Array<{ evidence: Array<{ kind: string; sourceId?: string; quote?: string }> }> };
  for (const c of j.accepted) for (const e of c.evidence) if (e.kind === "source") {
    claims++;
    const src = JSON.parse(fs.readFileSync(path.join(evDir, "packet", `${e.sourceId}.json`), "utf8")) as { text: string };
    if (!normalizeQuoteText(src.text).includes(normalizeQuoteText(e.quote ?? ""))) badQ++;
  }
}
check("accepted quotes exist in own retained source", badQ === 0, `${claims} quotes checked, ${badQ} not found`);

// (c) packet integrity: stored sha256 matches stored text
let pk = 0, pkBad = 0;
const { createHash } = await import("node:crypto");
for (const f of fs.readdirSync(path.join(evDir, "packet"))) {
  const j = JSON.parse(fs.readFileSync(path.join(evDir, "packet", f), "utf8")) as { text: string; textSha256: string };
  pk++; if (createHash("sha256").update(j.text).digest("hex") !== j.textSha256) pkBad++;
}
check("source packet text hashes match", pkBad === 0, `${pk} sources, ${pkBad} mismatches`);

// (d) secrets: configured values must appear nowhere in experiments/, logs, CLAUDE.md or git diffs
const secrets = collectSecrets(process.env);
check("secrets loaded for scan (values not shown)", secrets.length >= 2, `${secrets.length} configured values in memory`);
const roots = ["experiments", "src", "app", "scripts", "test", "sample-checks", "supabase", "next.config.ts", ".env.example", ".next/static", ".research-runs", ".research-data", "BUILD_LOG.md", "CLAUDE.md", "package.json", "tsconfig.json", ".gitignore"].map((r) => path.join(REPO, r));
let scanned = 0, hits = 0;
const skipDir = new Set(["node_modules", ".next", ".git"]);
function walk(p: string) {
  const st = fs.statSync(p);
  if (st.isDirectory()) { if (skipDir.has(path.basename(p))) return; for (const f of fs.readdirSync(p)) walk(path.join(p, f)); return; }
  if (st.size > 20_000_000) return;
  const buf = fs.readFileSync(p).toString("utf8");
  scanned++;
  for (const s of secrets) if (buf.includes(s)) { hits++; console.log("   SECRET MATCH in", path.relative(REPO, p)); }
}
for (const r of roots) if (fs.existsSync(r)) walk(r);
const gitText = execFileSync("git", ["-C", REPO, "diff", "HEAD"], { maxBuffer: 64_000_000 }).toString("utf8");
for (const s of secrets) if (gitText.includes(s)) { hits++; console.log("   SECRET MATCH in git diff"); }
check("no secret values in files or diff", hits === 0, `${scanned} files + git diff scanned, ${hits} matches`);

// (e) env files ignored and untracked
const tracked = execFileSync("git", ["-C", REPO, "ls-files"]).toString("utf8").split("\n").filter((l) => /(^|\/)\.env/.test(l));
check("only .env.example is tracked", tracked.length === 1 && tracked[0] === ".env.example", `${tracked.length} env-like tracked file(s)`);
let ignored = false;
try { execFileSync("git", ["-C", REPO, "check-ignore", "-q", ".env.local"]); ignored = true; } catch { ignored = false; }
check(".env.local is ignored", ignored, ignored ? "ignored" : "NOT ignored");

// (f) no engineering-planning terms in project memory/log files
const forbidden = /90[- ]minute|time.?box|16[- ]hour|engineering budget|completion date|active budget/i;
const memHits = ["CLAUDE.md", "BUILD_LOG.md", "README.md"].filter((f) => forbidden.test(fs.readFileSync(path.join(REPO, f), "utf8")));
check("no engineering-planning terms in CLAUDE.md/BUILD_LOG.md/README.md", memHits.length === 0, `${memHits.length} file(s) with matches`);
check("CLAUDE.md under 200 lines", fs.readFileSync(path.join(REPO, "CLAUDE.md"), "utf8").split("\n").length < 200, `${fs.readFileSync(path.join(REPO, "CLAUDE.md"), "utf8").split("\n").length} lines`);

void normalizeForAudit;
const failed = results.filter((r) => !r[1]).length;
console.log(`\naudit: ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
