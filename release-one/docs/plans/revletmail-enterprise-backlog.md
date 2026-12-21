# RevletMail enterprise backlog

[Read the implementation plan](revletmail-enterprise-plan.md) for release order, design decisions and pilot criteria.

This checklist maps **134 features to 43 work packages**. Each feature from the priority tables appears once. The additional packages cover prerequisites and cross-cutting workflows such as employee offboarding. Check a feature only after its acceptance test passes. An empty box can mean that existing code still needs verification.

P0 through P3 retain the proposal’s priorities. Package numbers group related work. Follow the dependencies to schedule it. Start lower-priority items separately when grouping them with essential work would delay a pilot. Owners indicate the skill set each package needs.

| Phase | Work packages | Features |
| --- | ---: | ---: |
| 0 · Establish the baseline | 5 | 20 |
| 1 · Investigate delivery and audit activity | 6 | 7 |
| 2 · Protect messages and review quarantine | 8 | 40 |
| 3 · Manage employees and restore mail | 5 | 15 |
| 4 · Unify mail policy | 3 | 6 |
| 5 · Migrate customers and route mail | 6 | 26 |
| 6 · Approve sensitive mail and govern retention | 2 | 3 |
| 7 · Integrate identity and reporting | 4 | 10 |
| 8 · Preserve and discover evidence | 3 | 5 |
| 9 · Optional personalization | 1 | 2 |

## 0 · Establish the baseline

### 00 · Map the mail paths

**Platform** · Ready to start

**Acceptance test**

Trace a synthetic message through each supported channel. Record the component that authenticates, checks policy, signs, sends, reports and stores it. Mark unobserved stages unknown.

### 01 · Separate administrative permissions

**Admin** · Depends on 00

- [ ] P0 · Role-based administrator permissions

**Acceptance test**

A help desk user can investigate a permitted delivery without viewing content, exporting audit records or releasing mail. Tests deny cross-organization reads, including by ID and cursor.

### 02 · Check authentication and recovery

**Identity** · Depends on 00

- [ ] P0 · Mandatory two-factor authentication
- [ ] P1 · Passkeys
- [ ] P0 · Employee account suspension
- [ ] P0 · Force password reset
- [ ] P0 · Sign out from all devices
- [ ] P0 · Active session management
- [ ] P0 · Login activity history
- [ ] P0 · Suspicious login alerts
- [ ] P0 · Account recovery controls

**Acceptance test**

Test enrollment, recovery, forced resets, session inventory and revocation with active clients. Record an alert and audit event for a simulated risky sign-in. Verify that the last administrator can recover access.

### 03 · Verify mail service readiness

**Platform** · Depends on 00

- [ ] P0 · Secure transport (TLS)
- [ ] P0 · SPF validation
- [ ] P0 · DKIM signing and validation
- [ ] P0 · DMARC validation and enforcement
- [ ] P0 · IMAP access
- [ ] P0 · SMTP submission
- [ ] P2 · POP3 access
- [ ] P1 · Application-specific passwords

**Acceptance test**

Capture test evidence for inbound authentication, outbound signatures, transport and credential revocation. Test protocol switches for existing and new accounts. Record every unsupported combination.

### 04 · Protect recoverability early

**Operations** · Depends on 00

- [ ] P0 · Automated encrypted backups
- [ ] P0 · Tested disaster recovery

**Acceptance test**

Restore an encrypted backup into an isolated environment, measure loss and elapsed time, reconcile messages and attachments, and record gaps. Block broad rollout until the drill passes.

## 1 · Investigate delivery and audit activity

### 10 · Capture submission events

**Mail** · Depends on 00, 01

**Acceptance test**

Correlate web, mobile API, scheduled, permitted MCP and SMTP submissions. A rejection before quota reservation is visible. Duplicate callbacks leave quota and event counts unchanged.

### 11 · Track each recipient

**Platform** · Depends on 10

**Acceptance test**

Replay separate remote acceptance, delay, bounce, complaint and rejection events in varying order. Each recipient has the right timeline and unresolved events remain visible to operations.

### 12 · Build the email logs page

**Admin** · Depends on 11

- [ ] P0 · Email Log Search

**Acceptance test**

Find a test invoice by address, time, ID or status. Show who accepted it and when. Unauthorized searches fail. Diagnostics contain no subject, body, raw headers, attachment names or hidden recipients.

### 13 · Cover inbound and internal mail

**Platform** · Depends on 10, 03

**Acceptance test**

Demonstrate an inbound rejection, a local mailbox write, an internal message and a routing failure. A scanner pass alone never counts as delivery. Unattributed connections stay out of tenant views.

