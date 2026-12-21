# RevletMail enterprise administration plan

[Release 1 implementation and verification status](revletmail-release-1-status.md)

**Recommendation**

Extend the Revlet Admin Center at `app.revlet.me`. Start with **Email logs**. A help desk administrator should be able to find a missing invoice, explain the outcome for each recipient and tell the sender what to do next without opening the message.

Use the [implementation backlog](revletmail-enterprise-backlog.md) to assign work. It maps all 134 prioritized features to 43 packages, including extra work for cross-cutting requirements. The package numbers below match that checklist.

## 1. What we can reuse

This assessment covers local source and tests. Production configuration, scanner coverage, backup history, provider subscriptions and live client behavior remain unverified.

| Area | Evidence in this workspace | Work to schedule |
| --- | --- | --- |
| Submission and delivery | [Webmail submission](../../revletmail/src/lib/mail-submission.ts), [quota reservations](../../revlet/src/app/api/mail/v1/quota/route.ts) and [SES events](../../revlet/src/app/api/mail/v1/sns-bounce/route.ts) already carry IDs and recipient outcomes. | Build a searchable event history. Quota records have a seven-day expiry field and mutable status. Keep the search window independent. |
| Mail protection | [SMTP submission](../../revlet/src/app/api/mail/v1/mta-hook/route.ts), [inbound hook](../../revlet/src/app/api/mail/v1/rspamd-webhook/route.ts) and [external client tests](../../revlet/tests/external-clients.test.ts) distinguish submission from inbound mail. The native inbound hook can accept without a scanner verdict. | Identify the active hook, actual scanner and final delivery evidence in staging. Confirm what happens if scanning stops. |
| Governance | [Governance actions](../../revlet/src/app/actions/email-governance.ts) and the [outbound evaluator](../../revlet/src/lib/mail-dlp-evaluator.ts) cover audit export, DLP, transport rules, quarantine, delegates, holds and MFA settings. | Extend these paths with policy versions, scoped permissions and real delivery evidence. The current discovery bundle covers governance records and quarantine. It excludes live mailbox content and attachments. |
| Quarantine | [Storage](../../revlet/src/lib/mail-quarantine.ts) caps body length. [Release checks](../../revlet/src/app/actions/email-governance.ts) block truncated or attachment-bearing items. | Preserve full originals and envelope metadata before promising intact release. Keep the existing refusal for incomplete items. |
| Identity and mailboxes | [Role presets](../../revlet/src/lib/team-permissions.ts), [mailbox actions](../../revlet/src/lib/email/mailboxes.ts) and [device credentials](../../revlet/src/lib/mail-app-passwords.ts) cover many individual actions, CSV creation and a 14-day deleted-account recovery window. | Verify enforcement across sessions and clients. Add offboarding, individual message restoration, backup drills and exports. |
| Domains and migration | [Domain verification](../../revlet/src/lib/email/domains.ts) checks customer-published records and currently checks for competing MX providers. [Batch actions](../../revlet/src/app/actions/mail-migration.ts) and [worker connectors](../../revlet-migrator/src/connectors) cover Google, Microsoft Graph, IMAP and MBOX/EML. | Add continuous health checks, prove cutover and recovery, then support one authoritative inbound route with explicit recipient selection. Keep PST unsupported. |

**Architecture decision for the pilot**

Keep Next.js, Firebase Auth, Firestore, Stalwart/JMAP, the existing SES integration and the migration worker. Start with indexed, bounded Firestore queries for trace metadata. Benchmark cost and latency using expected volume, recipient counts and retention. Consider a dedicated search store only if those measurements justify it. Keep message originals out of the trace index.

## 2. Build sequence

These are proposed planning ranges for a small team with two application engineers, one mail infrastructure engineer and part-time QA and operations support. Re-estimate after phase 0. Work can overlap. These ranges exclude procurement, external assessments, certification and production change windows.

