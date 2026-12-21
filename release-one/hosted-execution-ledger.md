# Hosted Release 1 execution ledger

## 21 December 2026 UTC · hosted operator evidence and H3 candidate

**NO-GO.** The [07:42–07:53 UTC operator receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/38245b3288a8410c349a5d7f2dbec7fd26be666d/r1-admin-login-20261221.md) supersedes older missing-Redis and Admin reachability blockers. H1: **PARTIAL**, staged Admin browser reached MFA status, but a TypeError prevented dashboard acceptance; TOTP enrollment, invalid-code denial, HttpOnly cookie and step-up checks are API evidence using staging emulators only. H2: **PARTIAL**, Admin server-action two-tenant search, role denial, pagination, redaction and audit evidence using hosted emulators; deployed Firestore rules, indexes and TTL still open. Existing Webmail auth, direct SMTP/list, and separate-zone synthetic recovery evidence stays in scope.

H3 remains **BLOCKED** for hosted acceptance. [Webmail candidate 3fa385c](https://github.com/codexshivam/revletmail/commit/3fa385c71774bb30f3e09c93dcba0a87ef988f3d) adds narrowly scoped discovery compatibility and a browser operator runbook. Between 08:47:20 and 08:47:29 UTC, local Node 24 verification passed 12 tests, a focused typecheck, and a separate real Chromium fixture. Test fixture, not Stalwart/Webmail hosted evidence. No new hosted UTCs, deployed commits/configuration revision or trace IDs are available. H4 and H5 remain **BLOCKED** at hosted level; H6 remains **BLOCKED** on a scheduler-bound independently retained DB/blob pair and custody. Billing stays **DEFERRED**. No new complete acceptance PASS; preserve all 82 rows and prior partial evidence. See the [technical Codex handoff](https://github.com/codexshivam/revletmail/blob/a152f5ec7ed01f3098bfd267a98fa1d98b42b21e/release-one/codex-handoff-20261221-h3.md) for exact commands, failures, rollback, stage prerequisites and production readiness.


**Decision: NO-GO.** This ledger is for the existing isolated staging environment only. Read the [hosted runbook](hosted-acceptance-runbook.md) and [matrix](docs/plans/revletmail-release-1-verification-matrix.md). Handoff `cdfc30425d3f3fda508b86e0ac0be25a39088763`; prior verified matrix `2a48cd8bb078fb4cd20c6f1c028187101cc5ecae`. Do not rerun the pinned checks merely to fill out this ledger.

## Evidence carried forward

| Receipt (UTC) | Actual observation | Scope boundary |
| --- | --- | --- |
| [Signed-in API · 21 Dec 02:53:49](https://github.com/codexshivam/revlet-stage-evidence/blob/8920ce8cae3c91d7866ee8762c060c56bbbc6744/signed-in.md) | Admin bearer 200; webmail fixture cookie 200, MFA pending 403, same active cookie after suspension 401. | Firebase emulators and private loopback. Did not issue a browser cookie or complete MFA. |
| [Mail path and list · 21 Dec 02:28:29](https://github.com/codexshivam/revlet-stage-evidence/blob/bd865e8a45477dc635a8417c53edb1053dc0ea3a/mail-path.md) | Clean DATA accepted and found once; flagged rejected; outage deferred; direct provider list revocation delivered only to retained recipient. | Not application submission, same-message queue retry, or offboarding-driven revocation. |
| [Cross-zone integrity · published 21 Dec 02:06:37](https://github.com/codexshivam/revletmail/blob/49a7ff20dc1b48fedba323ca32f80d5be1c4a4b0/release-one/aws-cross-zone.md) | Four accounts, 20 folders, four messages and three attachments matched after separate-host synthetic restore. | Publication time, not drill start. Manual archive and ephemeral key; partial timing through launch, not independent scheduled recovery. |
| [Component heartbeat · 21 Dec 03:14:04](https://github.com/codexshivam/revlet-stage-evidence/blob/96f217e5701de68c246943616328c1a6b384e1f8/latest.md) | PASS for existing private-network, scanner, Redis, Mailpit, JMAP, and cold-copy checks. | Did not send fresh mail or exercise the application stack. Shows execution at the reported time, not current availability or final spend. |

## Open gates and exact acceptance records

The private GitHub publisher offers only smoke, mail-path, recovery and signed-in API operations. The older SSH handoff requires the existing authorized AWS login and original network access; that helper and the needed AWS/SSH configuration were not available in this execution environment. No alternate private browser endpoint or scheduled recovery access was published.

| ID | Expected observations (record separately) | Actual hosted result |
| --- | --- | --- |
| H1 · Browser identity | Actual Admin and webmail login forms issue sessions; MFA enrolls, rejects invalid challenge, accepts valid challenge; reset reaches isolated capture and completes; approved last-admin recovery restores access; second active client cannot use the revoked session. | **Not run.** No authorized in-network browser route and no disposable recovery fixtures through the fixed API publisher. The API receipt and local Chromium result are partial only. |
| H2 · Tenant permissions | Owner, Help Desk and ordinary employee in two tenants match the documented role matrix. Record allowed search, denied out-of-scope access, redacted fields, audit actor/action, and cross-tenant cursor rejection. Capture effective isolated rules, index and TTL if supported by the deployment. | **Not run.** Fixed publisher has a single synthetic org/session path, not a two-tenant role workflow. Local Auth/Firestore checks are partial evidence. |
| H3 · Application delivery | Send only to the capture domains using the app. Correlate one submission ID through policy, per-recipient timeline, applicable quota move, and actual mailbox counts/hashes. Retry the same operation and record exactly one final delivery per intended recipient. | **Not run.** Fixed SMTP runner bypasses signed-in submission and application logs/quota; there is no app retry control through it. |
| H4 · Hosted quarantine | Use an approved synthetic original with attachment and To/Cc/Bcc. Verify role denial and authorized interactive step-up, unchanged hold/no delivery while the scanner is unavailable or sender suspended, clean rescan, exactly one release despite replay, attachment digest match and Bcc metadata redaction. | **Not run.** Fixed branches cannot drive the hosted reviewer or scanner/provider integration for this workflow. Local admin action passed with simulated downstream services. |
| H5 · Hosted interrupted offboarding | Record a checkpoint after one reversible access removal; stop at that step via approved fixture control and resume from a fresh review. Compare provider forwarding/removal, retained recipient receipt, active-client rejection, hold audit and no access revival after reactivation. | **Not run.** Fixed branches do not invoke offboarding; direct mailing-list removal and local interruption/hold checks are not end-to-end evidence. |
| H6 · Independent scheduled recovery | Select a scheduled DB snapshot and its immutable matching blob manifest retained outside primary-account dependencies. Record redacted custody attestation and reference time. Restore to the approved isolated target, verify hashes and healthy synthetic send/receive, and compare observed RPO and RTO to 24h and 4h. | **Not run.** The available restore fixture is manual and cannot read an independently retained scheduled point or attest independent custody. |

## Operator checkpoints and stop conditions

- **H1–H2:** Record two separate active browser contexts. Verify actual product-issued sessions and recovery delivery to the isolated sink; distinguish backup-code acceptance from password reset and last-admin recovery. For each role, record only redacted allow/deny outcomes, field categories and audit actor/action. Never copy tokens or raw mail into the ledger.
- **H3–H4:** Keep the same queue/submission ID on the replay. Record `traceId`, `messageId`, optional provider/SMTP queue ID, event order, quota state and actual JMAP counts. For the hold, capture redacted status, scan verdict and disposition. Confirm zero write/dispatch for pre-queue rejects; no increased count after replay; correct attachment SHA-256 after release; no Bcc disclosure. Unexpected or ambiguous provider disposition remains pending until reconciled; do not resend blindly. Restore any scoped staging scanner change in the same run.
- **H5:** Record the interruption checkpoint after a completed removal, then verify it stayed removed while pending and was not performed again on retry. Record retained and revoked route results within the same bounded delivery window, outstanding sessions/jobs after reactivation, and the legal-hold refusal/audit. Never test irreversible deletion against a real account.
- **H6:** Record protected restore reference, job/manifest versions and digests, independent storage and custody attestation, time of simulated loss, selected point and time of healthy authenticated send/receive. Use UTC for each event; report elapsed times, not only container startup. If the independently retained matching pair is unavailable, stop and record the block.

## Operator handoff

1. Confirm the approved cumulative USD 25 cap has room and the existing isolated host/restore target are still approved and present. No new resources, no public exposure, no production connection and no extension of the scheduled shutdown. If capacity is gone, record the block instead of substituting production.
2. The AWS-authorized owner/operator must run inside the current private environment, or give a staging-scoped private execution route to the existing host. Use staging-only identities in both test tenants, approved synthetic delivery and reset capture, and operator-only controls for the scanner/outage and offboarding checkpoint. Keep auth material, cookies and mailbox contents out of receipts and chat.
3. The independent backup custodian must make an already-retained scheduled synthetic recovery point and its corresponding immutable manifest available to the isolated operator and attest recovery access independent of the primary account. Record a redacted custodian role/reference; do not publish key material.
4. Publish redacted outcomes to the private evidence repo. Every row must include its UTC start and completion, exact Admin/webmail build commits (or explicit N/A), revision/config identifier, expected and actual result, request or drill ID, and immutable evidence path. Note blocked, failed, and skipped separately.
5. Preserve scheduled teardown. The AWS owner confirms actual termination, final spend, and removal of the temporary publisher identity. No payment verification or mobile builds; Enterprise remains Contact sales.

### Copy for each result

```text
Gate / substep:
Result: PASS | FAIL | BLOCKED | SKIPPED
UTC start / completion:
Exact Admin and webmail commits; staging build/config revision:
Synthetic tenant/role aliases; redacted correlation or drill ID:
Expected:
Actual (statuses, receipt counts or digests; no secret material):
Evidence (private repository, immutable commit and path):
Open follow-up / owner:
```

## Operator continuation · 21 December 2026 UTC

**NO-GO.** At approximately 05:52–05:56 UTC the existing staging instance reported running with system and instance status OK. The pinned SSH route timed out on port 22; no SSM managed instance was registered. The disposable login fixture did not execute. No network rules, resources, production systems or mobile builds were changed.

| Gate | Result | Follow-up |
| --- | --- | --- |
| H1 | BLOCKED | Restore an authorized private staging execution route; run actual browser identity and recovery checks. |
| H2 | BLOCKED | Run two-tenant role and deployed rules/index/TTL checks from that route. |
| H3 | BLOCKED | Run authenticated app delivery, correlation, quota and replay checks. |
| H4 | BLOCKED | Run hosted reviewer step-up, rescan and release checks. |
| H5 | BLOCKED | Run application interrupted offboarding, forwarding and hold checks. |
| H6 | BLOCKED | Independent custodian must supply an already retained scheduled snapshot and matching immutable manifest with independent recovery access. |

Cost Explorer returned USD 0 estimated for 21 December at the time of inspection; billing is delayed and this does not establish final spend or remaining cumulative budget. Scheduled shutdown is not proof of termination. Owner must verify termination, final cumulative spend and publisher credential retirement. Billing verification remains deferred; Enterprise remains Contact sales. Prior pinned passes remain valid only within their documented scope.

## Continuation · 2026-12-21 06:12:25 UTC

**NO-GO; H1–H6 BLOCKED, not run.** Local operator preflight ran at 06:11:48 UTC: no AWS CLI or pinned staging helper was available in the attached workspace. No AWS API or network diagnostic was executed. The last actual operator observation remains the prior healthy-instance/port-22 timeout/no-SSM entry. A timeout does not distinguish mismatched approved egress, AWS network routing/filtering, or a host SSH listener issue. No staging configuration, deployed build IDs, cost or resource state were independently read in this continuation.

- **AWS owner/operator before retrying:** In the original AWS-authorized environment, first confirm the existing resource inventory and cumulative estimated spend with billing lag noted. If teardown has not started and spend headroom is known, compare operator egress to the already approved source and check existing security-group ingress, subnet routing/network ACLs and the instance status. If the network path matches, inspect the SSH service through an already authorized private/console route. Do not widen ingress, provision a route, register an agent, expose application ports, or extend the staging window under this handoff. Then execute H1–H5 using isolated identities and the approved controls, returning exact build/config revisions, UTC times and redacted receipts.
- **Backup custodian:** Identify an existing scheduler-issued database version and matching immutable blob manifest, and attest to independent storage/key access. Run H6 on the existing approved target and record RPO and RTO through authenticated send/receive; no manual fixture as a substitute.
- **Teardown:** Owner to reconcile cumulative charges after billing posts and confirm actual resource termination and temporary publisher access retirement. The [06:03:44 UTC component receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/3ff059abd197695290f0675c1ce14815eb99d257/latest.md) is not evidence of current spend, hosted acceptance or termination. No runner was triggered in this continuation.

## Hosted login Redis checkpoint · 2026-12-21 06:44:15 UTC

**NO-GO.** The operator reported successful private SSH via temporary operator-specific ingress (removed after the runs), staging-only Turnstile correction, and HTTP 500 from Admin after webmail reached the control plane. The operator attributed this to missing `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`. This session confirmed the dependency in source, not the deployed error or AWS change independently: the Admin webmail-auth route invokes the Redis REST-backed atomic limiter for a matched mailbox at 8 requests per 900 seconds, keyed by organization and mailbox. The plain Redis 7 TCP port is not a REST endpoint.

**New local verification (2026-12-21T06:43:58.532Z):** [preflight](https://github.com/codexshivam/revletmail/blob/6a57436e8ef2c769d9026ad1374b35f1f41d8d28/release-one/hosted-login-redis-preflight.ts) imported the unmodified Admin limiter from base `63eeba7cf3341e26b4156a191a7acf90280301c7` and ran 17 real EVALs against local Redis 7.2.12 via a [loopback-only test harness](https://github.com/codexshivam/revletmail/blob/a027e99c047f35b300cd3295149fc03bab803c77/release-one/hosted-login-redis-loopback.mjs). Exactly 8 of 12 concurrent attempts passed, 4 were denied with bounded retry timing, unrelated mailbox and tenant counters stayed separate, and a shortened synthetic window expired. Harness HTTP 503 caused nonzero probe exit; missing variables, origin mismatch and non-loopback cleartext were refused. Admin checkout typecheck and probe lint passed (legacy ESLint config warning). No hosted Admin/Webmail build IDs, staging config revision, app session, or hosted H1 acceptance were verified in this continuation.

**Operator next:** With the existing authorized pinned route and spend/window confirmed, inject the URL and write-capable token of an already approved isolated Redis REST endpoint into **staging Admin only**, through its runtime secret source. Do not point REST at `queue:6379`, use production, or use the local harness as a service. Copy the preflight into the exact staged Admin checkout at `docs/checks/hosted-login-redis-preflight.ts`; invoke from the checkout root with that service's secret environment: `node --import tsx docs/checks/hosted-login-redis-preflight.ts --approved-staging-origin <approved-origin>`. The expected origin is an independent nonsecret approval input, not inferred from an unreviewed service URL. After the probe, restart/reload only staging Admin as required and run the operator's `docs/checks/hosted-login-acceptance.ts` plus actual browser checks, with disposable identities and no credential/cookie values in the receipt. If no approved endpoint exists, owner must approve/provide one before proceeding. Remove temporary ingress afterward.

**H1–H5 remain BLOCKED / not accepted.** H1 is blocked at staging Redis REST configuration; H2–H5 hosted scenarios were not run. **H6 remains BLOCKED** on independent scheduled backup custody and matching immutable manifest. Billing stays deferred; Enterprise is Contact sales. Cumulative spend and teardown were not observed. No AWS changes or public pushes were made from this session.

## Hosted browser and candidate checkpoint · 2026-12-21 07:16:37 UTC

**NO-GO.** [Codex's pinned AWS browser receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/e15bd4cf04d375dd434082d534557b1dd9825102/webmail-browser-20261221.md) supersedes the older Redis and browser-entry blocker. Between 06:47 and 07:03:29 UTC, isolated Redis REST/limiter passed, two actual Webmail forms issued sessions (each /me 200), and account suspension returned 401 in both. First cold login 500, request aborts and localhost SSL protocol errors were observed. ClamAV process recovered after restart; enforcement not yet rerun. Receipt has source digests, not deployed Git commit IDs. No credit for full inbox, explicit revocation, Admin sign-in or interactive MFA/recovery.

**Implementation:** [Private Webmail candidate](https://github.com/codexshivam/revletmail/commit/104715a416cedcc173c66405cba4bee561753a88) (base `d8f8d84f977be3ff5ccb70363e44c476c278ca1d`) preserves normal 400/401/403 and throttling with Retry-After. On transport/5xx, unexpected upstream status, or malformed successful response without its MFA/identity contract, Webmail refuses to issue a session and returns retryable no-store 503 with no sensitive upstream error. Credential POST is not replayed automatically or redirected. This handles transient failures safely; it neither fixes nor identifies the actual underlying hosted cold-start/TLS failure. It contains no staging CAPTCHA, CSP, or development-server changes.

**New scope-specific results (local, not hosted):**
- Webmail six focused unit tests and strict helper typecheck passed. Chromium 141 exercised the real login form and Next handlers against a synthetic upstream: 401 → 503 with no cookie → deliberate retry 200 with pending HttpOnly cookie; /me 403; backup 400 → 200 and /me 200; second context replay 400 and /me 403. This is not a full locked Webmail build or hosted evidence.
- [Tunnel protocol probe and exact operator procedure](https://github.com/codexshivam/revletmail/blob/ea9f6ea400a9aa1fddccd503144e8b17da4bf20a/release-one/hosted-login-operator-procedure.md): two local tests separated an HTTP cold 500/recovered 200 from wrong-scheme TLS; refusal when TLS checks are disabled passed. The script performs credential-free GET checks only. Codex must run it through the approved tunnel and use its existing hosted identity fixture plus both actual forms.
- Admin: seven local trace, offboarding, scheduled-send and migration runtime tests passed. MCP bridge: eight local loopback tests and typecheck passed. Migrator: eleven local tests and typecheck passed. These are results from existing local candidate materializations, not newly reconciled deployable branches.
- Website: the saved static export passed regional pricing including Contact sales. Six cases passed in the initial suite, one legal mirror check skipped without the shared workspace and one branding download timed out. The isolated retry of the branding download passed. No website deployment. Mobile: reviewed the private bulk-spam source commit `ad3640ede1354e3043cdd93018191057c057c487`; no new device or binary result.

**Gates:** H1 **PARTIAL**, H2–H5 **BLOCKED** on hosted workflows; H6 **BLOCKED**, independent storage/key custody and a matching immutable scheduled recovery point remain unconfirmed. [H6 discovery, approval and estimate](https://github.com/codexshivam/revletmail/blob/cf5d15d5c101ea69462aa940719b9d1ab7492049/release-one/staging-recovery-discovery.md) separates historical backup evidence from verifiable account independence. No AWS execution, provisioning, deployment, or teardown from this session. Billing verification **DEFERRED**, Enterprise remains Contact sales.

**Denominator:** 24 packages, 82 feature rows, including 62 P0 (phase counts 20/7/40/15, P0 17/7/26/12). The checklist records zero complete feature-level release sign-offs, not zero working features: partial findings are preserved above. A defensible fully implemented numerator is not established because branches and deployed/source scopes are not reconciled across all 82 requirements.
