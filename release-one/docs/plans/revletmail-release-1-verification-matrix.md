# Release 1 independent acceptance matrix

**Release gate: NO-GO.** This records an independent run on 21 December 2026 against handoff `837d76b`. "Local" means synthetic offline, browser, or emulator checks; "component" means the installed AWS publisher; neither means hosted release acceptance. `Open` means the full scenario is not accepted, even if part passed. Package 27 is a separate pilot; do not enable unknown verdicts.

## Phase 0: Establish the baseline

| Package | Acceptance scenario | Verified level and remaining evidence |
| --- | --- | --- |
| **00 Map the mail paths** | Trace a synthetic message through each supported channel. Record the component that authenticates, checks policy, signs, sends, reports and stores it. Mark unobserved stages unknown. | **Source mapped; component partial.** Web/mobile API, scheduled and MCP source share the submission path; MX/JMAP exist in component evidence. Trace signed fresh delivery across all in-scope channels and retain correlation receipts. |
| **01 Separate administrative permissions** | A help desk user can investigate a permitted delivery without viewing content, exporting audit records or releasing mail. Tests deny cross-organization reads, including by ID and cursor. | **Local role and rules tests.** Auth/Firestore fixture verified Help Desk can search but cannot read audit/security/quarantine summaries; cross-organization ID/cursor, unaffiliated member, and suspended member searches were denied. Help Desk export/quarantine-release authority, cross-tenant deployed sessions, and hook-up still require hosted checks. |
| **02 Check authentication and recovery** | Test enrollment, recovery, forced resets, session inventory and revocation with active clients. Record an alert and audit event for a simulated risky sign-in. Verify that the last administrator can recover access. | **Component and local tests.** Four AWS JMAP sign-ins. The Admin tests rejected disabled/revoked tokens and invalid MFA requests; the delivery emulator recorded a suspicious-login incident. Live reset, MFA/passkeys, active-client revocation and last-admin recovery have not been exercised. |
| **03 Verify mail service readiness** | Capture test evidence for inbound authentication, outbound signatures, transport and credential revocation. Test protocol switches for existing and new accounts. Record every unsupported combination. | **Component partial.** Stalwart login/component report is not a protocol matrix. Record TLS plus SPF/DKIM/DMARC, IMAP/SMTP/POP switches and app-password revocation using test domains. |
| **04 Protect recoverability early** | Restore an encrypted backup into an isolated environment, measure loss and elapsed time, reconcile messages and attachments, and record gaps. Block broad rollout until the drill passes. | **Local recovery partial.** Cold-copy comparison and synthetic encrypted recovery are not a hosted backup drill. Restore an encrypted fixture under independent credentials; hash attachments, reconcile counts and measure RPO ≤24h and RTO ≤4h. |

## Phase 1: Investigate delivery and audit activity