| Phase | Packages | Indicative effort in elapsed weeks | Demonstration required to advance |
| --- | --- | --- | --- |
| 0 · Establish the baseline | 00–04 | 1–2 for discovery | Produce the mail-path map, permission matrix, scanner evidence and restore-drill results. Assign missing controls before wider rollout. |
| 1 · Investigate delivery | 10–15 | 3–5 | Find a delayed invoice and a missing inbound OTP, distinguish unknown outcomes, audit the investigation and explain DNS drift. |
| 2 · Protect mail | 20–27 | 4–8 for core controls | Contain a test threat, release a safe attachment once, report phishing and stop an abusive sender. Schedule advanced inspection separately. |
| 3 · Manage employees | 30–34 | 3–6 after backup readiness | Offboard an employee, revoke access, preserve business continuity and restore a message and mailbox. |
| 4 · Unify policy | 40–42 | 3–5 | Preview a department rule, compare channels, publish it and revert to the previous version. |
| 5 · Migrate and route | 50–55 | 5–9 for migration, hosts and split delivery | Run one domain across Revlet and a second provider with no unexplained losses or duplicates. Add relay and dual delivery after this pilot. |
| 6 · Approvals and retention | 60–61 | 4–8 | Hold a synthetic payroll attachment for Finance review and demonstrate expiry exclusions under a hold. |
| 7 · Identity and reports | 70–73 | 4–8 | Sign in through a customer identity provider, deprovision a user and reconcile reports against the trace. |
| 8 · Preservation and discovery | 80–82 | 8–16+ | Recover a complete case export from an independent archive after source deletion. Verify every original and attachment. |
| 9 · Personalization | 90 | Demand-led | Validate themes and reactions with actual users and supported clients. |

**Run in parallel from the start.** Assign someone to demonstrate scanning, outbound limits, session revocation and restoration while the first trace is built. Treat any missing essential protection as urgent remediation. Migration reliability can proceed once domain and directory checks pass. Move SSO forward for a committed pilot customer. Advanced sandboxing, branding, calendar sync and client extras can be estimated separately.

## 3. First pilot, broken into pull requests

Use two isolated organizations and synthetic mail. Start read-only. Enable the page for a test organization through a server-side feature flag. Preserve current delivery and quota behavior throughout.

| Sprint | Change | Where | Proof |
| --- | --- | --- | --- |
| Discovery | 1. Record which events exist at each stage, which tenant they belong to and which IDs survive. | Stalwart, SES, Admin Center and webmail | One annotated inbound, internal, SMTP and JMAP trace. Include unknown stages. |
| 1 | 2. Define a trace event, redaction rules, bounded retention and separate search, detail, export and review permissions. | `revlet/src/lib`, authorization tests and Firestore indexes | Deny another tenant, revoked roles and attempts to open message content. |
| 1 | 3. Record submission, policy and quota outcomes. Allocate a correlation ID before policy evaluation. | Webmail submission, SMTP hook, outbound policy and quota | An early block appears without a send charge. A repeated submission keeps one reservation. |
| 1 | 4. Attach SES results to each verified recipient. Preserve raw provider IDs only where needed for reconciliation. | `sns-bounce` and a shared event writer | Replay duplicate, late and mixed outcomes. No duplicate events, additional sends or changed abuse counters. |
| 2 | 5. Add server-side search and timeline queries. | Admin Center actions, permission helpers and indexes | Exact sender, recipient or ID plus bounded dates, status, direction and cursor pagination. Enforce access on every read. |
| 2 | 6. Add `/services/email/logs`, redacted detail and audit links. | [Route mapping](../../revlet/src/lib/org-routes.ts) and email service UI | Investigate a missing invoice from one screen. Include empty, delayed-data, permission-denied and error states. |
| 2 | 7. Add inbound and internal event sources plus health indicators. | Mail infrastructure, webhook adapters and domain checks | Correlate reject, policy hold and confirmed mailbox write. Show unavailable details explicitly. |
| Pilot | 8. Reconcile counts, load test, exercise rollback and document support steps. | Staging and operations | Disable the page and pause new indexing without interrupting mail, changing existing protections or losing queued work. |

**Pilot boundary.** If inbound events need a server change, ship an explicitly labeled outbound-only internal pilot after change 6. Add inbound investigation only after change 7 passes. Do not reconstruct unobserved history from current mailbox contents.

### What a trace should show

| Example time | Recipient | Latest evidence | Suggested support action |
| --- | --- | --- | --- |
| 10:42 | invoices@buyer.test | Remote server accepted, SMTP 250 | Share the message ID and timestamp with the recipient’s administrator. Inbox placement is unknown. |
| 10:43 | finance@buyer.test | Deferred, SMTP 451 | Check retry history and next attempt before resending. |
| 10:44 | accounts@buyer.test | Rejected, SMTP 550 | Review the sanitized reason and confirm the address. |
| 10:45 | payroll@company.test | Held by attachment policy | Refer to an authorized reviewer. The help desk cannot open the attachment. |

