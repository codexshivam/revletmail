# Release 1 independent acceptance matrix

[Hosted signed-in API runner](../../signed-in-runner.md) passed with disposable Firebase identities and a fixture-minted web session. Release remains NO-GO.

**21 December, 02:28 UTC** — [Restricted SMTP and routing runner](../../mail-path-runner.md) verified direct delivery, filter rejection, temporary deferral and list revocation. Release remains NO-GO.

**21 December follow-up.** [Pinned AWS cross-zone evidence](https://github.com/codexshivam/revletmail/blob/49a7ff20dc1b48fedba323ca32f80d5be1c4a4b0/release-one/aws-cross-zone.md) adds a passed separate-host synthetic restore and a connected, anonymous hosted HTTP run. Neither establishes full release acceptance. Payment-provider verification is explicitly deferred by the owner; Enterprise remains Contact sales only.

**Release gate: NO-GO.** This records an independent run on 21 December 2026 against handoffs `837d76b`, `a5ed121`, `49a7ff2`, and `e92bd9a`. "Local" means synthetic offline, browser, or emulator checks; "component" means the installed AWS publisher; neither means hosted release acceptance. A hosted run backed by emulators still does not verify real Firebase Auth, deployed rules or indexes, or the signed-in product. `Open` means the full scenario is not accepted, even if part passed. Package 27 is a separate pilot; do not enable unknown verdicts.

## Phase 0: Establish the baseline

| Package | Acceptance scenario | Verified level and remaining evidence |
| --- | --- | --- |
| **00 Map the mail paths** | Trace a synthetic message through each supported channel. Record the component that authenticates, checks policy, signs, sends, reports and stores it. Mark unobserved stages unknown. | **Direct SMTP DATA and provider list paths exercised.** [Pinned AWS SMTP and routing receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/bd865e8a45477dc635a8417c53edb1053dc0ea3a/mail-path.md) connects a clean, flagged, and unavailable scanner case to eventual observed mailbox counts and direct list delivery on synthetic domains. Other authenticated submission paths, trusted auth stamping, signature and cross-channel log attribution remain open. |
| **01 Separate administrative permissions** | A help desk user can investigate a permitted delivery without viewing content, exporting audit records or releasing mail. Tests deny cross-organization reads, including by ID and cursor. | **Local role and rules tests.** Auth/Firestore fixture verified Help Desk can search but cannot read audit/security/quarantine summaries; cross-organization ID/cursor, unaffiliated member, and suspended member searches were denied. A new local review fixture denies Help Desk, domain-scoped Security Admin and cross-tenant review. Hosted export/review permissions and tenant sessions still require proof. |
| **02 Check authentication and recovery** | Test enrollment, recovery, forced resets, session inventory and revocation with active clients. Record an alert and audit event for a simulated risky sign-in. Verify that the last administrator can recover access. | **Component and local tests.** Four AWS JMAP sign-ins. The Admin tests rejected disabled/revoked tokens and invalid MFA requests; the delivery emulator recorded a suspicious-login incident. [Private MFA emulator fixture](https://github.com/codexshivam/revletmail/blob/763b54c8c111890a84e331ead0c45b2679780fc4/release-one/mfa-emulator-acceptance.patch) passed emulator password sign-in, TOTP enrollment, HttpOnly session, missing step-up denial, cookie clearing and disabled-account rejection through real Admin handlers. [Private pending-MFA and revocation fixture](https://github.com/codexshivam/revletmail/blob/db1910c4c11508b88171393cb7348230acc08445/release-one/mfa-session-revocation.patch) additionally verified an active emulator bearer receives 401 from both MFA handlers after revocation, while a new password sign-in remains unverified with MFA required. Initial Chromium 401 exposed an originating document handling its own BroadcastChannel event and replacing its own login/MFA navigation. The [private browser fix](https://github.com/codexshivam/revletmail/commit/d8f8d84f977be3ff5ccb70363e44c476c278ca1d) adds sender scoping. On the fixed child of `1183bd5`, Chromium 141 passed 503→200 manual retry, definitive 401 cache clearing/login intent, pending-MFA 403 cache clearing/MFA intent, and true sibling-window BroadcastChannel delivery without self-notification or relying on storage events. [exact Chromium and sibling-tab fixtures](https://github.com/codexshivam/revletmail/blob/56aba814cd1c8c0555b0bfc8f738c1794ca36c7f/release-one/webmail-chromium-auth-fixtures.patch) are synthetic loopback tests with true Chromium, stubbing Next navigation and the mailbox renderer; no hosted sign-in, provider authentication, full locked webmail typecheck or deployment. Hosted Firebase Auth, second-client mailbox session revocation, passkeys and last-admin recovery remain open. |
| **03 Verify mail service readiness** | Capture test evidence for inbound authentication, outbound signatures, transport and credential revocation. Test protocol switches for existing and new accounts. Record every unsupported combination. | **Direct SMTP and mailbox delivery passed; protocol matrix open.** [Pinned AWS SMTP and routing receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/bd865e8a45477dc635a8417c53edb1053dc0ea3a/mail-path.md) observed the clean binary attachment accepted and present, the flagged attachment rejected and absent, and deferral during filter outage. No authenticated submission, live TLS/SPF/DKIM/DMARC matrix, protocol switches or app-password revocation verified. |
| **04 Protect recoverability early** | Restore an encrypted backup into an isolated environment, measure loss and elapsed time, reconcile messages and attachments, and record gaps. Block broad rollout until the drill passes. | **Separate-zone synthetic restore passed; recovery targets open.** [Pinned AWS cross-zone evidence](https://github.com/codexshivam/revletmail/blob/49a7ff20dc1b48fedba323ca32f80d5be1c4a4b0/release-one/aws-cross-zone.md): separate host and encrypted volume, authenticated archive, matching JMAP content for four synthetic accounts (20 folders, four messages, three attachments, 7,985 message bytes). Key was ephemeral. Recovery on loss of the primary account, independent custody, RPO ≤24h and RTO ≤4h remain unverified. |

## Phase 1: Investigate delivery and audit activity

| Package | Acceptance scenario | Verified level and remaining evidence |
| --- | --- | --- |
| **10 Capture submission events** | Correlate web, mobile API, scheduled, permitted MCP and SMTP submissions. A rejection before quota reservation is visible. Duplicate callbacks leave quota and event counts unchanged. | **Firebase emulator passed.** Two synthetic tenants, repeat ingress with no duplicate row, binding-conflict rejection and unknown domain rejection. The AWS runner captured direct SMTP codes and JMAP mailbox counts, not corresponding Admin log events or quota writes. Cross-channel correlation, SES acknowledgments and pre-quota checks across channels remain open. |
| **11 Track each recipient** | Replay separate remote acceptance, delay, bounce, complaint and rejection events in varying order. Each recipient has the right timeline and unresolved events remain visible to operations. | **Timeline fix tested; live provider open.** [Timeline fix](https://github.com/codexshivam/revlet/commit/dd05531fda9794aca76fce286b671422bdb29e98) records outcome time rather than callback arrival. A synthetic two-recipient regression covered delay, acceptance, bounce, complaint and rejection; no test signed SES staging callbacks or unmatched-event escalation. |
| **12 Build the email logs page** | Find a test invoice by address, time, ID or status. Show who accepted it and when. Unauthorized searches fail. Diagnostics contain no subject, body, raw headers, attachment names or hidden recipients. | **Firestore rules verified locally.** Both anonymous rule denial and diagnostic projection passed. Authenticated 50+1 pagination, owner ID search, Help Desk address/time/status search and exact redaction passed. The hosted integration used a Firestore emulator, not the signed-in logs browser or a deployed project. Need isolated rules deployment, index READY and TTL evidence. |
| **13 Cover inbound and internal mail** | Demonstrate an inbound rejection, a local mailbox write, an internal message and a routing failure. A scanner pass alone never counts as delivery. Unattributed connections stay out of tenant views. | **Direct staged SMTP/original mailbox and list delivery passed.** [Pinned AWS SMTP and routing receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/bd865e8a45477dc635a8417c53edb1053dc0ea3a/mail-path.md) shows a clean mailbox write, flagged rejection, provider-local list delivery and a removed test recipient absent within the observation window. Inbound attribution, Admin-routed policy enforcement, specific routing failures, external forwarding and event correlation remain open. |
| **14 Extend administrator audit history** | Filter on actor, action, target, result and time. Search access, policy changes, releases and exports produce redacted audit events. Verify pagination, authorized export and expiry. | **Local search evidence.** The authenticated fixture generated exactly three redacted search audit rows for three allowed requests, none for denied requests. Policy/release/export activity, permissions, retention and complete audit filtering remain open. |
| **15 Add domain health monitoring** | Simulate changed records, timeouts and recovery. Show last successful verification, current evidence and corrective instructions. Do not change customer DNS. | **Local DNS drift/timeout/recovery passed.** [Private monitor patch](https://github.com/codexshivam/revletmail/blob/70440927b7c502b141e3224551f6eb072c8f76bc/release-one/dns-monitor.patch) distinguishes unknown from missing records, preserves the newest healthy timestamp, and avoids depending on Redis for fresh DNS checks. Four synthetic monitor tests passed. Hosted schedule, notification and dashboard display remain open. |

## Phase 2: Protect messages and review quarantine

| Package | Acceptance scenario | Verified level and remaining evidence |
| --- | --- | --- |
| **20 Confirm scanning before delivery** | An isolated clean fixture passes, a harmless scanner test fixture is contained, and scanner failure follows the documented retry or hold policy. Record verdicts for inbound and outbound routes. | **Direct staging ClamAV DATA path passed.** [Pinned AWS SMTP and routing receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/bd865e8a45477dc635a8417c53edb1053dc0ea3a/mail-path.md): clean attachment 250/one mailbox match; harmless binary signature 503/zero; milter outage 451/zero. A newly submitted message after filter restart returned 250/one. This is not queue retry of the deferred message. Authenticated outbound, client paths, real Admin event/quota linkage and production scanner coverage remain open. |
| **21 Control trusted and blocked sources** | Prove precedence with conflicting entries. A trusted sender cannot skip malware checks. Gateway identity derives from configured infrastructure. Test expiry and removal. | **Local precedence checks.** Local tests rejected sender exceptions overriding deny and employee/domain warnings. Direct scanner rejection is now observed, but the AWS fixture does not exercise allow-list precedence or trusted-source bypass. Live expiry, gateway identity and non-bypass with trusted sources remain open. |
| **22 Detect impersonation** | Test own-domain, employee, group, executive and lookalike cases against legitimate forwarded messages. Show why each warning fired and measure false positives before blocking. | **Open.** Prove all impersonation cases and benign forwarding; record false-positive baseline. |
| **23 Warn users and accept reports** | Test web and mobile reports, external-recipient warnings, blocked image loads and suspicious link prompts. Reports have a review destination, permission checks and feedback status. | **Web affordance fixed; mobile branch improves report flow.** [Move-only web labels](https://github.com/codexshivam/revletmail/commit/83c0f12360dc28787c92bb9e357e9ab7b8d59ce8) no longer claim submission to governance; the true account-bound report flow remains. [Mobile branch](https://github.com/codexshivam/revletmail-app/commit/ad3640ede1354e3043cdd93018191057c057c487) reports each selected message before attempting move. The follow-up passed two Flutter API/AuthNotifier loopback scenarios for partial failure and account switching. The private web-staging branch includes the reviewed web UI changes. [Private webmail session-retry branch](https://github.com/codexshivam/revletmail/commit/1183bd53893cdc0d357c3c6a578e5eaf59bd11cd) fixes false login redirects after 429/5xx or network failure with distinct retry, rejected and MFA paths. Three new local tests passed; no signed-in hosted browser acceptance. Hosted signed-in receipt/feedback and device behavior remain open. |
| **24 Protect outbound reputation** | Simulate bursts, bounces and complaints. Test account throttling, organization pause, alerts and authorized recovery. Keep monthly sends separate from rolling 24-hour recipient counts. | **Local quota and moderation checks.** Rolling limits, recipient bursts, cap rejection and one quota reservation on release replay verified in local tests/emulator. No live bursts, complaints, throttles, pause, notifications or reactivation verified. |
| **25 Preserve quarantined messages** | Store an encrypted original and envelope before acknowledging a hold. Re-scan on approved release, preserve attachments and recipient privacy, and reconcile ambiguous delivery without sending twice. Older incomplete items stay blocked. | **Firestore/Storage emulator passed.** Encrypted original not exposed in Firestore or anonymously retrievable; cross-tenant decryption denied; mocked scanner outage and suspension blocked release. Attachment bytes and visible/Bcc envelope survived, duplicate release suppressed. Direct staged SMTP rejection does not create a proven held original or record a reviewer release. Real provider delivery during the application approval flow remains unverified. |
| **26 Manage quarantine reviews** | Test scoped review, sender requests, rejection, expiry, configurable digests and audit history. Encrypted or uninspectable archives are labeled explicitly. A digest cannot directly authorize release. | **Local role and dismissal passed; hosted release open.** [Private quarantine-role fixture](https://github.com/codexshivam/revletmail/blob/109186002f93b0a94bf952e2a849671b51309b93/release-one/quarantine-role-acceptance.patch): actual review handler denied Help Desk, domain-scoped Security Admin, cross-tenant access, and missing/wrong-actor step-up without an item or audit mutation. An expired release was refused; authorized Security Admin dismissed a synthetic item with one redacted audit record. Uses synthetic Firebase identities and a fixture-generated step-up. Test script exited 0; the Firebase CLI reported a generic teardown error afterward (exit 2). Live interactive step-up, approval with clean re-scan and provider delivery, requester/digest flows and hosted verification remain open. |
| **27 Evaluate advanced inspection** | Pilot each option separately with privacy, latency and client compatibility tests. Document what IMAP clients can actually enforce. Do not mark unknown verdicts clean. | **Not piloted.** Separate pilot for advanced URL/image/attachment/ARC options; no unsupported or unknown result represented as clean. |

## Phase 3: Manage employees and restore mail

| Package | Acceptance scenario | Verified level and remaining evidence |
| --- | --- | --- |
| **30 Unify directory and shared access** | Import a CSV with duplicates and invalid rows. Test aliases, address maps, groups and independent read, send-as and full permissions. Revoked delegates lose access on all paths. | **Source partial.** Alias, group, delegate and CSV handlers exist. Direct staged list membership changes affected observed mail delivery. Application-driven group, delegate and grant revocation plus invalid/duplicate import still need hosted verification. |
| **31 Control forwarding** | Inventory existing routes first. Test internal redirects, an approved external exception, default denial for new external rules, loop prevention and revocation at delivery time. | **Source partial.** [Private forwarding revocation patch](https://github.com/codexshivam/revletmail/blob/d342682416382e4d8eaccf426eb2cb7fda093308/release-one/forwarding-revocation.patch) normalizes stored recipient addresses and validates the whole group plan before any provider update. Local selectivity and idempotent-retry checks passed. [Pinned AWS SMTP and routing receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/bd865e8a45477dc635a8417c53edb1053dc0ea3a/mail-path.md) separately shows direct Stalwart/JMAP list removal: one retained match and zero removed matches in eight seconds. Not an Admin-driven or external route test; precedence, late delivery, loop and approved-exception cases remain open. |
| **32 Recover and export mail** | Restore one deleted message and a whole mailbox, verify folders and attachments, then test a full authorized export. Test expiry boundaries and held mail. Record which outcomes require a backup. | **Separate-host synthetic mailbox integrity passed; product recovery open.** [Pinned AWS cross-zone evidence](https://github.com/codexshivam/revletmail/blob/49a7ff20dc1b48fedba323ca32f80d5be1c4a4b0/release-one/aws-cross-zone.md) reconciled folder metadata, message bytes and attachment metadata after recovery. A fresh full snapshot is not a hosted deleted-item restore, approved export, expiration/hold test, or selected PITR. |
| **33 Build employee offboarding** | Run the nine-step checklist in the roadmap. Interrupt midway, resume once, and verify no old access or duplicate redirects. A hold blocks irreversible deletion. | **Offboarding fix locally verified.** [Offboarding branch](https://github.com/codexshivam/revlet/commit/fb9d4d461821dd74697d66c3cf6bddff1df1e778) and [MCP branch](https://github.com/codexshivam/revletmail-mcp/commit/9ed77ef1186c194a35db9d41cfbc9ad06939e03f): pending offboarding retains suspension and avoids premature deletion; bridge rejects later/queued calls after definitive unauthorized response. Full Admin suite and MCP loopback passed. [Private offboarding interruption fixture](https://github.com/codexshivam/revletmail/blob/9b282c3341aefa8bb2f5c745d414de4163c53b5e/release-one/offboarding-interruption-acceptance.patch): actual preview and finish actions on a Firestore emulator preserved suspension, downgrade/revocation state and other-tenant access after a stubbed provider failure following shared-grant removal. Fresh review was required; retried remaining routing without repeating the shared-provider update. The exact fixture rerun and typecheck passed. Provider, Auth/step-up, devices, domain/cache, routing lease and generic audit adapter were fixture boundaries; no legal-hold or irreversible-deletion checks. Direct JMAP list edits are not offboarding. Hosted offboarding, live provider, lease timing and hold/receipt proof remain open. |
| **34 Improve backup options** | Restore a selected point in time, verify a scheduled export and demonstrate recovery independently of the primary account. Test expiry and credential separation. | **Separate-zone restore passed; full backup acceptance open.** [Pinned AWS cross-zone evidence](https://github.com/codexshivam/revletmail/blob/49a7ff20dc1b48fedba323ca32f80d5be1c4a4b0/release-one/aws-cross-zone.md) restored from a fresh archive; 10.72s from retrieval to launch and 19.71s from capture to launch are partial timings. The [private daily verifier patch](https://github.com/codexshivam/revletmail/blob/a4a7cc012245223ab793d15fc5502da825bbebfb/release-one/recovery-daily-verification.patch) passed three new synthetic whole-selection tests; [Private scheduled checkpoint patch](https://github.com/codexshivam/revletmail/blob/8b5e14d0132da9f46e848e25b11aae714d4d699f/release-one/recovery-schedule-reconciliation.patch) passed three new local tests for final-write interruption, mismatched receipt and UTC day rollover; it doesn't prove R2, scheduled metadata/blob alignment, key custody, immutable retention, account independence, expiry or PITR. |

## Evidence and reproducibility

- [Private pending-MFA and revocation fixture](https://github.com/codexshivam/revletmail/blob/db1910c4c11508b88171393cb7348230acc08445/release-one/mfa-session-revocation.patch) exercised real Admin MFA GET/POST on Node 24 with Firebase Auth + Firestore emulators and an MFA-required synthetic organization. Before completing TOTP setup it remained unenrolled and unverified. After token revocation both existing bearer routes returned 401. A fresh bearer passed login and remained pending. Fixture and runner exited 0. Use the same disposable secret environment as the TOTP enrollment fixture, with `--config firebase.release-one-revocation.json` and `node --import tsx tests/mfa-revocation-emulator.integration.ts`. This does not verify the second browser, actual mailbox access or recovery.

- [Private scheduled checkpoint patch](https://github.com/codexshivam/revletmail/blob/8b5e14d0132da9f46e848e25b11aae714d4d699f/release-one/recovery-schedule-reconciliation.patch): a completed receipt survives a final checkpoint write interruption, and retry reconciles it without reading the now-unavailable source. A receipt for different segments fails without updating progress; rollover at 18:45 UTC starts a new day. Two new regression cases failed on the unpatched Admin base; all three new and two existing targeted recovery tests passed together after the fix on `63eeba7`. In-memory vault and synthetic keys, no actual R2/scheduler or service restore.

- [Pinned AWS SMTP and routing receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/bd865e8a45477dc635a8417c53edb1053dc0ea3a/mail-path.md) (02:28:29 UTC), request `057778c6c0eea0654f5247f657a29001b87854ca` and run `bf5acada193643799a703d115ee0f998` independently matched the handoff. Reviewed the fixed runner assertions; it sends a new ID after outage, uses direct JMAP list edits and waits eight seconds after the final message. The staging marker initially passed before Stalwart reloaded; the recorded pass is after the lab-only restart. No need to retrigger the verified fixture while the remaining checks require different access.
- The handoff reports **90 Admin tests and typecheck passed** in a separate local suite with current private patches. This is a handoff result, not an independently repeated hosted check.

- [Private webmail session-retry branch](https://github.com/codexshivam/revletmail/commit/1183bd53893cdc0d357c3c6a578e5eaf59bd11cd) is based directly on `6e0e406`; four changed files verified against the tested patch. Three new Node 24 regressions passed on clean reapplication, plus strict helper typecheck and TSX transpilation. A retry screen is shown on transient startup errors; confirmed 401/403/MFA remains distinct. No deployed result.

- [Private MFA emulator fixture](https://github.com/codexshivam/revletmail/blob/763b54c8c111890a84e331ead0c45b2679780fc4/release-one/mfa-emulator-acceptance.patch): run with only Firebase Auth and Firestore emulators, demo project `demo-revlet-release`, matching localhost Origin, no credential files and separate disposable signing and token-encryption secrets. After applying the patch, set `FIREBASE_PROJECT_ID=demo-revlet-release FIREBASE_SERVICE_ACCOUNT_KEY=emulator-only NODE_ENV=test REVLET_ACCOUNTS_FROM=invalid-fixture` and independently generated random values of at least 32 bytes in `MFA_SIGNING_SECRET` and `TOKEN_ENCRYPTION_SECRET`; invoke `firebase emulators:exec --only auth,firestore --project demo-revlet-release --config firebase.release-one-mfa.json 'node --import tsx tests/mfa-emulator.integration.ts'`. The first fixture run used a mismatched origin; an initial local replay missed the disposable encryption secret. Corrected both locally; the first successful emulator run exited 0. The replay reported a passing test script and a Firebase CLI error during shutdown (wrapper exit 2); this is not a second clean runner exit. No application code changes were made for the fixture. No browser, real Firebase, or production secure-cookie behavior tested.

- [Pinned AWS cross-zone evidence](https://github.com/codexshivam/revletmail/blob/49a7ff20dc1b48fedba323ca32f80d5be1c4a4b0/release-one/aws-cross-zone.md): archived Stalwart data/config from ap-south-1a and recovered to a disposable ap-south-1b host on a separate encrypted volume. 108,288 encrypted bytes authenticated and matched against the source archive digest; JMAP matched all four accounts. The process-confined key was discarded; no key custody, PITR, or full mail-service RPO/RTO demonstrated.
- [Private webmail 6e0e406](https://github.com/codexshivam/revletmail/commit/6e0e406372a85df350a7426ec3b587f59552bb56): reviewed branch path and exact change. Handoff reports Admin 85 tests and webmail 27 tests with one browser test exercised separately. AWS hosted Admin/Webmail used internal networking and a Firestore emulator. Initial anonymous cold requests returned 500; warm anonymous 401, repeated 429 with Retry-After; paused Admin gave 503/Retry-After 10 and resume returned 401. This does not prove signed-in flows or cover every cold-start route.
- New local [daily verifier patch](https://github.com/codexshivam/revletmail/blob/a4a7cc012245223ab793d15fc5502da825bbebfb/release-one/recovery-daily-verification.patch): run `node --test tests/recovery-daily-selection.test.mjs` on Admin. Three new tests passed: full vs. sample reporting; repeated segment and inconsistent receipt rejection; duplicate source object across two distinct captures rejected. Real local crypto with disposable keys and in-memory storage; no access to KMS or R2 and no additional AWS spend.

- [Matching AWS recovery result, 01:39:06 UTC](https://github.com/codexshivam/revlet-stage-evidence/blob/7db801c504b3cc4f79f9a6c14c93ffee0e4e61a0/recovery.md): fixed exercise via non-force recovery request. 3 messages, 6,372 archive bytes, 1 imported, 2 skipped, 3 verified on replay in 52 ms for restore plus replay only. Includes a new SMTP message with binary attachment and a fresh in-memory key. Separate Stalwart databases share the same host. No independent disaster recovery, deployment health, final cost, or production timing established.
- Applied [the private integration patch](../../staging-fixes.patch) to the exact delivery and offboarding review commits in a checkout with no remotes. The exact combined tree `c901b096a15663a8dcd0da2a4e95623344d13a42` passed 80 tests. The [private Nepal preflight follow-up](https://github.com/codexshivam/revletmail/blob/9923d53bee0e6abc48d383c513783f56507622b2/release-one/np-checkout-preflight.patch) passed 81 Admin tests before the DNS follow-up (10 focused billing tests); its regression confirms NPR-only offers, no currency fallback and continued subscription-management access without a price. Apply the private handoff `staging-fixes.patch` first, then `np-checkout-preflight.patch` and `dns-monitor.patch` using `git am` in the isolated Admin checkout. Never push that tree to the public Admin remote. No payment was made. Adding the DNS monitor follow-up brought the private integrated suite to **85 passed**, no failures or skips. Final typecheck and lint exited 0 (five existing image warnings). A clean private replay produced tree `5b9ff6e48f85d7031414d4b5c9deff1b7d997d4d`.
- Reran both portable delivery and quarantine exercises, and the authenticated Auth/Firestore Email Log Search exercise, on the integrated checkout. All exited 0. Tenant isolation, Help Desk redaction, portal pagination, scanner-outage holding and Bcc/attachment recovery remain local evidence, not hosted application acceptance.

- [Fresh AWS component report, 01:16:24 UTC](https://github.com/codexshivam/revlet-stage-evidence/blob/f18da42117767261b0f2e03aa54ab07ce4b95ac9/latest.md): the published request matched the non-force request commit. Passed private network checks, clean scanner receipt, Redis PING, existing Mailpit capture, four JMAP logins, cold-copy comparison and cross-account denial. It did **not** send fresh mail, scan through SMTP, deploy an application, or perform an encrypted backup restore.
- Local Admin base [`63eeba7`](https://github.com/codexshivam/revlet/commit/63eeba7cf3341e26b4156a191a7acf90280301c7); Node 24.24.0, JDK 25.0.5.1, Firebase CLI 16.0.1. The exact two portable exercises in the [handoff README](../../README.md) passed with Firestore and Storage emulators, no real credentials. Missing Upstash config and Java deprecation warnings were expected; script exited 0. The scanner/JMAP test service is mocked, including the unavailable/blocked verdict paths.
- [Authenticated Auth/Firestore Email Log Search regression](https://github.com/codexshivam/revlet/commit/242c5b5d550bad05e6b291751b343d2d6a5919b1): first launch did not start Auth because the normal Firebase config lacks emulator settings. Retried with the dedicated loopback config and passed. Verified Help Desk permitted search, owner lookup, a 50+1 page split with stable ordering, audit redaction, suspension with the same signed-in session, cross-org and ordinary-member denial, and authenticated client-rule denial for all four roles. Confirmed the composite index definition in source; the emulator does not enforce deployed index readiness.
- [Delivery timeline patch](https://github.com/codexshivam/revlet/commit/dd05531fda9794aca76fce286b671422bdb29e98): 76 Admin tests passed (includes two new timeline regressions); Admin typecheck passed. [Offboarding patch](https://github.com/codexshivam/revlet/commit/fb9d4d461821dd74697d66c3cf6bddff1df1e778): separate Admin suite passed 76 tests for that branch; the two branch counts overlap and must not be added. The pending-offboarding test does not replace the nine-step provider drill.
- [Webmail image patch](https://github.com/codexshivam/revletmail/commit/aa95de37202ae77c8645228415861147bd3cc12d): one synthetic Chromium run, three sanitizer/link tests, and targeted typecheck passed. Full private webmail build not run. [MCP patch](https://github.com/codexshivam/revletmail-mcp/commit/9ed77ef1186c194a35db9d41cfbc9ad06939e03f): eight tests, typecheck, lint and loopback MCP Inspector passed. The full sibling-webmail Inspector run remains unavailable; package dry-run did not publish.
- Migrator `a3d64e9`: 11 tests, typecheck, build, and the real Admin callback/compiled worker fixture passed in a sandbox with in-memory Firestore/Redis. No live ECS worker, Redis or Stalwart import was tested.
- Mobile: previous `1238e41` checks were static. The new private `release-one/bulk-spam` baseline (`ad3640e`) reports each selected message through the governance path before moving it; the handoff reports analyzer and 40 tests passed. Follow-up rows report the independent replay result. The independent Dart helper and real loopback HTTP test passed for partial report/move failures and account switches. The exact Flutter 3.50.3 application fixture using the real API and AuthNotifier passed two loopback scenarios after correcting a test-only SharedPreferences fixture. It independently verified partial report/move handling and no follow-up dispatch after account switch-away/back or a stale selection. Targeted analyzer passed. Production/device/hosted acceptance remains open. No mobile binary was built or published.
- [Nepal catalog branch](https://github.com/codexshivam/revlet-website/commit/f1e2da488aeb601ca195b1e79ad713d1b076a321) used the same regional catalog without changing advertised prices: optimized static export covered 36 routes; seven Chromium scenarios passed including all currency/period combinations and Nepal prices/JSON-LD/Contact sales. The legal-mirror test was skipped because the shared files were not included in the portable workspace.
- Provider-free billing checks passed package/entitlement matching, quota boundaries, cancellation and replay. Website quote in `/np/`: Standard NPR 400 / 4,000, Pro NPR 3,500 / 35,000, monthly / annual; Enterprise Contact sales. The private integrated Admin patch requests NPR for Nepal and rejects mismatched currency. The [follow-up preflight patch](https://github.com/codexshivam/revletmail/blob/9923d53bee0e6abc48d383c513783f56507622b2/release-one/np-checkout-preflight.patch) prevents reserving an unusable checkout and retains management links if the provider cannot quote NPR. The browser locale is only a hint, not a provider-country check. There is no verified Nepal transaction or renewal. NPR is not listed as a supported Paddle currency in the [official currency table](https://developer.paddle.com/concepts/sell/supported-currencies/); do not just rename INR to NPR or imply these rates have been confirmed by checkout.
- Anonymous HTTP checks returned 200 on Admin Logs, the webmail login and the Nepal price page. This confirms reachability only. Production deployments and rules/index entries below in the status document are earlier observations, not independent verification of the current deployed rule/index state. No release branches were merged or deployed.

## What is needed to close the gate

Use the [Hosted acceptance runbook](https://github.com/codexshivam/revletmail/blob/1b248416b47312df485cfc0c029d1e3928a8579a/release-one/hosted-acceptance-runbook.md) for the test identities, exact required observations and evidence boundaries.

1. **Staging-only execution and test identities:** Provide a restricted runner or a deployment route for the isolated Admin and webmail builds, Auth/Firestore/Storage, the test tenants, synthetic SES/MX/SMTP routes, a test relay and the trusted scanner/Firebase adapters. Verify the deployed Firestore rules and index readiness in that isolated project. Exercise live mail and all permission and forwarding evidence against the two test domains; never use customer mailboxes.
2. **Payment provider deferred by owner:** Do not run provider tests or initiate payment in this work. Settlement, renewal, refund/cancel and real provider webhooks/entitlements are unverified and not credited as passed. Enterprise remains Contact sales only and absent from purchasable product IDs.
3. **Independent recovery and cost ownership:** Give the isolated restore operator access to encrypted synthetic fixtures and independent object storage without exposing secrets in chat. Preserve the separate-zone JMAP pass. Next rehearse scheduled database plus immutable blob alignment and independent key custody outside the primary account; record selected recovery point, verified service availability, observed 24-hour RPO and 4-hour RTO bounds, expiry, and hold behavior. Verify actual EC2 termination (scheduled 12:56 UTC / 18:41 Nepal time), removal of the temporary publisher deploy key after shutdown, and cumulative charges below USD 25. No AWS resources were provisioned for these checks. The evidence publisher cannot run new application code or verify billing/termination.

## Feature-level backlog

All 82 feature boxes from phases 0–3 remain unchecked for **full release acceptance**. Scenario evidence is above; explicit local checks do not close an end-to-end requirement.

### Phase 0

**01 Separate administrative permissions**

- [ ] P0 · Role-based administrator permissions — Local Auth/Firestore Help Desk and tenant scope passed; hosted owner/compliance/export checks open.

**02 Check authentication and recovery**

- [ ] P0 · Mandatory two-factor authentication — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · Passkeys — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Employee account suspension — Local test blocked search and quarantine release after suspension; live protocols and sessions open.
- [ ] P0 · Force password reset — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Sign out from all devices — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Active session management — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Login activity history — Synthetic security incident recording passed; actual login history or alert delivery open.
- [ ] P0 · Suspicious login alerts — Synthetic security incident recording passed; actual login history or alert delivery open.
- [ ] P0 · Account recovery controls — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.

**03 Verify mail service readiness**

- [ ] P0 · Secure transport (TLS) — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · SPF validation — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · DKIM signing and validation — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · DMARC validation and enforcement — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · IMAP access — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · SMTP submission — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P2 · POP3 access — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · Application-specific passwords — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.

**04 Protect recoverability early**

- [ ] P0 · Automated encrypted backups — Synthetic encrypted fixture and recovery passed; independent staged restore and measurements open.
- [ ] P0 · Tested disaster recovery — Synthetic encrypted fixture and recovery passed; independent staged restore and measurements open.


### Phase 1

**12 Build the email logs page**

- [ ] P0 · Email Log Search — Local Auth/Firestore search and pagination passed; hosted browser/provider correlation open.

**15 Add domain health monitoring**

- [ ] P0 · Custom domain verification — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Automatic MX record verification — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · SPF configuration assistant — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · DKIM key generation — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · DMARC configuration assistant — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · DNS health dashboard — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.


### Phase 2

**20 Confirm scanning before delivery**

- [ ] P0 · Spam filtering — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Malware scanning — Clean AWS scanner receipt and mocked scanner failure/blocked verdict observed; wired inbound/outbound scan open.
- [ ] P0 · Pre-delivery message scanning — Clean AWS scanner receipt and mocked scanner failure/blocked verdict observed; wired inbound/outbound scan open.
- [ ] P0 · Scan malicious attachments — Clean AWS scanner receipt and mocked scanner failure/blocked verdict observed; wired inbound/outbound scan open.
- [ ] P0 · Block dangerous executable files — Local filename/MIME decision checks passed; hosted quarantine channel checks open.
- [ ] P0 · Detect attachments containing scripts — Local filename/MIME decision checks passed; hosted quarantine channel checks open.
- [ ] P0 · Detect misleading file extensions — Local filename/MIME decision checks passed; hosted quarantine channel checks open.

**21 Control trusted and blocked sources**

- [ ] P0 · Manage address lists — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Blocked senders — Local deny precedence partially verified; live expiry and removal open.
- [ ] P0 · Blocked domains — Local deny precedence partially verified; live expiry and removal open.
- [ ] P0 · Approved sender lists — Local deny precedence partially verified; live expiry and removal open.
- [ ] P1 · IP allowlist — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · Inbound gateway identification — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.

**22 Detect impersonation**

- [ ] P0 · Own-domain spoofing protection — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Employee name impersonation protection — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · Similar domain detection — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · CEO and executive impersonation protection — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Group address spoofing protection — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Unauthenticated email warnings — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.

**23 Warn users and accept reports**

- [ ] P0 · Report spam — Authenticated report handler/component exists; updated private mobile baseline submits governance reports; partial failure, account switching and hosted acceptance are separate checks.
- [ ] P0 · Report phishing — Authenticated report handler/component exists; bulk reporting not complete and hosted acceptance open.
- [ ] P0 · Malicious URL detection — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · External image protection — Web Chromium isolated per-message control passed; mobile-device run open.
- [ ] P0 · Warn before opening suspicious links — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · External recipient warnings — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.

**24 Protect outbound reputation**

- [ ] P0 · Outbound spam protection — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Suspicious sending detection — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Account sending limits — Provider-free cap and window tests passed; hosted route enforcement open.

**25 Preserve quarantined messages**

- [ ] P0 · Attachment compliance — Encrypted emulated storage and release proof partial; live MIME, RBAC and provider acceptance open.
- [ ] P0 · Administrator quarantine — Encrypted emulated storage and release proof partial; live MIME, RBAC and provider acceptance open.

**26 Manage quarantine reviews**

- [ ] P1 · Quarantine summary emails — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · Detect encrypted archives from unknown senders — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · Detect unusual attachment types — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.

**27 Evaluate advanced inspection**

- [ ] P2 · Attachment sandboxing — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · Identify shortened URLs — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · Scan linked images — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · Click-time URL protection — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P2 · IMAP link protection — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P2 · Image proxy exceptions — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P1 · ARC support for forwarded email — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.


### Phase 3

**30 Unify directory and shared access**

- [ ] P0 · Recipient address mapping — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Email aliases — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Mailbox delegation — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Shared mailboxes — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Send as another authorized address — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · CSV user import — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.

**31 Control forwarding**

- [ ] P0 · Automatic external forwarding — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.
- [ ] P0 · Internal forwarding — Independent feature-level acceptance is open; see its package's acceptance scenario and evidence above.

**32 Recover and export mail**

- [ ] P0 · Deleted email recovery — Synthetic selected/full restore passed; real isolated deletion, expiry, held mail and export open.
- [ ] P0 · Deleted mailbox recovery — Synthetic selected/full restore passed; real isolated deletion, expiry, held mail and export open.
- [ ] P0 · Individual email restoration — Synthetic selected/full restore passed; real isolated deletion, expiry, held mail and export open.
- [ ] P0 · Full mailbox export — Synthetic selected/full restore passed; real isolated deletion, expiry, held mail and export open.

**34 Improve backup options**

- [ ] P1 · Point-in-time mailbox restoration — Local scheduled/replay and independent fixture storage partial; immutable retention and point-in-time hosted restore open.
- [ ] P1 · Scheduled organization exports — Local scheduled/replay and independent fixture storage partial; immutable retention and point-in-time hosted restore open.
- [ ] P1 · Independent immutable backups — Local scheduled/replay and independent fixture storage partial; immutable retention and point-in-time hosted restore open.

