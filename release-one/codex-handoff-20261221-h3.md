# RevletMail Release 1 · Codex handoff · 21 December 2026 UTC

## A. Decision

**NO-GO.** 0/6 complete hosted gates. The pinned 82-row matrix has 0/82 complete release sign-offs; that is not a count of working features. A fully implemented numerator remains **unverified**. Phases 0–3 have 20 / 7 / 40 / 15 requirements respectively (17 / 7 / 26 / 12 P0, 62 total). Preserve all existing row-level evidence; none of the new local results closes a hosted gate. Payment-provider purchases and renewals remain deferred. No pricing, Enterprise Contact sales, or deployed entitlements were changed.

| Phase | What moved | Still blocks sign-off |
| --- | --- | --- |
| 0 | Carried forward the latest hosted browser/API evidence and Admin MFA API observations. | Full interactive authentication/recovery, provider-equipped Webmail, and release baseline across both deployed candidates. |
| 1 | Carried forward hosted Admin server-action log queries, protected permission observations, and pagination on emulators. Added a candidate operator harness for authenticated application submission and mailbox replay observation. | Deployed Firestore rules, READY indexes, TTL, browser permissions/exports, and correlation through provider, Admin logs and quota. |
| 2 | Retained pinned direct SMTP scanner rejection and deferral, and post-restart clean ClamAV stream. | Application-path filtering and H4 reviewer step-up, held scanner failure, suspended sender, release once, attachment digest, Bcc and expiry/audit. |
| 3 | Local MCP and Migrator regressions checked; inspected current recovery worker and verifier. | Hosted interrupted/resumed offboarding and independent scheduled recovery, including matching DB/blob versions, custody and measured RPO/RTO. |