| Package | Acceptance scenario | Verified level and remaining evidence |
| --- | --- | --- |
| **10 Capture submission events** | Correlate web, mobile API, scheduled, permitted MCP and SMTP submissions. A rejection before quota reservation is visible. Duplicate callbacks leave quota and event counts unchanged. | **Firebase emulator passed.** Two synthetic tenants, repeat ingress with no duplicate row, binding-conflict rejection and unknown domain rejection. Cross-channel correlation, live provider acknowledgments and pre-quota checks across all channels remain open. |
| **11 Track each recipient** | Replay separate remote acceptance, delay, bounce, complaint and rejection events in varying order. Each recipient has the right timeline and unresolved events remain visible to operations. | **Timeline fix tested; live provider open.** [Timeline fix](https://github.com/codexshivam/revlet/commit/dd05531fda9794aca76fce286b671422bdb29e98) records outcome time rather than callback arrival. A synthetic two-recipient regression covered delay, acceptance, bounce, complaint and rejection; no test signed SES staging callbacks or unmatched-event escalation. |
| **12 Build the email logs page** | Find a test invoice by address, time, ID or status. Show who accepted it and when. Unauthorized searches fail. Diagnostics contain no subject, body, raw headers, attachment names or hidden recipients. | **Firestore rules verified locally.** Both anonymous rule denial and diagnostic projection passed. Authenticated 50+1 pagination, owner ID search, Help Desk address/time/status search and exact redaction passed. Need staging browser, deployed rules, composite index READY and TTL health in the isolated project. |
| **13 Cover inbound and internal mail** | Demonstrate an inbound rejection, a local mailbox write, an internal message and a routing failure. A scanner pass alone never counts as delivery. Unattributed connections stay out of tenant views. | **Component partial.** Site report did not send a new message. Capture fresh inbound rejection, local delivery, internal delivery, route failure and isolation for unattributed connections. |
| **14 Extend administrator audit history** | Filter on actor, action, target, result and time. Search access, policy changes, releases and exports produce redacted audit events. Verify pagination, authorized export and expiry. | **Local search evidence.** The authenticated fixture generated exactly three redacted search audit rows for three allowed requests, none for denied requests. Policy/release/export activity, permissions, retention and complete audit filtering remain open. |
| **15 Add domain health monitoring** | Simulate changed records, timeouts and recovery. Show last successful verification, current evidence and corrective instructions. Do not change customer DNS. | **Open.** Run synthetic DNS changes, timeouts and recovery for noncustomer domains; verify recommendations and timestamps. |

## Phase 2: Protect messages and review quarantine

| Package | Acceptance scenario | Verified level and remaining evidence |
| --- | --- | --- |
| **20 Confirm scanning before delivery** | An isolated clean fixture passes, a harmless scanner test fixture is contained, and scanner failure follows the documented retry or hold policy. Record verdicts for inbound and outbound routes. | **Component plus mocked scanner checks.** AWS had a clean scanner fixture only. Emulator scanner blocked bad verdicts and failed closed when unavailable. Verify clean/blocked/retry through actual staged inbound and outbound SMTP with a harmless scanner test fixture. |
| **21 Control trusted and blocked sources** | Prove precedence with conflicting entries. A trusted sender cannot skip malware checks. Gateway identity derives from configured infrastructure. Test expiry and removal. | **Local precedence checks.** Local tests rejected sender exceptions overriding deny and employee/domain warnings. Live expiry, gateway identity and non-bypass of malware scanning remain open. |
| **22 Detect impersonation** | Test own-domain, employee, group, executive and lookalike cases against legitimate forwarded messages. Show why each warning fired and measure false positives before blocking. | **Open.** Prove all impersonation cases and benign forwarding; record false-positive baseline. |
| **23 Warn users and accept reports** | Test web and mobile reports, external-recipient warnings, blocked image loads and suspicious link prompts. Reports have a review destination, permission checks and feedback status. | **Web browser fix; mobile gap.** [Webmail fix](https://github.com/codexshivam/revletmail/commit/aa95de37202ae77c8645228415861147bd3cc12d) passed a Chromium fixture: no external request until per-message opt-in, CID preserved, second message stays blocked. Local link/sanitizer regressions passed. Mobile bulk Report spam only moves mail; webmail has additional move-only labels. Hosted reports, notices, incident feedback and clients remain unverified. |
| **24 Protect outbound reputation** | Simulate bursts, bounces and complaints. Test account throttling, organization pause, alerts and authorized recovery. Keep monthly sends separate from rolling 24-hour recipient counts. | **Local quota and moderation checks.** Rolling limits, recipient bursts, cap rejection and one quota reservation on release replay verified in local tests/emulator. No live bursts, complaints, throttles, pause, notifications or reactivation verified. |
| **25 Preserve quarantined messages** | Store an encrypted original and envelope before acknowledging a hold. Re-scan on approved release, preserve attachments and recipient privacy, and reconcile ambiguous delivery without sending twice. Older incomplete items stay blocked. | **Firestore/Storage emulator passed.** Encrypted original not exposed in Firestore or anonymously retrievable; cross-tenant decryption denied; mocked scanner outage and suspension blocked release. Attachment bytes and visible/Bcc envelope survived, duplicate release suppressed. No real staging SMTP or provider delivery tested. |
| **26 Manage quarantine reviews** | Test scoped review, sender requests, rejection, expiry, configurable digests and audit history. Encrypted or uninspectable archives are labeled explicitly. A digest cannot directly authorize release. | **Open.** Exercise scoped reviewer authority, request/reject, expiry, digest and explicit archive labeling in the application. |
| **27 Evaluate advanced inspection** | Pilot each option separately with privacy, latency and client compatibility tests. Document what IMAP clients can actually enforce. Do not mark unknown verdicts clean. | **Not piloted.** Separate pilot for advanced URL/image/attachment/ARC options; no unsupported or unknown result represented as clean. |

## Phase 3: Manage employees and restore mail

| Package | Acceptance scenario | Verified level and remaining evidence |
| --- | --- | --- |
| **30 Unify directory and shared access** | Import a CSV with duplicates and invalid rows. Test aliases, address maps, groups and independent read, send-as and full permissions. Revoked delegates lose access on all paths. | **Source partial.** Alias, group, delegate and CSV handlers exist. Exercise invalid/duplicate import and grant revocation on each hosted execution path. |
| **31 Control forwarding** | Inventory existing routes first. Test internal redirects, an approved external exception, default denial for new external rules, loop prevention and revocation at delivery time. | **Source partial.** Approval guard is present for outbound or group destinations; test real route precedence, revocation, loops, held mail and approved exception. |
| **32 Recover and export mail** | Restore one deleted message and a whole mailbox, verify folders and attachments, then test a full authorized export. Test expiry boundaries and held mail. Record which outcomes require a backup. | **Local recovery partial.** Synthetic selected item/full fixture restore exercised; perform authorized staged deletion/restore, holds/expiry and export using independent storage. |
| **33 Build employee offboarding** | Run the nine-step checklist in the roadmap. Interrupt midway, resume once, and verify no old access or duplicate redirects. A hold blocks irreversible deletion. | **Offboarding fix locally verified.** [Offboarding branch](https://github.com/codexshivam/revlet/commit/fb9d4d461821dd74697d66c3cf6bddff1df1e778) and [MCP branch](https://github.com/codexshivam/revletmail-mcp/commit/9ed77ef1186c194a35db9d41cfbc9ad06939e03f): pending offboarding retains suspension and avoids premature deletion; bridge rejects later/queued calls after definitive unauthorized response. Full Admin suite and MCP loopback passed. Still need interrupted nine-step checklist, external provider, lease timing and hold/receipt proof. |
| **34 Improve backup options** | Restore a selected point in time, verify a scheduled export and demonstrate recovery independently of the primary account. Test expiry and credential separation. | **Local recovery partial.** Synthetic scheduled export replay and separate encrypted fixture storage exercised; verify point-in-time and restore from independent immutable backup with staged access/expiry. |

## Evidence and reproducibility

- [Fresh AWS component report, 01:16:24 UTC](https://github.com/codexshivam/revlet-stage-evidence/blob/f18da42117767261b0f2e03aa54ab07ce4b95ac9/latest.md): the published request matched the non-force request commit. Passed private network checks, clean scanner receipt, Redis PING, existing Mailpit capture, four JMAP logins, cold-copy comparison and cross-account denial. It did **not** send fresh mail, scan through SMTP, deploy an application, or perform an encrypted backup restore.
- Local Admin base [`63eeba7`](https://github.com/codexshivam/revlet/commit/63eeba7cf3341e26b4156a191a7acf90280301c7); Node 24.24.0, JDK 25.0.5.1, Firebase CLI 16.0.1. The exact two portable exercises in the [handoff README](../../README.md) passed with Firestore and Storage emulators, no real credentials. Missing Upstash config and Java deprecation warnings were expected; script exited 0. The scanner/JMAP test service is mocked, including the unavailable/blocked verdict paths.
- [Authenticated Auth/Firestore Email Log Search regression](https://github.com/codexshivam/revlet/commit/242c5b5d550bad05e6b291751b343d2d6a5919b1): first launch did not start Auth because the normal Firebase config lacks emulator settings. Retried with the dedicated loopback config and passed. Verified Help Desk permitted search, owner lookup, a 50+1 page split with stable ordering, audit redaction, suspension with the same signed-in session, cross-org and ordinary-member denial, and authenticated client-rule denial for all four roles. Confirmed the composite index definition in source; the emulator does not enforce deployed index readiness.
- [Delivery timeline patch](https://github.com/codexshivam/revlet/commit/dd05531fda9794aca76fce286b671422bdb29e98): 76 Admin tests passed (includes two new timeline regressions); Admin typecheck passed. [Offboarding patch](https://github.com/codexshivam/revlet/commit/fb9d4d461821dd74697d66c3cf6bddff1df1e778): separate Admin suite passed 76 tests for that branch; the two branch counts overlap and must not be added. The pending-offboarding test does not replace the nine-step provider drill.
- [Webmail image patch](https://github.com/codexshivam/revletmail/commit/aa95de37202ae77c8645228415861147bd3cc12d): one synthetic Chromium run, three sanitizer/link tests, and targeted typecheck passed. Full private webmail build not run. [MCP patch](https://github.com/codexshivam/revletmail-mcp/commit/9ed77ef1186c194a35db9d41cfbc9ad06939e03f): eight tests, typecheck, lint and loopback MCP Inspector passed. The full sibling-webmail Inspector run remains unavailable; package dry-run did not publish.
- Migrator `a3d64e9`: 11 tests, typecheck, build, and the real Admin callback/compiled worker fixture passed in a sandbox with in-memory Firestore/Redis. No live ECS worker, Redis or Stalwart import was tested.
- Mobile `1238e41`: seven static source checks only. No Flutter runtime or device was available. No mobile binary was built or published. Bulk Report spam is still not submitting a governance incident.
- [Nepal catalog branch](https://github.com/codexshivam/revlet-website/commit/f1e2da488aeb601ca195b1e79ad713d1b076a321) used the same regional catalog without changing advertised prices: optimized static export covered 36 routes; seven Chromium scenarios passed including all currency/period combinations and Nepal prices/JSON-LD/Contact sales. The legal-mirror test was skipped because the shared files were not included in the portable workspace.
- Provider-free billing checks passed package/entitlement matching, quota boundaries, cancellation and replay. Website quote in `/np/`: Standard NPR 400 / 4,000, Pro NPR 3,500 / 35,000, monthly / annual; Enterprise Contact sales. The Admin billing SDK requests INR for Nepal and its fallback can display NPR. There is no verified Nepal transaction or renewal. NPR is not listed as a supported Paddle currency in the [official currency table](https://developer.paddle.com/concepts/sell/supported-currencies/); do not just rename INR to NPR or imply these rates have been confirmed by checkout.
- Anonymous HTTP checks returned 200 on Admin Logs, the webmail login and the Nepal price page. This confirms reachability only. Production deployments and rules/index entries below in the status document are earlier observations, not independent verification of the current deployed rule/index state. No release branches were merged or deployed.

## What is needed to close the gate

1. **Staging-only execution and test identities:** Provide a restricted runner or a deployment route for the isolated Admin and webmail builds, Auth/Firestore/Storage, the test tenants, synthetic SES/MX/SMTP routes, a test relay and the trusted scanner/Firebase adapters. Verify the deployed Firestore rules and index readiness in that isolated project. Exercise live mail and all permission and forwarding evidence against the two test domains; never use customer mailboxes.
2. **Billing Test Store:** Provide sandbox access or have the owner run USD, INR and Nepal purchase/renewal receipts, refund/cancel and entitlement/webhook tests. Decide on an NPR-capable checkout or an explicit alternative for Nepal before advertising checkout currency. Enterprise remains sales-assisted and absent from purchasable product IDs.
3. **Independent recovery and cost ownership:** Give the isolated restore operator access to encrypted synthetic fixtures and independent object storage without exposing secrets in chat. Record point-in-time, message and attachment counts/digests, 24-hour RPO, 4-hour RTO, integrity, expiry and hold behavior. Verify actual EC2 termination (scheduled 12:56 UTC / 18:41 Nepal time), removal of the temporary publisher deploy key after shutdown, and cumulative charges below USD 25. No AWS resources were provisioned for these checks. The evidence publisher cannot run new application code or verify billing/termination.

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

- [ ] P0 · Report spam — Authenticated report handler/component exists; bulk reporting not complete and hosted acceptance open.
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