- **Event identity.** Keep organization, trace ID, source event ID, attempt, direction, stage, event time, ingestion time and recipient-specific outcome. Correlate trusted submission, JMAP, queue and SES identifiers. A sender-supplied Message-ID can be searched but cannot establish ownership.
- **Evidence.** Show envelope addresses permitted for that role, server, sanitized SMTP result, retry history, SPF, DKIM, DMARC, TLS, spam and malware verdicts, policy version, rule, route and final known state. Keep complaints distinct from delivery. Show missing evidence as unknown.
- **Isolation.** Resolve organization membership server-side. Partition multi-organization inbound events per authorized recipient. Omit Bcc addresses from routine search and detail. Keep unassigned pre-recipient failures in operations telemetry. Audit searches without copying sensitive search text into audit history.
- **Reliability.** Use a durable event queue or transactional outbox and idempotent ingestion. Reconcile delayed and unmatched events. Keep search outages independent of mail flow. A required policy or scanner outage must follow the configured hold or temporary-failure behavior.
- **Pilot tests.** Replay out-of-order notifications, duplicate IDs, partial delivery, expired records, stale permissions and telemetry interruption. Require every synthetic recipient to reconcile, zero cross-tenant results and zero duplicate delivery or quota effects. Record search latency, ingestion lag, missing-event rate and cost per thousand events before setting service targets.