| Gate | Status | Actual evidence boundary |
| --- | --- | --- |
| H1 | PARTIAL | [Admin 07:42–07:53 UTC receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/38245b3288a8410c349a5d7f2dbec7fd26be666d/r1-admin-login-20261221.md): browser reached MFA status; TypeError, no dashboard acceptance. API TOTP and denial checks passed on staging emulators. [Two Webmail sign-ins/suspension](https://github.com/codexshivam/revlet-stage-evidence/blob/e15bd4cf04d375dd434082d534557b1dd9825102/webmail-browser-20261221.md) remain valid. Inbox, interactive recovery and explicit revocation not closed. |
| H2 | PARTIAL | Same Admin receipt: owner/Help Desk search, 51-row pagination, denial, redaction and three audit records. Firebase emulators; index definition only. No deployed rules/index/TTL or full UI proof. |
| H3 | BLOCKED (candidate local verification PASS) | New local code and browser harness tested. No hosted application path run in this turn. Latest hosted receipt reports no Stalwart settings found in either container. Existing [direct SMTP receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/bd865e8a45477dc635a8417c53edb1053dc0ea3a/mail-path.md) bypasses application quota and logs. |
| H4 | BLOCKED (prior partial component/local evidence) | Clean scanner stream after restart is not SMTP enforcement or hosted quarantine approval. Existing emulator approval evidence is retained, including replay and Bcc/attachment fixture checks. No new hosted receipt. |
| H5 | BLOCKED (prior partial component/local evidence) | Direct provider list change and local offboarding interruption/retention are separate observations. No hosted actual managed forwarding, offboarding resume or post-reactivation proof. |
| H6 | BLOCKED | Historic cross-zone synthetic restore remains valid at its reported scope. Verified source layout does not establish a matching independently retained scheduled DB/blob pair or a recovery custodian; no new restore or RPO/RTO measurement. |

## B. Code and infrastructure changes

| Repository | Review branch / parent → candidate | Change and risk |
| --- | --- | --- |
| Private revletmail | [release-one/stalwart-app-delivery](https://github.com/codexshivam/revletmail/tree/release-one/stalwart-app-delivery), [57031b3](https://github.com/codexshivam/revletmail/commit/57031b3522029d272265c8bc63e033fd15ecffda) → [3fa385c](https://github.com/codexshivam/revletmail/commit/3fa385c71774bb30f3e09c93dcba0a87ef988f3d) | [1739555](https://github.com/codexshivam/revletmail/commit/173955589e50765c8d1c46e9478ebe087f2d96f0) changes only Webmail Stalwart JMAP session discovery, following at most one documented 307/308 to the exact relative /jmap/session endpoint. No general redirect following, TLS bypass or replay of JMAP writes. Added discovery tests plus operator harness, unit/Chromium fixtures and runbook. Real provider variant remains unverified. All six changed files were independently fetched and matched the local tested bytes. |
| Admin, Mobile, MCP, Migrator, Website | No new commits in these repositories | Existing changes were left intact. The public Admin upstream was not written to. The supplied Admin commit 3eea499 is not reachable in the connected GitHub repository, and its private working tree was unavailable. |

No environment configuration was changed. No AWS, Cloudflare, Firebase, Firestore, Redis, Stalwart, scanner, container, production, or backup changes were made. There was no new spend initiated by this session. Account spend, live AWS state, and teardown confirmation were not independently available. Retain the existing expiry and alert; do not extend staging. Actual Admin and Webmail deployed commit/configuration revisions for this checkpoint are not known because no new hosted run occurred.

## D. Executed checks

All new checks below are local, on Node v24.24.0; the Webmail timed verification ran 08:47:20–08:47:29 UTC. No production checks ran. Supplying a tested script does not mean it ran on AWS.

| Workspace / working directory | Command | Actual |
| --- | --- | --- |
| Webmail candidate repo root | `node --check docs/checks/hosted-app-delivery.mjs && node --check docs/checks/hosted-app-delivery-chromium.mjs` | Both parse successfully. |
| Webmail candidate repo root | `node --test tests/stalwart-jmap-discovery.test.mjs docs/checks/hosted-app-delivery.test.mjs` | 12 passed, 0 failed, 0 skipped. Discovery uses fixture responses. Operator tests cover wrong identity, unavailable receipt, changed or duplicate delivery observations, and fail closed without retrying an unresolved first send. |
| Webmail candidate repo root | `tsc --noEmit --strict --target es2022 --module nodenext --types node --typeRoots <installed Node type root> --skipLibCheck src/lib/mail-server-client.ts` | Passed with the existing local TypeScript and Node types from the materialized Admin dependencies. Scoped, not full Webmail typecheck. |
| Webmail candidate repo root | `REVLET_R1_PLAYWRIGHT_MODULE=<installed Playwright index.mjs> REVLET_R1_CHROME_PATH=<approved Chromium binary> node docs/checks/hosted-app-delivery-chromium.mjs` | Chromium 141.0.7390.37, PASS. Two actual loopback browser contexts with distinct HttpOnly fixture cookies, same-origin POST, one **fixture** receipt after replay. Not a Revlet hosted service. |
| MCP materialized checkout root | `npm run typecheck && npm run lint && npm test` | Typecheck/lint passed, then 8 passed, 0 failed/skipped. Loopback bridge, not hosted Webmail token revocation. Materialized checkout contains pre-existing review work; no full deploy commit attested here. |
| Migrator materialized checkout root | `npm run typecheck && npm test` | Typecheck passed and 11 passed, 0 failed/skipped. Includes import reconciliation, restart and worker lease/heartbeat fixtures; no real ECS dispatch or deployment. |
| Website materialized checkout root | `npm run typecheck && npm run lint && npm test` | Typecheck/lint passed. First browser run: 0 passed, 8 failed during setup because system Chrome was missing. Retry with `CHROME_PATH=<installed Chromium binary> npm test` on Chromium 141: **7 passed, 0 failed, 1 skipped** (shared legal-docs mirror comparison unavailable in the standalone checkout). All 18 prices and the Enterprise sales-only CTA passed in the existing static export, not a provider checkout or new deployment. |
| Mobile | Scoped source review only | Flutter and Android/iOS builds not run; no binaries. Existing mobile bulk-spam fixture evidence is retained, not newly attested. |

Webmail remote-matched SHA-256: source `257e949a14a9e28ab5575620c5bbf821470a6eea5bedfd7875fb5ea546eebf87`, operator runner `89679e57d5a5d06d645bf695bb75d987c818ca61e03f1cca65c63b8770fbd6d2`. See [runner and tests](https://github.com/codexshivam/revletmail/tree/3fa385c71774bb30f3e09c93dcba0a87ef988f3d/docs/checks).

## E. Failures and limitations

- The attached cloud workspace lacks the Mac's approved AWS/SSH access and the private Admin working tree. An existing private component publisher is not a Webmail/hosted application runner. No AWS request was made from this turn.
- The operator's earlier Admin timeout had documented configuration/memory failures, and remaining browser TypeError and historical TLS errors were not diagnosed here. Do not attribute them to the JMAP redirect without direct verification. The latest receipt observed 503 on timeout and an independent later disposable login succeeded; same-user deliberate retry and no-cookie-on-failure were not observed.
- Local direct `node --check` on TypeScript was not supported by that entry point; actual Node 24 module test import and targeted TypeScript check succeeded. An initial test path pointed to an empty dependency directory; rerun used the existing populated environment. The system Chromium wrapper lacked its executable; the subsequent Chromium fixture used an installed headless runner and passed.
- Site browser setup was fixed with the existing Chromium executable via CHROME_PATH. The remaining legal-mirror skip is a real missing shared-workspace prerequisite, not a pass.
- Requested Astra Ultra subagents could not start in this account. No alternative model was substituted as a subagent.
- No full candidate package, production build, Amplify job, Cloudflare release, ECS task change, or Flutter binary was produced in this checkpoint.

## F. Acceptance records and evidence boundary

The matrix and ledger retain the complete source checklist. H1/H2 are partial from the cited prior operator receipts. H3 local work is verified at the candidate revision; no requirement gets a new full release PASS. H4–H6 remain open. No new hosted start/end, deployed Admin/Webmail revisions, provider configuration revision or hosted correlation IDs exist for this turn. Do not backfill them from local timestamps, AWS heartbeats or a Git branch head.

## G. Exact Codex actions

1. From the existing private Webmail checkout on the authorized Mac: `git fetch origin refs/heads/release-one/stalwart-app-delivery` then `git worktree add --detach <new-local-review-path> 3fa385c71774bb30f3e09c93dcba0a87ef988f3d`. Preserve the existing working tree. First check EC2/budget and approved window via the existing operator login. If ended, do not extend or reprovision under this handoff. Open the existing pinned private forwards and record runtime revisions.
2. [Run the staged Webmail check](https://github.com/codexshivam/revletmail/blob/3fa385c71774bb30f3e09c93dcba0a87ef988f3d/docs/checks/hosted-app-delivery.md). Its prerequisites, exact variables, command, successful JSON, cleanup and rollback are linked. Attach existing synthetic Stalwart using trusted HTTPS and the existing fixture credentials in both apps. A missing trusted TLS endpoint or no fixture credentials is an explicit stop. Never weaken trust or expose a port.
3. Close the rest of H3 by reconciling the emitted operation/provider ID with SMTP, recipient mailbox, Admin timeline and both quota periods. Then run H4 and H5 through the actual Admin UI with step-up and approved synthetic controls, separately proving live scan/hold/release and interrupted offboarding against real fixture recipients. H1/H2 also require actual deployed configuration and live browser checks beyond the current emulators. Use the [private hosted runbook](https://github.com/codexshivam/revletmail/blob/fb034e81c43ecd700cf0e56981634e4f05e6c0bf/release-one/hosted-acceptance-runbook.md); do not rerun older component receipts as a proxy.
4. Reconcile the currently scheduled worker and Lightsail inventory. Current [worker source](https://github.com/codexshivam/revlet/blob/main/infrastructure/mail-recovery/worker.mjs) lists and archives blob objects. Its public-source daily completion binds the day/segments, not a DB checkpoint or digest. The [operator verifier](https://github.com/codexshivam/revlet/blob/main/scripts/verify-recovery.mjs) checks blob archives, not independent DB/blob pairing. Source describes a schedule, not deployed account custody. In the approved read-only operator session use the existing verify-recovery tooling only after selecting an independently retained pair; it does not replace the database check or an isolated active restore. Capture timestamp/source evidence, snapshot version/digest and immutable manifest digest bound to it, custody and scoped access, reconcile data, then measure RPO and RTO to authenticated send/receive.
5. Report actual instance/resource status and Cost Explorer figures, including reporting delay. Preserve evidence, close temporary forwards/ingress and retire temporary access at the approved teardown. Compare against the cumulative USD 25 cap; do not equate prior estimated zero with final spend.

## H. Owner-only decisions

If existing independent recovery has no authorized custodian, designate independent storage and key custody and approve retention, role separation, synthetic restore target/window, and a separate cost ceiling before any resource or lock change. If a scheduled paired checkpoint is absent, a coordinated DB checkpoint + preserved blob manifest must be engineered in the actual approved scheduler; do not treat alone either the existing blob-worker receipt or a Lightsail snapshot as a pair. Illustrative storage at 100 billable GB-month in each service: roughly USD 1.50–1.85 for [R2 Standard](https://developers.cloudflare.com/r2/pricing/) by rate schedule plus USD 5.00 for [Lightsail snapshots](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-frequently-asked-questions-faq-billing-and-account-management.html#what-do-lightsail-snapshots-cost), before operations/key custody, restore compute and taxes, not staging charges or approval. Apply actual retention and usage before approving a rollout.

Production deployment approval remains separate; no approval requested before mandatory gates are verified.

## I. Production readiness and rollback

| Workspace/target | Candidate and proof | Decision / rollback |
| --- | --- | --- |
| Admin Amplify and Firestore/Storage | Operator baseline `3eea499` plus private changes not accessible; partial hosted API/emulator receipts only. Need matching UI, rules/index/TTL, H1–H5. | BLOCKED. Pin last-known-good Admin build and effective rules/Storage artifact IDs before any rollout. TTL is separately approved; disabling it does not recover deletions. |
| Webmail Amplify | `3fa385c71774bb30f3e09c93dcba0a87ef988f3d` focused source, local browser harness and dependency check. No clean full build/deployed candidate receipt. | BLOCKED. In staging restore the prior exact image and config; `57031b3` is source parent, not a verified deployed rollback image. |
| MCP / private bridge and remote server | Materialized bridge tests passed, hosted revocation and exact release package unverified. | BLOCKED. Pin prior package and staged remote policy, verify rollback cannot reactivate revocations. |
| Migrator ECS/Fargate | Local worker and typecheck passed; exact immutable deployed candidate/tag and integration unverified. | BLOCKED. Pin prior task/image, drain safely and verify queue/checkpoint compatibility before rollback. |
| Website Cloudflare | Inherited local export, no new build or deployment in this checkpoint. Billing provider excluded. | BLOCKED pending exact reviewed release export and verified preview. Preserve prior Worker/static version. |
| Mobile | Source review only; named bulk-spam branch and earlier analyzer/tests are separate evidence. | BLOCKED for release verification; no binary action authorized. |
| Stalwart/scanning/disaster recovery dependencies | Direct scope component receipts, no new policy/config deployment or complete restore. | BLOCKED. Record existing pinned service configs and independent custody; do not drop queues or held mail. |

See [deployment and rollback worksheet](https://github.com/codexshivam/revletmail/blob/e4fe2337f2ab82b63297208bc326920f14eb345a/release-one/deploy-rollback-worksheet.md). No production or public-repository writes.
