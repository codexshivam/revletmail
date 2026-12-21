# Restricted AWS mail acceptance runner

The private evidence repository accepts a fixed test request. It does not execute submitted code. It uses the existing disposable AWS instance i-0e6286c8292bf777b, an internal Docker network, four test identities on alpha.test and beta.test, and a temporary list removed after the check. Expiry is scheduled for 21 December 2026 at 12:56 UTC. No Mac connection or AWS credentials are needed to request a run. Use an authenticated clone of codexshivam/revlet-stage-evidence.

    git fetch origin main run-mail-path
    git rev-parse origin/main
    git push origin refs/remotes/origin/main:refs/heads/run-mail-path

Record the printed SHA. Wait up to five minutes, fetch origin main again and run git show origin/main:mail-path.md. Match the request line exactly. If a different check has the shared lock, allow another three-minute interval. Do not force push. Read-only users can review the [verified receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/bd865e8/mail-path.md). Never point these fixtures at real accounts. Avoid simultaneous manual delivery during the bounded interruption. A failed run or stale receipt is inconclusive.

## Observations at 02:28 UTC

Request 057778c6c0eea0654f5247f657a29001b87854ca matched run bf5acada193643799a703d115ee0f998. The hosted filter is ClamAV with a harmless custom signature and a dedicated staging milter on the Stalwart DATA path. The first setup attempt accepted the marker before the configuration reload. The following results are after restarting only the lab instance of Stalwart 1.1.1.

| Test | SMTP | Matching messages by JMAP |
| --- | --- | --- |
| Clean attachment | 250 | One |
| Test signature inside binary attachment | 503 | Zero |
| Dedicated milter stopped | 451 | Zero |
| New message after filter restart | 250 | One |
| Temporary list before revocation | 250 | One each |
| Same list after removing one member | 250 | One retained, zero removed |

The final check waited eight seconds for delivery. It does not exclude later delivery. The post-outage message has a new message ID. The experiment does not establish queue retry idempotence, per-recipient Admin logs, quota accounting, authenticated submission, production scanner coverage or external forwarding. The mailing list was edited directly using Stalwart JMAP. Test interrupted employee offboarding and authorization separately. The staged accounts are mail identities, not browser roles. The separate local Admin suite with the latest private patches passed 90 tests and type checking.

Continue with hosted-acceptance-runbook.md. Keep hosted sign-in, recovery, MFA pending and revoked sessions, hosted quarantine authorization, scheduled recovery, independent long-term custody and teardown open. Provider billing is deferred. The AWS session expired after the preliminary cost check. Verify actual termination, final billing and removal of the evidence-only deploy key after the final rehearsal.
