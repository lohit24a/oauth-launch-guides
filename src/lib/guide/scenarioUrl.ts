// The scenario URL rule, kept free of imports so the client-side scenario control can use it without pulling the guide
// engine into the browser bundle. Parameters keep a fixed order so one scenario has exactly one address.
const ORDER = ["capability", "audience", "integration", "data"] as const;

/** The address for `basePath` with one answer set (`value`) or cleared (`null`). Other answers are kept. */
export function scenarioUrl(basePath: string, scenarioKey: string, key: string, value: string | null): string {
  const p = new URLSearchParams(scenarioKey);
  if (value === null || value === "") p.delete(key); else p.set(key, value);
  const ordered = ORDER.flatMap((k) => (p.has(k) ? [`${k}=${encodeURIComponent(p.get(k)!)}`] : [])).join("&");
  return ordered ? `${basePath}?${ordered}` : basePath;
}

/** The same rule for a complete set of answers (a form submission). Empty answers are "not decided" and are left out. */
export function scenarioUrlFor(basePath: string, answers: Record<string, string | undefined>): string {
  const ordered = ORDER.flatMap((k) => (answers[k] ? [`${k}=${encodeURIComponent(answers[k]!)}`] : [])).join("&");
  return ordered ? `${basePath}?${ordered}` : basePath;
}
