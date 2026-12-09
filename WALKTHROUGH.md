# Product walkthrough (4 to 5 minutes)

A script for a screen recording or a live demonstration of the deployed product. Everything shown is on the public site, **https://oauth-launch-guides.vercel.app/**; no login, secret or local setup is needed. Times are guides, not promises. Say what is on screen; do not claim more than it shows.

## 0:00 Homepage and discovery (30 s)

Open `/`. *"This helps a developer answer one question before building: given my scenario, what does it take to get this OAuth integration live, and who has to say yes?"* Point to the search box and the three reviewed guides (each card shows who reviewed it and when). Point out the line under the search box: reviewed guides open instantly, and any other application is researched live and labelled AI-generated.

## 0:30 Gmail personalization (60 s)

Open `/guides/gmail`. The default answer is open: *testing possible with conditions; public launch depends on your answers.* In **Personalize this guide** choose **View email messages and settings (restricted)** and **The public** (the same view is `/guides/gmail?capability=read_email&audience=public`).

*"Now it commits: you can test once the documented prerequisites are met; public launch requires approval."* Show the **Biggest blocker** (restricted scopes need Google's scope verification, unless the app is in a scenario Google lists as an exception) and the **Next action**. Switch **Who connects** to *Just me and my testers* (`?capability=send_email&audience=developer`): the verdict becomes *use by you and your testers is possible once the prerequisites are met*, with no approval. Mention that the data-handling answer is offered but did not change a verdict category in any of Gmail's 48 variants.

## 1:30 A conditional launch requirement (45 s)

Open `/guides/github-oauth-apps?capability=private_repositories&audience=organization`. *"Testing and launch to your organization are possible, but there is a condition:"* read the blocker: if the organization has enabled OAuth app access restrictions, an organization owner must approve the app. Then choose *Just me and my testers* (`audience=developer`): **Self-service**, *you can start testing with your own app.* The same product, a different audience, a different answer.

## 2:15 What a person actually tried (35 s)

Open `/guides/slack` and scroll to **We tried it**: three agent probes plus one human setup attempt. *"A person created an app and installed it in a dedicated test workspace with one scope, with no redirect URL and no administrator approval in that workspace. That is internal installation. Public distribution still showed 'Add OAuth Redirect URLs' pending and the activate button disabled."* Stress that this describes one workspace and is not a universal rule; GitHub's guide has the matching registration attempt (no approval or payment at registration; secret, authorization and Marketplace not tested). Times were not measured and are shown as unknown.

## 2:50 Evidence and labels (35 s)

Back on Gmail, open **Evidence** under the biggest blocker. Show the label (**Sourced**), the quoted official sentence, the source link and the retrieval date. *"Every claim is Tested (a logged observation), Sourced (a retrieved page with the quotation), Reported or Unknown. This is linkage and one fallible AI check, not proof, and an Unknown means the evidence was not established."* Optionally open a Tested probe row in **We tried it**.

## 3:25 The live generation (45 s)

Open the stored result of the real run: `/g/VoHhGNkoiVb7usuAIX_-kw` (Strava, labelled **AI-generated**). *"Live research is open to anyone on the public site. This saved result is from an earlier controlled run on 2026-12-09 on a protected deployment of the same code: first progress in 2.4 seconds, saved in about 96 seconds, about eleven cents, 19 official pages retrieved."* Read the honest outcome: **Unknown for testing and for public launch**, with a stated next step. *"The pipeline found the right official statements (new apps start in single-player mode; review is needed beyond ten athletes) but the AI support check rejected them, so the product refused to guess. A person finds those answers in under a minute, so these Unknowns are avoidable. That is the main limit of live generation today."* It is a real run, not a replay and not a fixture.

## 4:10 Frozen, scenario-specific sharing (30 s)

Open `/g/Glf_T4fOdmm4VFZlAPpiIg?capability=private_repositories&audience=organization` (a share created through the site's **Share this guide** button). *"A share is an immutable copy: it keeps the version and the scenario in the link."* Show the review date **2026-12-09** and the human observation. Then open the older `/g/E4pCZAxHCFGjj4id5unc6Q`: version 1, review date 2026-12-08, no human attempt. *"Updating a guide never rewrites a link someone already shared."* If time allows, open `/g/lfInNoW9e0-b2Q3LUlg-tg`: an old wrong guide stays visible with its correction notice instead of being deleted.

## 4:40 Findings and limits (20 s)

*"The README lists what was learned, each finding tied to evidence: testing and public launch are different questions; approvals depend on who is involved; internal installation is not distribution; policy dates matter. Limits, stated plainly: live results are AI-generated and only partly reliable; many live Unknowns were avoidable; managed OAuth is not assessed; setup observations describe one configuration; the 15-second target was checked by a manual walkthrough, not by user testing."*

## Before recording

- Use the production URL above; the pages listed are all public and noindex where they are shares.
- Do not click **Share this guide** during the demonstration: it saves a snapshot row. The two shares above already exist.
- Typing an unfamiliar application into the search box starts a real, paid research run (about a minute and a half, roughly eleven cents) that counts against the daily limits; do it live only if you want to show it.