### 14 · Extend administrator audit history

**Admin** · Depends on 01

**Acceptance test**

Filter on actor, action, target, result and time. Search access, policy changes, releases and exports produce redacted audit events. Verify pagination, authorized export and expiry.

### 15 · Add domain health monitoring

**Admin** · Depends on 00

- [ ] P0 · Custom domain verification
- [ ] P0 · Automatic MX record verification
- [ ] P0 · SPF configuration assistant
- [ ] P0 · DKIM key generation
- [ ] P0 · DMARC configuration assistant
- [ ] P0 · DNS health dashboard

**Acceptance test**

Simulate changed records, timeouts and recovery. Show last successful verification, current evidence and corrective instructions. Do not change customer DNS.

## 2 · Protect messages and review quarantine

### 20 · Confirm scanning before delivery

**Platform** · Depends on 03, 13

- [ ] P0 · Spam filtering
- [ ] P0 · Malware scanning
- [ ] P0 · Pre-delivery message scanning
- [ ] P0 · Scan malicious attachments
- [ ] P0 · Block dangerous executable files
- [ ] P0 · Detect attachments containing scripts
- [ ] P0 · Detect misleading file extensions

**Acceptance test**

An isolated clean fixture passes, a harmless scanner test fixture is contained, and scanner failure follows the documented retry or hold policy. Record verdicts for inbound and outbound routes.

### 21 · Control trusted and blocked sources

**Mail** · Depends on 20

- [ ] P0 · Manage address lists
- [ ] P0 · Blocked senders
- [ ] P0 · Blocked domains
- [ ] P0 · Approved sender lists
- [ ] P1 · IP allowlist
- [ ] P1 · Inbound gateway identification

**Acceptance test**

Prove precedence with conflicting entries. A trusted sender cannot skip malware checks. Gateway identity derives from configured infrastructure. Test expiry and removal.

### 22 · Detect impersonation

**Mail** · Depends on 20

- [ ] P0 · Own-domain spoofing protection
- [ ] P0 · Employee name impersonation protection
- [ ] P1 · Similar domain detection
- [ ] P1 · CEO and executive impersonation protection
- [ ] P0 · Group address spoofing protection
- [ ] P0 · Unauthenticated email warnings

**Acceptance test**

Test own-domain, employee, group, executive and lookalike cases against legitimate forwarded messages. Show why each warning fired and measure false positives before blocking.

### 23 · Warn users and accept reports

**Clients** · Depends on 20

- [ ] P0 · Report spam
- [ ] P0 · Report phishing
- [ ] P0 · Malicious URL detection
- [ ] P0 · External image protection
- [ ] P0 · Warn before opening suspicious links
- [ ] P0 · External recipient warnings

**Acceptance test**

Test web and mobile reports, external-recipient warnings, blocked image loads and suspicious link prompts. Reports have a review destination, permission checks and feedback status.

### 24 · Protect outbound reputation

**Mail** · Depends on 10, 11

- [ ] P0 · Outbound spam protection
- [ ] P0 · Suspicious sending detection
- [ ] P0 · Account sending limits

**Acceptance test**

Simulate bursts, bounces and complaints. Test account throttling, organization pause, alerts and authorized recovery. Keep monthly sends separate from rolling 24-hour recipient counts.

### 25 · Preserve quarantined messages

**Platform** · Depends on 01, 20

- [ ] P0 · Attachment compliance
- [ ] P0 · Administrator quarantine

**Acceptance test**

Store an encrypted original and envelope before acknowledging a hold. Re-scan on approved release, preserve attachments and recipient privacy, and reconcile ambiguous delivery without sending twice. Older incomplete items stay blocked.

### 26 · Manage quarantine reviews

**Admin** · Depends on 25

- [ ] P1 · Quarantine summary emails
- [ ] P1 · Detect encrypted archives from unknown senders
- [ ] P1 · Detect unusual attachment types

**Acceptance test**

Test scoped review, sender requests, rejection, expiry, configurable digests and audit history. Encrypted or uninspectable archives are labeled explicitly. A digest cannot directly authorize release.

### 27 · Evaluate advanced inspection

**Platform** · Depends on 20, 23

- [ ] P2 · Attachment sandboxing
- [ ] P1 · Identify shortened URLs
- [ ] P1 · Scan linked images
- [ ] P1 · Click-time URL protection
- [ ] P2 · IMAP link protection
- [ ] P2 · Image proxy exceptions
- [ ] P1 · ARC support for forwarded email

**Acceptance test**

Pilot each option separately with privacy, latency and client compatibility tests. Document what IMAP clients can actually enforce. Do not mark unknown verdicts clean.

