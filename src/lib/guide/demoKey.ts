// The key of one precomputed demonstration variant. Import-free on purpose: the homepage's client island imports it, and
// home.ts (which pulls in the guide engine and the file system) must never reach the browser bundle.
export const demoKey = (capability?: string, audience?: string): string => `${capability ?? ""}|${audience ?? ""}`;