Use the [SES event definitions](https://docs.aws.amazon.com/ses/latest/dg/event-publishing-retrieving-sns-contents.html) for provider outcomes and the [Stalwart hook stages](https://stalw.art/docs/mta/filter/mtahooks/) to identify what can be observed at each step. Confirm both against the installed configuration.

## 4. Workflows to build on the trace

### One policy model

1. Define immutable policy versions with an owner, scope, direction, priority, conditions, actions, exceptions, expiry and reason. Start with the existing outbound evaluator. Use the same decision format for inbound and internal processing.
2. Apply non-overridable platform protections first. Inherit organization defaults and allow explicit department, group and user exceptions where permitted. Specify precedence for conflicting groups, reject ambiguous configurations and show the effective rule before publishing.
3. Evaluate sender, recipient, verified organizational domains, membership, source IP, authentication, spam score, TLS, subject, body and attachment attributes only where available. Define behavior for encrypted or uninspectable parts. A missing input must never silently pass a mandatory check.
4. Choose a per-recipient delivery action such as allow, reject, hold for approval or redirect. Apply allowed secondary actions such as requiring TLS, adding a warning, changing a subject, appending a footer, notifying an administrator or archiving a copy. Protect signed content and perform final outbound signing after permitted modifications.
5. Compare draft decisions with the current version using synthetic messages. Run in observation mode, review mismatches, pilot with one group, then expand. Keep a rollback version. Preserve existing MCP Draft-Only defaults and separate send permissions.

**Finance acceptance scenario.** A Finance employee addresses an XLSX payroll sheet to an external recipient. Show the matching rule in the preview. Hold the original, notify the sender without copying the sheet, and restrict approval to assigned reviewers. Recheck recipients, policy, permissions and scanner status on release. Trace the final decision. A second click cannot resend it. Test a renamed file, an encrypted archive, an internal recipient and a mixed recipient list.

**Size constraint.** The [external client guide](../../revlet/docs/external-mail-clients.md) sets the SMTP submission limit at 524,288 bytes for the entire encoded message. The proposal’s 25 MB attachment example requires a different processing path. Prototype a bounded streaming receiver outside the current Lambda payload path and test each channel before raising any limit.

### Employee offboarding

Prepare a preview of all actions, custodians, destinations and holds. Require a privileged confirmation and store progress so interrupted jobs can resume.

1. Suspend sign-in and new sends. Identify scheduled messages for review.
2. Revoke web, mobile and live protocol sessions.
3. Revoke device passwords, OAuth grants, MCP tokens and other application access.
4. Assign separately approved mailbox access to the successor. Keep send-as independent.
5. Route future messages to a verified destination. Verify loops and expiry.
6. Configure an optional departure reply with a stop date and rate limit.
7. Verify existing preservation requirements and historical access before any cleanup.
8. Remove group, delegate, shared inbox and administrative privileges. Confirm revocation on active clients.
9. Produce an audit receipt. Allow restoration under policy. Handle permanent deletion separately after recovery and hold checks.

### Migration and split delivery

Start with a verified domain, a CSV preview, user creation, one mailbox import, reconciliation, a bulk batch, a final delta sync and MX verification. Preserve resumable checkpoints. Show errors by mailbox and verify removal of migration credentials. Keep the worker focused on imports.

For coexistence, pilot a small domain with two local users, one remote user and one unknown address before trying the proposed 90/10 split. Choose one inbound authority. Route explicit remote recipients to a verified host and local recipients to Stalwart. Reject unknown recipients unless an intentional catch-all applies. Test return traffic, forwarding, aliases, groups, TLS failure, routing loops and rollback to the prior map. Track every copy independently for dual delivery.

Validate domain policy hosting and DNS separately using [MTA-STS](https://datatracker.ietf.org/doc/html/rfc8461) and [SMTP TLS reporting](https://www.rfc-editor.org/rfc/rfc8460.html). Record which controls Revlet can enforce on each route and which belong to a downstream provider.

### Recovery, retention and evidence

| Capability | Test that establishes readiness |
| --- | --- |
| Backup and restore | Restore independently to an isolated destination. Measure the maximum observed data loss and time to recover. Agree on targets before offering an SLA. |
| Retention | Preview which messages and copies expire. Demonstrate exclusions, hold precedence, approved deletion and expiry audit on test data. |
| Legal hold | Preserve scoped originals across every deletion path, overlapping cases, account removal and subscription changes. Hold checks apply from the first release. |
| Archive and discovery | Reconcile captured originals against delivery events. Validate case permissions, attachment completeness, export checksums and custody history after deleting the source fixture. |

## 5. Admin Center navigation

Keep existing routes and links working. Add pages only when the server can enforce the corresponding permissions and actions.

| Area | Destinations |
| --- | --- |
| Overview | Activity, domain health, service status, threats, storage and reports |
| Directory | Users, departments, groups, administrators, suspended users and offboarding |
| Domains and mailboxes | Keep `/services/email/domains` for domain verification. Include aliases, shared inboxes, forwarding, delegation and access settings. |
| Delivery | Email logs, routing, address lists, gateways, split delivery and SMTP relay |
| Security and governance | Authentication, sessions, threat protection, quarantine, audit logs, compliance, DLP, holds and discovery |
| Data management | Existing `/migrations` flows, exports, backup and recovery |
| Organization | Branding, defaults, client and MCP policies, billing, invoices and usage |

## 6. Packaging and rollout decisions

- **Standard.** Keep core protections, MFA, safe sender verification, aliases, shared inboxes, recovery basics and client access. Pilot short-window delivery diagnostics. Preserve current account entitlements.
- **Pro.** Evaluate longer trace history, advanced routing, department policy, automation, approval workflows, bulk migration and SSO. Verify current customer access before gating existing features.
- **Enterprise candidate.** Validate demand and operating costs for SCIM, independent preservation, long-term search, discovery and contractual support. Price storage, scanning, restore work and support before quoting an SLA.
- **Pricing decision.** Enterprise is sales-assisted. Keep Standard and Pro in the [checkout catalog](../../revlet/src/lib/billing-catalog.ts). The [regional website catalog](../../revlet-website/src/lib/regionalPricing.ts) lists all three plans per organization. The monthly and annual rates below supersede the original proposal.

| Region | Standard | Pro | Enterprise |
| --- | --- | --- | --- |
| Global, USD | 4.99 / 49.90 | 44.99 / 449.90 | 149.99 / 1,499.90 |
| India, INR | 400 / 4,000 | 3,500 / 35,000 | 12,500 / 125,000 |
| Nepal, NPR | 400 / 4,000 | 3,500 / 35,000 | 12,500 / 125,000 |

- **History and deletion.** The [current schedule](../data-retention-schedule.md) and [retention defaults](../../revlet/src/lib/compliance.ts) describe 365-day paid audit logs, 90-day quarantine and separate 14-day deleted-mailbox and Spam/Trash windows. Verify actual cleanup jobs. The proposed 7/90/365+ trace, 30/180/365+ audit and 14/30/90 recovery windows need separate decisions. A plan’s visible search window and physical deletion policy are distinct.

**Pilot selection.** Start with a business that frequently investigates delivery, then test offboarding with a consultancy or shared sales desk. Use a school for bulk onboarding and department restrictions, a software or manufacturing team for relay and SSO, and a corporate group for split delivery. Validate preservation and regulatory requirements independently before offering sector-specific guarantees.

**Release checks.** Use isolated fixtures and the workspace checks for each changed product. Test tenant separation, permission revocation, provider outages, replay, expiry, restore and rollback. Compare event counts and support outcomes with the pilot baseline. Expand one organization at a time, with separate switches for indexing, policy enforcement and review actions. Maintain a rollback procedure that keeps existing protections and holds active. Deployment and publishing require explicit approval.
