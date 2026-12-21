# AWS staging update, 21 December 2026

Use the private handoff branch release-one-handoff. Retain the verification matrix. The following evidence supplements it.

## Fresh recovery on demand

In a clone of codexshivam/revlet-stage-evidence with GitHub write access, run

    git fetch origin main run-recovery
    git rev-parse origin/main
    git push origin refs/remotes/origin/main:refs/heads/run-recovery

After up to three minutes fetch main again and read recovery.md. Match its request to the SHA printed above. Never force a push. No code is read from the request branch. Only the pinned recovery exercise runs. A missing matching result is unverified. The host expires at 12:56 UTC on 21 December. Stop requests before expiry.

Each request delivers one new synthetic message with a binary attachment to two@beta.test via SMTP. A disposable Node 24 container exports an encrypted snapshot, restores missing messages into a second Stalwart database and checks that another restore skips every message. It uses a fresh in-memory key and a test-only HTTP transport on the isolated host. At 01:35 UTC the archive held two messages and 4,240 bytes. One was imported, one skipped and both verified on replay. Restore plus replay took 57 ms. This does not measure production recovery time, exercise independent key custody or establish a 24-hour recovery point. The two databases share a machine. Keep the independent recovery gate open.

## Admin Center integration

In a fresh revlet checkout with both review branches fetched, use a local branch and apply the patch from this private directory. Replace the path below with the absolute path of this handoff.

    git switch -c review-integration 242c5b5d550bad05e6b291751b343d2d6a5919b1
    git merge --no-edit fb9d4d461821dd74697d66c3cf6bddff1df1e778
    git am /path/to/release-one/staging-fixes.patch
    npm ci
    npm run typecheck
    npm run lint
    node --import tsx --test tests/*.test.ts

The combined checkout passed 80 tests, type checking and lint with warnings. The patch handles Stalwart's local discovery redirect and requests NPR for Nepal, rejecting other currencies at purchase. Browser locale is a hint only. Verify real provider prices, country, renewal and entitlement records before approval. No verified sandbox receipts were available. Keep the patch private. The existing Admin Center remote is public.

Review mobile branch release-one/bulk-spam in codexshivam/revletmail-app. Analyzer and 40 existing tests passed. Test partial failures and account switching on a disposable client. The change reports individual messages before moving them. No binary was built.

## Remaining access

The fixed test runner does not accept arbitrary deployments. Browser-to-mail staging still needs isolated application builds and secrets. Never use the production Amplify branches for staging. Cost Explorer returned estimated zero under both temporary Name tags. Allocation and reporting delays mean this is not a final bill. Verify the final charge and instance termination separately.
