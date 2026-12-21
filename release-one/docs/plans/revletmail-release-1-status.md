# RevletMail Release 1 implementation status

**21 December follow-up.** [Cross-zone restore and hosted application results](../../aws-cross-zone.md) extend the earlier evidence. The decision remains NO-GO. Provider verification is deferred.

**Partial production rollout on 20 December 2026.** The [Release 1 backlog](revletmail-enterprise-backlog.md) covers packages 00–34. Deployment evidence below applies to specific services. The phase acceptance checks remain open.

## Staging update on 21 December 2026

See the [Dot handoff](release-one-dot.md) for the temporary host, expiry, verified component checks and remaining integration work. Two mail domains, four test mailboxes, direct capture, local SMTP delivery, cross-account denial and a cold-copy comparison passed. Full application and encrypted recovery drills remain open.

## Updated private handoff verification (a5ed121)

**Release 1 remains NO-GO.** The [verification matrix](revletmail-release-1-verification-matrix.md) retains all 24 packages and 82 feature requirements with separate local, staging component and hosted acceptance outcomes.

- **Phase 0:** [Fresh AWS recovery evidence](https://github.com/codexshivam/revlet-stage-evidence/blob/7db801c504b3cc4f79f9a6c14c93ffee0e4e61a0/recovery.md) matched the requested SHA. The fixed exercise sent a synthetic SMTP payload with a binary attachment and exercised encrypted import/replay on a second Stalwart database. Three messages were verified; one was imported, two skipped; restore and replay took 52 ms, excluding export and startup. Same host and ephemeral test key. Independent disaster recovery and RPO/RTO remain unverified.
- **Phase 1:** Combined the exact delivery timeline and offboarding commits and applied the private handoff patch locally. Portable delivery, quarantine and authenticated log search exercises passed. The [DNS follow-up](https://github.com/codexshivam/revletmail/blob/70440927b7c502b141e3224551f6eb072c8f76bc/release-one/dns-monitor.patch) passed changed-MX, timeout, recovery, Redis-outage and concurrent timestamp scenarios in four synthetic tests. Hosted deployments, live provider correlation and deployed indexes remain open.
- **Phase 2:** The [private webmail patch](https://github.com/codexshivam/revletmail/commit/83c0f12360dc28787c92bb9e357e9ab7b8d59ce8) labels folder moves separately from real spam or phishing reports. Two regression checks passed; live scanner and report receipts remain open. The [private mobile bulk-spam follow-up](https://github.com/codexshivam/revletmail-app/commit/0074ec0e8005bb85271e47723ebba27354bed87c) passed two Flutter loopback fixtures for partial failure and account switching, plus targeted analysis. A test-only SharedPreferences setup error was fixed before rerunning. No full device validation or deployment.
- **Phase 3:** Same-host recovery passed; independent keys/storage, PITR, provider revocation, interrupted offboarding and forwarding still need staging capacity.
- **Billing:** The integrated handoff requests NPR; the [private preflight follow-up](https://github.com/codexshivam/revletmail/blob/9923d53bee0e6abc48d383c513783f56507622b2/release-one/np-checkout-preflight.patch) prevents incompatible checkout before reservation and retains subscription management if NPR is unavailable. No provider checkout, settlement or renewal was verified. Enterprise remains Contact sales only.
- **Validation:** 80 tests on the exact handoff integration; 85 tests after adding the private billing and DNS follow-ups, no failures or skips. The exact final tree passed typecheck; the first run found a TypeScript narrowing error in the DNS test fixture, corrected before rerunning. Lint reran successfully on the final tree, with five existing image warnings. No changes published to the public Admin repository, no deployments, no customer mailboxes, and no mobile binary.

## Independent remote verification on 21 December 2026

**Release 1 remains NO-GO.** See the [requirement-by-requirement verification matrix](revletmail-release-1-verification-matrix.md) for all 24 acceptance packages and 82 feature requirements across phases 0–3. The remaining hosted gates are not credited by local results.

- Phase 0: the [fresh AWS component report](https://github.com/codexshivam/revlet-stage-evidence/blob/f18da42117767261b0f2e03aa54ab07ce4b95ac9/latest.md) matches the requested run and passed. Its four JMAP logins, clean scanner, Redis, Mailpit capture and cold-copy checks don't establish protocol, identity or encrypted-recovery acceptance.
- Phase 1: both portable Firebase exercises and the [authenticated log-search fixture](https://github.com/codexshivam/revlet/commit/242c5b5d550bad05e6b291751b343d2d6a5919b1) passed. It verified two-tenant isolation, permissions, pagination and redaction. The [delivery timeline fix](https://github.com/codexshivam/revlet/commit/dd05531fda9794aca76fce286b671422bdb29e98) passed local regression. Live mail evidence, deployed index/rules health, DNS and audit export remain open.
- Phase 2: local scanner outage/rejection, encryption, attachment/Bcc handling and release replay passed. [Webmail image protection](https://github.com/codexshivam/revletmail/commit/aa95de37202ae77c8645228415861147bd3cc12d) passed isolated Chromium; real inbound/outbound SMTP scan coverage, report/review flows and provider delivery remain open.
- Phase 3: [offboarding lifecycle](https://github.com/codexshivam/revlet/commit/fb9d4d461821dd74697d66c3cf6bddff1df1e778) and [MCP revocation](https://github.com/codexshivam/revletmail-mcp/commit/9ed77ef1186c194a35db9d41cfbc9ad06939e03f) fixes passed targeted tests. Synthetic encrypted backup/restore and migrator callback fixtures passed; independent hosted restore, forwarding and interrupted offboarding remain open.
- [Website regional catalog](https://github.com/codexshivam/revlet-website/commit/f1e2da488aeb601ca195b1e79ad713d1b076a321) passed Chromium for USD, INR, NPR and both billing periods. Enterprise remains Contact sales only. The observed Nepal offering request is INR; actual NPR charge/renewal is unverified.
- These are review branches only. Production was not modified. The AWS publisher cannot deploy the applications or confirm actual termination or cumulative charges.

## Production observations (historical)

- Cloudflare website version `40eb5f49-e0ab-4380-8f17-5f20e8093019` passed browser checks for monthly and annual prices on all three plans in USD, INR and NPR. Enterprise remains sales-assisted. No payment-provider products were created.
- Amplify Admin Center deployments 93–98 and RevletMail deployments 80–82 succeeded. The [production log page](https://app.revlet.me/services/email/logs) requires sign-in. Anonymous Chrome checks reached the login pages. Cloudflare challenge requests returned HTTP 401 in headless Chrome. Authenticated tenant searches and mailbox delivery still need isolated tests.
- Firestore rules deployed to `revlet`. The new mailDeliveryEvents composite index reached READY and the expireAt policy reached ACTIVE. The pre-existing remote dns_snapshots override was preserved. No storage rules changed.
- The delivery event receiver returned 401 without credentials and 400 for an authenticated empty payload. AWS Systems Manager stores the delivery credential at `/revlet/production/delivery-event-secret` in ap-south-1. Stalwart has a separate authenticated local delivery webhook for ham and spam ingestion. Empty authorized and unauthorized probes returned 204 and 401. SES publishes six expected event types to SNS and a confirmed HTTPS subscription exists. Neither proves that each domain emits correlated events.
- Lightsail host `revlet-mail-stalwart` matches the MX. Stalwart v1.1.1 was healthy. ClamAV daemon, freshclam and milter were running. Rspamd was inactive. Do not infer scanner coverage from process health. Lightsail automatic snapshots are enabled at 18:00 UTC. The encrypted R2 job runs at 18:45 UTC with a 30-day retention lock. The 19 December window authenticated all 69 objects in nine segments (556,733 bytes). Public IMAP, POP3, SMTP submission and HTTPS negotiated TLS 1.3 with a valid certificate. Snapshot consistency and recoverability remain unproven.
- Remote MCP is part of RevletMail. Public authorization metadata returned 200. The standalone bridge and mobile changes were pushed as source. No package, marketplace or app store release was performed. Mobile binaries were skipped by request.

## Migration worker rollout

AWS ECS Fargate service `revlet-migrator` in ap-south-1 reached COMPLETED on revision 2. One of one desired tasks was running. One vCPU, 2 GiB RAM and a public IPv4 address incur continuous charges. There is no inbound rule. Egress is restricted to TCP 443 and 993. See the [worker operations guide](../../revlet-migrator/README.md).

The first task received three signature failures because Amplify omitted the callback setting. Consumption was paused until Admin Center passed signed callback validation and replay checks. Revision 2 uses the nonroot image built from `9e45cdf`. The ECR scan returned an empty findings count map. The final task reported no authentication, reservation or fatal errors in the inspected log sample. Ready, in-flight, dead-letter and lease counts were all zero. Confirm the actual outcomes in migration history before treating the three earlier entries as successful imports.

Admin Center build 96 includes the certificate signing configuration. Final probes returned HTTP 400 for signed empty callback input, 409 on replay, 401 for unauthenticated delivery events and 400 for authenticated empty delivery events. No certificate was issued during verification. The production smoke checks did not initiate new imports.

## Decisions and access needed from the owner

1. Use the [staging checklist](revletmail-release-1-staging.md) to provision an isolated mail host, a capture-only delivery target, two disposable organizations and a restore target. Keep passwords and signing material in their secret stores.
2. The maintenance window was approved. Initial targets are 24 hours of potential loss and four hours to recover. Assign a separate recovery custodian and restrict KMS access. Incident reporting currently goes to the in-product security queue.
3. Supply the Entra application ID and tenant consent for Microsoft 365 imports if required. Verify provider account access, checkout and renewal amounts for Standard and Pro. Keep Enterprise contact-only until entitlements and products are approved.
4. Prefer IMAPS port 993. Port 143 is blocked. For a provider that requires STARTTLS, identify its destination ranges for a separate scoped network review.

## What changed and what remains

| Packages | Local implementation | Remaining release gate |
| --- | --- | --- |
| 00–03 | Fresh authorization for log search and offboarding. Suspended or reassigned destinations stop migration on lease renewal. MCP discards queued requests after HTTP 401. | Sign-in history and unfamiliar-client alerts are in the security queue. Verify protocol disconnects, forced resets, recovery, signing, inbound authentication, last-admin recovery and MFA enforcement across every client. |
| 04, 32, 34 | [Backup tool](../../revlet/scripts/mail-backup.mjs) encrypts an existing snapshot, checks the upload receipt against the Worker contract, and authenticates restore output. Synthetic round trip and corruption checks passed. Existing account recovery remains available. | Scheduled snapshots and locked blob backups are enabled. The [mailbox utility](../../revlet/scripts/mailbox-recovery.mjs) supports enrolled exports, selected snapshots and additive item or mailbox recovery. Enroll scheduled exports, reconcile database and blob versions, isolate key custody and run a full rebuild and real mailbox restore in staging. |
| 10–14 | [Email Log Search](../../revlet/docs/email-log-search.md) indexes seven days of organization events. Audited searches support addresses, identifiers, time, channel and status. Sources include policy blocks, submission, SES and scanner outcomes. Pro adds quarantine and audit views. | Local delivery ingestion is configured. Verify attribution, Bcc, retry, bounce, authentication, TLS and event gaps with live staging mail. Application writes are best effort. |
| 15 | Scheduled domain checks rotate through ten active organizations per scheduler run. The domain panel shows the last check and previous healthy time. | Verify scheduler cadence, audit transitions and freshness at tenant scale. DNS changes appear in Security incidents. Verify notification delivery. The rotation is not a guaranteed interval per domain. |
| 20–24, 27 | Outbound attachment filename and MIME checks, external-domain warnings in web and mobile compose, destination prompts for risky web links and external mobile links. Existing sender quotas and provider feedback remain in place. | Source controls, identity warnings, spam and phishing reports, review and burst limits are implemented. Verify full spam filtering, mixed-tenant decisions, scanner failure and archive handling. Advanced sandboxing, reputation and external-client coverage remain open. |
| 25–26 | Redacted quarantine status is visible to authorized Pro roles. Incomplete messages remain blocked from release. | Outbound originals are encrypted with recipient roles. Release checks active sender, attachment bytes, scan and quota. Ambiguous results remain pending. Verify real delivery, reconcile pending results, clean up expired objects, and finish inbound preservation, review requests and digests. |
| 30–31, 33 | Suspend an employee first. Under Paused & Deleted, choose Offboard employee, review changes and complete step-up verification. The action revokes devices and sessions, invalidates earlier MCP grants and scheduled sends, and removes group and shared mailbox access. Retry from the same menu after interrupted removal. | Verify provider state after each failure. Team membership removal, hold review and group exceptions are implemented. Verify role removal, forwarding and loop prevention. Finish successor handover, departure replies and custody and deletion checks. Do not treat removal of mailbox access as complete employee offboarding. |

## Local verification

| Product | Passing tests | Other evidence |
| --- | ---: | --- |
| Admin Center | 74 | Type check, lint with warnings, security check, production build |
| Webmail | 25 | Type check, lint with warnings, production build |
| MCP bridge | 7 | Inspector, packaged archive checksums, type check, lint. Existing distribution archives have not been republished. |
| Migrator | 11 | Type check and build |
| Revlet Mail mobile | 40 | Flutter analysis clean. Gitleaks passed for Dart and iOS. Android flagged a Google API key pattern in the pre-existing ignored Google services configuration. Review its application restrictions before release. |
| Website | 7 | Webpack export, browser checks for all currencies and intervals, local links, sitemap, redirect destinations and mirrored policies. Turbopack reported a local port permission error. |

The release scan flagged the modified .env.example path in Admin Center. New settings are blank placeholders. Gitleaks found no secret in the staged changes. The other four scoped audits passed. Local fixture results do not demonstrate production enforcement. The live webmail check confirmed an active mailbox and the temporary session was closed. Admin Center authentication failed. No credentials are retained in this document.

## Isolated checks completed

The Firestore and Storage emulator suite verified two-tenant isolation, anonymous access denial, duplicate callbacks, sign-in changes, private storage and encrypted retrieval. A separate [moderation exercise](../checks/release-one-quarantine.ts) used simulated scanner and JMAP responses with real emulator transactions. It verified temporary failure, blocked content, suspended senders, restored attachment bytes, blind recipient handling and one quota reservation across retries. Run from revlet with Node 24 and JDK 25.

    FIREBASE_SERVICE_ACCOUNT_KEY=emulator-only firebase emulators:exec --only firestore,storage --project demo-revlet-release 'node --import tsx ../docs/checks/release-one-quarantine.ts'

## Staging sequence

1. Use two disposable organizations on an isolated mail system. Install the Admin Center before the worker and clients. Existing submissions have no reliable Bcc distinction, so their recipient lists remain hidden. Confirm only new To and Cc addresses are searchable.
2. Replay a delayed, accepted and bounced delivery, including duplicate callbacks. Check the recipient timeline against SMTP and provider evidence. Test a denied role, a revoked role and a second organization.
3. Use harmless scanner fixtures and a simulated scanner outage. Verify attachment handling, message integrity, alerts, retries and the exact quota effect before enabling any new release path.
4. Give a test user group membership, an alias, delegated access, a registered client, a pending scheduled send and an active migration. Interrupt offboarding, resume and verify every removal. Confirm reactivation cannot revive old sends or credentials.
5. Follow the [storage guide](../../revlet/infrastructure/cloudflare-cron/mail-storage-guide.md). Reconcile recovered folder counts, originals and attachment bytes. Record recovery time and the age of the newest recovered message. Never use a live mailbox as the restore target.
6. Verify provider checkout amounts for Standard and Pro in all three regions. Enterprise must remain contact-only. No new payment products or Enterprise limits were inferred.
