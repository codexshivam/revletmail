# Release 1 staging and acceptance

The local fixtures run on this workstation without a live mailbox. A full rehearsal also needs a separate mail system. Production account credentials cannot isolate a restore or a scanner outage.

## Local checks

From the revlet repository with installed dependencies, Node 24, JDK 25 and Firebase CLI, run each exercise against a fresh emulator.

    FIREBASE_SERVICE_ACCOUNT_KEY=emulator-only firebase emulators:exec --only firestore,storage --project demo-revlet-release 'node --import tsx tests/delivery-emulator.integration.ts'
    FIREBASE_SERVICE_ACCOUNT_KEY=emulator-only firebase emulators:exec --only firestore,storage --project demo-revlet-release 'node --import tsx ../docs/checks/release-one-quarantine.ts'

Both passed on 20 December 2026. The second exercise simulates the upload, download and scanner. It never submits a real email.

## What to provision for a full rehearsal

1. Create an isolated network with a disposable Stalwart host matching the live version, an independent ClamAV instance, a capture-only SMTP server and a separate restore target. Deny Internet SMTP, production service access and production storage access. Keep the capture service private. Verify the egress policy before adding mail.
2. Set up a separate Firebase project with Auth, Firestore and Storage. Deploy the rules and indexes with an explicit staging project ID. Create two organizations, an owner, a Help Desk user, a Security Admin and two test mailboxes per organization. Use different test domains. Keep staging identities out of production.
3. Use isolated Admin Center and webmail builds. Set their Firebase project and bucket, mail server address and internal API endpoints to staging. Generate independent credentials in a secret manager. Set REVLET_SCAN_ORIGIN to the private HTTPS scanner origin. Match REVLET_SCAN_SECRET with the scanner service credential. Match REVLET_STALWART_EVENTS_SECRET with the staging webhook. Provision separate token encryption and internal mail secrets. Use a staging Redis queue and dedicated migration worker. Leave real payment products and outbound mail providers disconnected.
4. Connect the hooks and scanner to staging only. Give the recovery operator an isolated bucket and a test key. Verify that an intentional delivery ends in the sink and cannot reach another system. Never start a recovered server with production endpoints or restored production network credentials.
5. Record the profile name, non-secret runbook path, test domains, deployment revisions, approved operators and results. Share only the profile name or runbook path. Store every secret outside the runbook.

## Mail paths to verify

| Entry | Identity and policy | Expected evidence | Still unverified |
| --- | --- | --- | --- |
| Webmail and mobile | RevletMail mailbox session, Admin Center policy and quota | JMAP submission, provider outcome and visible recipients | Actual headers, signature, recipient-level events |
| Remote MCP and bridge | OAuth scopes, organization policy and shared submission checks | Disabled and draft-only denial, authorized send trace | Revocation during a live session |
| Scheduled mail | Dispatch identity and current mailbox state | One quota reservation and one submission | Cancellation during suspension |
| SMTP submission | Stalwart authentication and DATA policy | Sender binding, scan, quota and remote receipt | Client retries, signing and denial after device revocation |
| Inbound and internal | Recipient domain, inbound policy, scanner and local ingestion | Final mailbox write or refusal for each recipient | Mixed tenants, aliases, Bcc privacy, spam verdicts |
| Migration | Authorized lease, source identity and JMAP import | Import record without outbound quota | No false inbound delivery or duplicate on retry |

## Acceptance evidence

Capture test IDs, timestamps, counts, expected results and observed outcomes. Exclude credentials and message contents. Verify identity enrollment and recovery with the last administrator protected. Test revoked sessions with connected clients. Compare recipient headers and file checksums after moderation. Disconnect the staging scanner and verify deferral. Repeat release after a simulated lost response. Confirm only one submission. Interrupt employee offboarding and resume it. Check aliases, forwarding, holds, delegate rights, old sessions and scheduled messages.

Restore one item and a complete mailbox on the isolated target. Reconcile database references with the backup objects, folders, attachment hashes and newest message timestamp. Record elapsed time against the four-hour recovery target and lost time against the 24-hour target. Keep the release open for any mismatch or missing evidence.
