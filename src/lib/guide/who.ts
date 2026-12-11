// The optional "Who will connect?" choice (D10). Free of imports, so the search form can use it without pulling the
// guide engine into the browser bundle. Nothing here is required: with no choice every guide behaves as before.
export type Who = "own" | "client" | "product";

export const WHO_CHOICES: ReadonlyArray<{ id: Who | ""; label: string }> = [
  { id: "", label: "Not sure yet" },
  { id: "own", label: "My own account or organisation" },
  { id: "client", label: "One customer's organisation (custom work under contract)" },
  { id: "product", label: "External customers of my product" },
];

/** What each choice means to the scenario matcher: who connects, and what kind of integration it is. */
export const WHO_SCENARIO: Record<Who, { audience: "organization" | "public"; integration: Who }> = {
  own: { audience: "organization", integration: "own" },
  client: { audience: "public", integration: "client" },
  product: { audience: "public", integration: "product" },
};

/** How a rule that belongs to one kind of integration reads when it has to be stated as a condition. */
export const INTEGRATION_PHRASE: Record<Who, string> = {
  own: "used only within your own organisation",
  client: "custom work for one customer under contract",
  product: "offered to many customers as a product",
};

/** What research looks for first for this person; every other requirement is still recorded. */
export const WHO_RESEARCH: Record<Who, string> = {
  own: "an app used only inside the developer's own organisation (private or internal apps, access to its own account)",
  client: "custom integration work for one customer under contract (private or custom apps, installation or approval by the customer's administrator)",
  product: "a commercial product used by many external customers (public distribution, marketplace listing, app review)",
};
