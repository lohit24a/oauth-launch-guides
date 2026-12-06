// Tiny helper kept separate so audit.ts has a single import for secret collection.
export { collectSecrets } from "../src/evidence/sanitize.ts";
export const normalizeForAudit = (s: string) => s.replace(/\r\n/g, "\n");
