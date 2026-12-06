# Human setup observation template

Purpose: record what a person actually did and observed while setting up an OAuth application. These records become `Tested` evidence only for what the run establishes (context, date, observation, log reference). Do **not** record client secrets, tokens, passwords, cookies, one-time codes, or screenshots that show them. Replace identifiers with placeholders where possible. Do not guess times: record what you measured, or write `unknown`.

Save one JSON file per attempt as `human-observations/<provider>-<YYYY-MM-DD>-<n>.json` (git-ignored secrets rules still apply; review before committing).

```json
{
  "id": "H-gmail-001",
  "provider": "google-gmail | slack | github | mastodon",
  "recordedBy": "human",
  "account": "test account label only (no email, no secrets)",
  "attemptStartIst": "YYYY-MM-DD HH:mm",
  "attemptEndIst": "YYYY-MM-DD HH:mm",
  "activeMinutes": 0,
  "providerWaitMinutes": 0,
  "steps": [
    {
      "step": "short name, e.g. create OAuth client",
      "startIst": "HH:mm",
      "endIst": "HH:mm",
      "activeMinutes": 0,
      "outcome": "completed | blocked | skipped | not-attempted",
      "stoppingPoint": "exact screen/message where you stopped, or empty",
      "providerWait": "what is being waited for and how long it said it would take, or empty",
      "humanNextAction": "what a person must do next",
      "surprises": "anything unexpected, wrong in docs, or different from the agent's expectation",
      "evidenceRef": "sanitized note/screenshot name; no secrets"
    }
  ],
  "approvalGatesSeen": ["verification required", "paid plan", "identity check", "review queue"],
  "redactionChecked": true
}
```

Distinguish: **active** (your hands-on time) vs **waiting** (provider review / email / propagation); **attempted** vs **not attempted**; **observed** vs **documented**.

## Suggested checkpoints

**Gmail (Google Cloud)**
1. Create or pick a Cloud project (note any billing/org prompt).
2. OAuth consent screen / Google Auth Platform: choose External vs Internal; publishing status shows `Testing`.
3. Add test users; note the test-user cap and refresh-token expiry message if shown.
4. Add scopes: record which Gmail scopes the UI labels non-sensitive / sensitive / restricted (e.g. `gmail.send` vs `gmail.readonly` vs `gmail.modify`) and any warning text.
5. Create a Web application OAuth client (do not record the secret); note redirect-URI rules.
6. Click publish-to-production or verification submission: record exactly which prerequisites it demands (privacy policy URL, domain verification, demo video, security assessment) and where it stops.

**Slack**
1. Create app (from manifest or from scratch) in a dev workspace; note anything requiring a paid plan or admin.
2. OAuth & Permissions: add bot/user scopes needed for post-message and read-history; note scope warnings.
3. Install to the development workspace (record workspace-admin approval prompts).
4. Manage Distribution / public distribution checklist: record every unmet requirement it lists.
5. Marketplace submission requirements screen (do not submit): record install-count/MAU/review notes shown.
6. If you create an App Configuration Token, do **not** record it; just note that the manifest validation API became usable.

**GitHub**
1. Choose OAuth App vs GitHub App; record why.
2. Register the app (name, homepage, callback URL); note any fragment/redirect warnings.
3. Generate a client secret (do not record it); note the expiring-user-token setting or message.
4. Organization context: record whether org approval/third-party restrictions apply to an org-owned install.
5. Run the authorization in a browser with a test account and record the consent screen scope descriptions.

**Mastodon (after the human setup of the first three; optional)**
1. Register an application on a test instance (Preferences → Development) or note where the UI stops; record scopes offered.

## What the spike will do with these
Observations are quoted in findings only as supplied, with the date, the account label and your own words about where it stopped. Nothing here is inferred or fabricated; absent records stay `Unknown`.
