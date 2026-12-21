# Dot remote instructions

**21 December, 02:28 UTC** — [Restricted SMTP and routing runner](mail-path-runner.md) verified direct delivery, filter rejection, temporary deferral and list revocation. Release remains NO-GO.

Read [the latest recovery and review branch update](remote-update.md) before running the checks.

Use the private codexshivam/revletmail branch release-one-handoff. The six documents are under release-one. Read AGENTS.md and all five files in docs/plans. This page supersedes Mac-only instructions for remote work. Use your own authenticated GitHub session. Never paste credentials. The handoff branch is a reference copy. Develop on separate branches from each product's current main.

## Fresh staging checks

Open https://github.com/codexshivam/revlet-stage-evidence/blob/main/latest.md and check the UTC timestamp. The AWS host expires 21 December 2026 at 12:56 UTC. It automatically publishes a fresh result about every ten minutes. To request an additional check from an authenticated clean checkout, run

    gh repo clone codexshivam/revlet-stage-evidence
    cd revlet-stage-evidence
    git fetch origin main run-smoke
    git push origin refs/remotes/origin/main:refs/heads/run-smoke
    git rev-parse origin/main

Wait up to two minutes. Fetch main again and run git show origin/main:latest.md. Confirm Request commit matches the recorded SHA. If read-only, use the scheduled results. Never force push. No GitHub code is executed on the host. This interface permits only the installed component check. A stale timestamp or inaccessible repo means live checks are unverified. The separate private repository must be accessible to the connector.

## Portable workspace

Clone the six products as siblings in a clean work directory. Use codexshivam/revlet, revletmail, revletmail-app (local name revletmail-mobile), revletmail-mcp, revlet-migrator and revlet-website. Fetch the handoff branch in revletmail. From the parent directory extract only into a fresh workspace without existing root docs or instructions.

    git -C revletmail fetch origin release-one-handoff
    git -C revletmail archive FETCH_HEAD:release-one | tar -xf -

Install locked dependencies per product. Use Node 24, Firebase CLI and JDK 25. From revlet run the following with no production credentials.

    FIREBASE_SERVICE_ACCOUNT_KEY=emulator-only firebase emulators:exec --only firestore,storage --project demo-revlet-release 'node --import tsx tests/delivery-emulator.integration.ts && node --import tsx ../docs/checks/release-one-quarantine.ts'

Follow the work sequence in docs/plans/release-one-dot.md. Record AWS evidence separately from emulators. The remote check does not give interactive access to change the host, exercise new application code, disconnect scanners or restore production backups. Use disposable isolated fixtures for development. Record any outstanding live gates honestly. Never connect production accounts to test routes. Keep the USD 25 cumulative cap. The temporary publisher identity is stored in RAM only. After shutdown the owner can remove deploy key 173915931 from the evidence repo. Leave production unchanged during drills.