## 3 · Manage employees and restore mail

### 30 · Unify directory and shared access

**Admin** · Depends on 01, 02

- [ ] P0 · Recipient address mapping
- [ ] P0 · Email aliases
- [ ] P0 · Mailbox delegation
- [ ] P0 · Shared mailboxes
- [ ] P0 · Send as another authorized address
- [ ] P0 · CSV user import

**Acceptance test**

Import a CSV with duplicates and invalid rows. Test aliases, address maps, groups and independent read, send-as and full permissions. Revoked delegates lose access on all paths.

### 31 · Control forwarding

**Mail** · Depends on 30, 13

- [ ] P0 · Automatic external forwarding
- [ ] P0 · Internal forwarding

**Acceptance test**

Inventory existing routes first. Test internal redirects, an approved external exception, default denial for new external rules, loop prevention and revocation at delivery time.

### 32 · Recover and export mail

**Operations** · Depends on 04, 01

- [ ] P0 · Deleted email recovery
- [ ] P0 · Deleted mailbox recovery
- [ ] P0 · Individual email restoration
- [ ] P0 · Full mailbox export

**Acceptance test**

Restore one deleted message and a whole mailbox, verify folders and attachments, then test a full authorized export. Test expiry boundaries and held mail. Record which outcomes require a backup.

### 33 · Build employee offboarding

**Admin** · Depends on 02, 30, 31, 32

**Acceptance test**

Run the nine-step checklist in the roadmap. Interrupt midway, resume once, and verify no old access or duplicate redirects. A hold blocks irreversible deletion.

### 34 · Improve backup options

**Operations** · Depends on 32

- [ ] P1 · Point-in-time mailbox restoration
- [ ] P1 · Scheduled organization exports
- [ ] P1 · Independent immutable backups

**Acceptance test**

Restore a selected point in time, verify a scheduled export and demonstrate recovery independently of the primary account. Test expiry and credential separation.

## 4 · Unify mail policy

### 40 · Version the existing rules

**Mail** · Depends on 10, 14, 21

**Acceptance test**

Import existing DLP and transport settings without changing effective behavior. Resolve organization, department, group and user conflicts deterministically and show the winning rule and version.

### 41 · Preview and publish changes

**Admin** · Depends on 40

**Acceptance test**

Simulate a message without sending, storing its content, reserving quota or notifying anyone. Compare proposed and current decisions, publish with step-up verification, then roll back and confirm audit history.

### 42 · Enforce the same decision across channels

**Mail** · Depends on 41, 25

- [ ] P1 · Custom routing rules
- [ ] P1 · Mandatory outbound footer
- [ ] P1 · Restrict delivery
- [ ] P1 · Content compliance
- [ ] P1 · Objectionable content
- [ ] P1 · Data loss prevention (DLP)

**Acceptance test**

Run identical fixtures through applicable mail paths. Test department restrictions, footer changes, content matches, treatment of signed mail, approval and unavailable policy service. Sign only after permitted modifications.

## 5 · Migrate customers and route mail

### 50 · Finish migration workflows

**Migration** · Depends on 15, 30

- [ ] P1 · Google Workspace migration
- [ ] P1 · Microsoft 365 migration
- [ ] P1 · Zoho Mail migration
- [ ] P0 · Generic IMAP migration
- [ ] P1 · Bulk mailbox migration
- [ ] P1 · Migration progress and retry dashboard

**Acceptance test**

Rehearse discovery, mapping, pilot, interruption, retry, delta sync, cutover and credential removal. Reconcile counts and duplicates for each supported source. Validate Zoho through IMAP before advertising it.

### 51 · Model multiple verified domains

**Admin** · Depends on 15, 30, 40

- [ ] P1 · Catch-all address
- [ ] P1 · Multiple domains
- [ ] P1 · Domain aliases

**Acceptance test**

Resolve tenant and internal recipients using verified bindings across domains. Test alias collisions, catch-all precedence, ownership loss, quota sharing and domain removal.

### 52 · Configure hosts and secure routes

**Platform** · Depends on 03, 42, 51

- [ ] P1 · Outbound gateway
- [ ] P1 · Inbound gateway
- [ ] P1 · Manage mail hosts
- [ ] P2 · Alternate secure route
- [ ] P1 · Mandatory TLS for specified domains
- [ ] P1 · MTA-STS
- [ ] P1 · DMARC reporting dashboard
- [ ] P1 · MTA-STS validation
- [ ] P1 · SMTP TLS reporting

**Acceptance test**

Verify destination ownership and certificate checks. Simulate a TLS failure, retry or use an equally secure route, and review transport and authentication reports. Test MTA-STS validation and hosting responsibility.

