# Dot handoff for Release 1

Work in /Users/shivamyadav/Projects/Revlet Platform on the original Mac. Read AGENTS.md, product instructions, docs/plans/revletmail-release-1-status.md, revletmail-enterprise-backlog.md and revletmail-release-1-staging.md in that folder. Finish phases 0–3, packages 00–34. Implement and verify missing controls. Keep a dated evidence table for each acceptance test with commit, result, observed counts and remaining blocker. Do not mark a package complete based solely on unit tests.

## Start here

Run from the workspace root with the existing AWS login. The temporary AWS instance i-0e6286c8292bf777b in ap-south-1 has automatic termination scheduled for 21 December 2026 at 12:56 UTC (18:41 Nepal time). SSH is restricted to the original public IP. The local connection helper checks the instance address and pinned host key. Use the approved USD 25 cumulative staging cap. If expired, treat the host as gone. Never connect to a reused address. The local Firebase exercises remain usable independently.

    bash docs/checks/stage-ssh.sh 'sudo python3 -' < docs/checks/stage-smoke.py
    bash docs/checks/stage-local.sh
    bash docs/checks/stage-ssh.sh 'sudo shutdown --show; sudo docker ps --format "{{.Names}} {{.Status}}"; systemctl is-active stage-scan clamav-daemon'

Both exercises passed on 21 December. The local script starts disposable Firestore and Storage emulators and stops them after the checks. Redis warnings in the local fixture reflect the simulated external services. The workspace scripts are local to this Mac. stage-init.sh and stage-mail.py are setup fragments, not a complete rebuild script. Do not rerun them on the active host.

## Running services

Use the SSH helper with sudo python3 - and supply a script through stdin. Import sys, add /run to sys.path and import call and ip from labtools. Use call('Mailbox/get',{'accountId':'e'},'one@beta.test') for a sample. The helper handles staging credentials on the host. Do not print secrets, inspect credentials, copy production configuration or expose ports. Temporary secrets live in memory-backed /run and disappear on reboot.

- Docker network rehearsal is internal. Stalwart 1.1.1 is lab on SMTP 25 and JMAP 8080. User IDs c, d, e, f correspond to one@alpha.test, two@alpha.test, one@beta.test and two@beta.test. Resolve addresses with ip('lab') etc. The unused bootstrap container mail is stopped.
- Mailpit sink accepts SMTP 1025 and exposes its capture API on 8025. Redis queue answers PING on 6379. Both are private. The capture test was direct. Configure a test-only relay before exercising external routing. Redis requires a compatible test adapter for the application's Upstash REST client.
- ClamAV and stage-scan.service are running. The private HTTP adapter on 172.18.0.1:8892/internal/mail-scan returned a verified clean digest. Use an isolated trusted HTTPS proxy before connecting Admin Center. Never disable TLS validation. The scanner is not yet wired to the staging SMTP path.
- Docker network recovery contains recovered, a separate cold copy of lab. The smoke test compares the message r1@alpha.test in account e on each server. Preserve this baseline. The copy test is separate from encrypted backup recovery. The live mailbox received synthetic SMTP, and a cross-account query returned accountNotFound.
- No public staging sites are configured. Use temporary worktrees without production environment files and loopback-only access. Keep production Redis, real billing, mail recipients, DNS, storage and production secrets out of all drills.

## Work sequence

1. Connect isolated Admin Center and webmail builds to Firebase Auth, Firestore and Storage emulators, lab, the test queue, scanner and capture sink. Bind alpha.test and beta.test to separate organizations. Seed owner, Help Desk and Security Admin roles. Verify the effective endpoints and capture-only routing before sending synthetic fixtures. Use staging-only internal secrets. Keep mobile source tests only and Enterprise contact sales.
2. Verify MFA enrollment, last-admin recovery, forced resets, suspension, active protocol disconnects and scoped access. Confirm a denied role, a revoked role and another tenant cannot search, export or release by ID or cursor.
3. Exercise webmail, mobile API, scheduled mail, SMTP, MCP, internal and inbound delivery. Compare Email Log Search against actual receipts, retries, duplicates, delays, bounces and blind recipients. Verify seven-day expiry, DNS alerts and migration imports. Check provider events with synthetic callbacks and label any unverified real provider behavior.
4. Exercise scanner failure only on staging with automatic restart in a finally block. Verify deferral, harmless detection fixtures, archive handling, impersonation, mixed recipients and reporting. Test moderation with attachments and blind recipients, lost responses and a single quota reservation. Implement outstanding review requests, digests, reconciliation and cleanup respecting legal holds.
5. Test CSV errors, alias and delegation revocation, forwarding exceptions and loops. Interrupt and resume offboarding. Verify successor handover, departure reply, preservation, revoked sessions and scheduled sends. Test encrypted item and full mailbox recovery on disposable targets. Compare folders, MIME and attachment hashes. Record elapsed time and latest recovered timestamp against four-hour recovery and 24-hour loss targets.
6. Fix failures and repeat affected checks. Run each product’s required release checks. Preserve existing regional pricing. Verify checkout in provider test mode only. Push tested changes per workspace instructions. Document production deployment evidence separately. Never publish a mobile binary. List any owner-only work and unresolved risks. Keep the release open until mandatory evidence is present.
7. Save sanitized evidence locally before expiry. Terminate only the temporary instance when finished and confirm its state. Do not touch the production Lightsail server, production worker or recovery keys during drills.