### 53 · Pilot split delivery

**Platform** · Depends on 50, 52

- [ ] P1 · Split delivery
- [ ] P2 · Non-Revlet mailbox routing

**Acceptance test**

Use one test domain, explicit local and external recipient lists, and an unknown address. Verify both directions, reply paths, retry, loop limits, bounce handling, route trace and rollback.

### 54 · Add dual delivery and relay

**Platform** · Depends on 52, 53

- [ ] P1 · SMTP relay service
- [ ] P1 · Dual delivery
- [ ] P2 · Per-user outbound gateways

**Acceptance test**

Track two copies independently. A partial retry submits only the failed copy. Test scoped application credentials, rate limits, authorized senders, per-user route permissions, revocation and usage accounting.

### 55 · Extend onboarding

**Clients** · Depends on 50, 51

- [ ] P1 · Custom webmail URL
- [ ] P1 · Automatic SSL certificates
- [ ] P1 · Contacts and calendar import

**Acceptance test**

Validate domain binding and certificate renewal for custom URLs. Test isolated contacts and calendar imports with duplicate handling and a rollback report.

## 6 · Approve sensitive mail and govern retention

### 60 · Inspect content and approve exceptions

**Mail** · Depends on 42, 26

**Acceptance test**

Use synthetic payroll and identity-pattern fixtures. Route only authorized reviews to Finance. Test changed recipients, an unavailable scanner, reviewer timeout, denial, revalidation and safe single release.

### 61 · Define preservation and expiry

**Operations** · Depends on 32, 40

- [ ] P1 · Comprehensive mail storage
- [ ] P1 · Email retention policies
- [ ] P1 · Automatic email deletion

**Acceptance test**

Inventory every mail copy. Test retention in preview, apply holds before expiry, reconcile held items after release and verify deletion on isolated fixtures. Keep destructive automation disabled until preservation checks pass.

## 7 · Integrate identity and reporting

### 70 · Support enterprise sign-in

**Identity** · Depends on 02, 14

- [ ] P1 · OAuth 2.0 access
- [ ] P1 · IP-based access restrictions
- [ ] P1 · Country-based access restrictions
- [ ] P1 · Single sign-on using SAML/OIDC

**Acceptance test**

Test one SAML and one OIDC organization, account linking, emergency access and restricted sign-ins. Verify OAuth client grants separately from MCP authorizations.

### 71 · Provision users and groups

**Identity** · Depends on 70, 33

- [ ] P2 · SCIM user provisioning
- [ ] P2 · Directory integration

**Acceptance test**

Replay create, rename, group change, suspend and deprovision events without duplicates. Conflicting attributes have an explicit owner. Deprovisioning preserves holds.

### 72 · Validate external clients

**Clients** · Depends on 03

- [ ] P1 · Outlook compatibility
- [ ] P1 · Apple Mail compatibility
- [ ] P1 · Thunderbird compatibility
- [ ] P1 · Read receipts

**Acceptance test**

Publish a tested matrix for client versions, protocols, authentication, revocation and optional receipts. Record unsupported features and verify consent.

### 73 · Deliver reports and alerts

**Admin** · Depends on 12, 13, 14, 15, 24

**Acceptance test**

Reconcile delivery, threat, storage and usage aggregates against source fixtures. Show coverage gaps, late events and last refresh. Verify permissions on reports and exports.

## 8 · Preserve and discover evidence

### 80 · Capture an independent archive

**Operations** · Depends on 34, 61

- [ ] P2 · Inbound email journaling
- [ ] P2 · Immutable email archiving
- [ ] P2 · Long-term compliance archives

**Acceptance test**

Prove inbound, outbound, internal and selected routed copies are captured and reconciled. Test capture outage, immutability during the configured window and controlled expiry using isolated data.

### 81 · Enforce scoped holds

**Compliance** · Depends on 80

- [ ] P2 · Legal hold

**Acceptance test**

Test custodians, aliases, overlapping holds, deleted users, mailbox purge, direct client deletion, expired content and plan downgrade. Releasing one case must preserve other active holds.

### 82 · Search and export preserved mail

**Compliance** · Depends on 81

- [ ] P2 · eDiscovery

**Acceptance test**

Search a known case corpus, review permitted results and verify exported originals, attachments, manifest, checksums and audit trail. Identify any gaps before offering this capability.

## 9 · Optional personalization

### 90 · Assess user demand

**Clients** · Depends on 23

- [ ] P3 · Custom themes
- [ ] P3 · Emoji reactions

**Acceptance test**

Test account isolation, accessible contrast, client fallback and interoperability. Schedule only after customer demand is established.
