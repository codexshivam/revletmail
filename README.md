<div align="center">

<img src="public/banner.svg" width="100%" alt="Revlet Mail — Enterprise JMAP Webmail & Communications Workspace" />

</div>

---

## Fast, Secure Custom-Domain Webmail Powered by JMAP, Stalwart & Amazon SES

**Revlet Mail** (`revletmail`) is the dedicated, multi-tenant **Enterprise Webmail & Communications Client** for the **Revlet** (`app.revlet.me`) Cloud IT Control Plane. Built on **RFC 8620 / RFC 8621 JMAP**, **Stalwart Mail Server**, and **Amazon SES v2**, Revlet Mail gives organizations a fast, keyboard-first webmail experience with native support for **1-to-1 Aliases**, **1-to-Many Distribution Groups**, **Delegated Shared Mailboxes**, **Outbound DLP & Mail Flow Governance**, and **2-Step Verification**.

Instead of forcing teams to configure legacy IMAP/SMTP desktop clients or share mailbox passwords for team addresses like `support@yourdomain.com`, Revlet Mail synchronizes directly with the Revlet Control Plane in real time:

1. **Unified Identity & Alias Switching**: Send and reply seamlessly from your primary `@yourdomain.com` address, personal aliases, or delegated Shared Mailboxes with automatic Smart Reply-From matching and per-identity HTML signatures.
2. **Real-Time Shared Mailboxes**: Collaborate on `support@`, `billing@`, or `admissions@` addresses with role-scoped delegation (`FULL_ACCESS`, `SEND_AS`, `READ_ONLY`), live sidebar filtering, and automatic sent-message synchronization across delegates.
3. **Enterprise Governance & Security Built In**: Every outbound message is evaluated against organization DLP rules, attachment policies, and transport rules synced from `app.revlet.me`, while every account is protected by 2-Step Verification (TOTP, Passkeys, Recovery Email, Backup Codes) and sandboxed HTML rendering.

---

## Core Platform Capabilities

| Capability | Designed for Users & Teams | Powered Under the Hood |
| :--- | :--- | :--- |
| **RFC 8620/8621 JMAP Webmail** | Conversation threading, instant search (`from:`, `to:`, `has:attachment`, `in:`), Snooze, Scheduled Send, Read Receipts, and Undo Send | Direct **Stalwart JMAP** (`Email/query`, `Email/get`, `Email/set`, `EmailSubmission/set`) with real-time Server-Sent Events (`/api/mail/events`) |
| **Smart Aliases & Distribution Groups** | Filter inbox by alias or group, view `[to: alias@]` badges, and auto-select the recipient alias when replying | Live directory polling (`/api/auth/me` → `/api/mail/v1/directory`) with deterministic JMAP `Identity/get` sorting |
| **Delegated Shared Mailboxes** | Dedicated sidebar views for shared mailboxes (`FULL_ACCESS`, `SEND_AS`, `READ_ONLY`) with team-wide sent & received visibility | **Stalwart** `x:MailingList` inbound fan-out + **Amazon SES v2** DKIM-aligned submission and delegate Sent-folder replication |
| **Outbound DLP & Transport Enforcement** | Automatic inspection for SSNs, credit cards, API keys, blocked extensions, external moderation, legal disclaimers, and URL sandboxing | Live policy engine (`governance-engine.ts`) synced with `app.revlet.me` Quarantine Console and persistent SIEM Audit Logs |
| **2-Step Verification & Step-Up MFA** | Authenticator App (TOTP), Passkey / Security Key (WebAuthn), Recovery Email OTP, Backup Codes, and Step-Up verification | HMAC-SHA256 session cookies (`session.ts`) + Control Plane MFA proxy (`/api/auth/mfa` → `/api/mail/v1/mfa`) |
| **Vacation Responder & Auto-Reply** | Configurable Out-of-Office responder with date scheduling, internal/domain-only scoping, and loop-safe deduplication | Dual persistence in Control Plane Firestore (`/api/mail/v1/user-settings`) + Stalwart JMAP `VacationResponse/set` |
| **Retention & Legal Hold Compliance** | Nightly 21-day ephemeral cleanup for `EPHEMERAL_21D` tenants while preserving starred threads and Legal Hold custodians | Cron worker (`/api/cron/ephemeral-purge`) cross-checking active holds via `/api/mail/v1/governance?allHolds=1` |

---

## How Revlet Mail Works

Revlet Mail coordinates session authentication, live directory synchronization, governance evaluation, and JMAP message delivery through a zero-trust pipeline:

```text
[ AUTHENTICATED WEBMAIL ACTION ]
       │
       ├──► STAGE 1: SESSION, MFA & LIVE DIRECTORY SYNC (/api/auth/*)
       │      ├── Authenticate mailbox credentials against Revlet Control Plane (/api/mail/v1/auth)
       │      ├── Enforce 2-Step Verification (TOTP, Passkey, Email OTP, Backup Code) when enabled
       │      └── Poll /api/mail/v1/directory to hot-reload aliases, groups, and Shared Mailboxes without relogin
       │
       ├──► STAGE 2: OUTBOUND GOVERNANCE & QUOTA VERIFICATION (governance-engine.ts)
       │      ├── Evaluate outbound subject, body, recipients, and attachments against org DLP & Transport rules
       │      ├── Route policy violations directly to the Control Plane Quarantine Console (/api/mail/v1/governance)
       │      └── Verify sender authorization (primary, alias, or Shared Mailbox) & atomic SES quota (/api/mail/v1/quota)
       │
       ├──► STAGE 3: STALWART JMAP & AMAZON SES v2 DELIVERY (/api/mail/emails)
       │      ├── Create RFC 5322 message in Sent mailbox via Stalwart JMAP (Email/set)
       │      ├── Submit envelope via JMAP EmailSubmission/set through Amazon SES v2 (2048-bit RSA DKIM)
       │      └── Replicate Shared Mailbox outbound replies across FULL_ACCESS & READ_ONLY delegates
       │
       └──► STAGE 4: REAL-TIME PUSH, VACATION AUTO-REPLY & SIEM AUDIT
              ├── Stream mailbox updates via SSE (/api/mail/events) and trigger desktop notifications
              ├── Dispatch loop-safe Vacation Responder replies for incoming messages when active
              └── Emit structured SIEM audit events (JSON, NDJSON, CEF) to the Revlet Control Plane
```

---

## Security & Zero-Trust Architecture

Revlet Mail is engineered with **Defense-in-Depth** across authentication, message rendering, and outbound delivery:

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        REVLET MAIL ZERO-TRUST SECURITY ENVELOPE                        │
├────────────────────────┬─────────────────────────────┬─────────────────────────────────┤
│ LAYER                  │ MECHANISM                   │ PROTECTION                      │
├────────────────────────┼─────────────────────────────┼─────────────────────────────────┤
│ 1. Sandboxed Rendering │ Isolated HTML Sanitizer     │ Strips scripts, event handlers, │
│                        │ (sandboxed-email-body.tsx)  │ & blocks untrusted remote pixels│
├────────────────────────┼─────────────────────────────┼─────────────────────────────────┤
│ 2. Session & MFA       │ HMAC-SHA256 HttpOnly Cookie │ Cryptographic session tokens +  │
│                        │ + Step-Up MFA Verification  │ 10-min Step-Up MFA elevation    │
├────────────────────────┼─────────────────────────────┼─────────────────────────────────┤
│ 3. Outbound DLP Gate   │ evaluateOutboundGovernance  │ Pre-submission inspection for   │
│                        │ (governance-engine.ts)      │ PII, secrets, & blocked files   │
├────────────────────────┼─────────────────────────────┼─────────────────────────────────┤
│ 4. Envelope Integrity  │ Control Plane Quota Proxy   │ Verifies primary, alias, and    │
│                        │ (/api/mail/v1/quota)        │ Shared Mailbox send permissions │
├────────────────────────┼─────────────────────────────┼─────────────────────────────────┤
│ 5. Authentication Spoof│ Live SPF/DKIM/DMARC Parser  │ Inspects Authentication-Results │
│    Detection           │ (email-parsers.ts)          │ headers & flags unverified mail │
└────────────────────────┴─────────────────────────────┴─────────────────────────────────┘
```

---

## Product Modules

### 1. JMAP Webmail Workspace (`/mail`)
* **Conversation & Message Views**: Toggle between grouped conversation threads and individual messages with customizable reading pane layouts (Right Split, Bottom Split, or Full List) and display density.
* **Smart Compose & Identity Switcher**: Compose rich HTML emails with inline attachments, switch `From:` across primary, alias, and Shared Mailbox (`FULL_ACCESS` / `SEND_AS`) identities, and automatically match the recipient alias when replying.
* **Keyboard-First Navigation**: Navigate threads (`j`/`k`), reply (`r`), archive (`e`), star (`s`), search (`/`), or open the Command Palette (`Cmd/Ctrl + K`)—with input-focus guards and a dedicated Keyboard Shortcuts toggle in Settings.

### 2. Shared Mailboxes, Aliases & Groups
* **Shared Mailboxes**: View delegated team mailboxes directly in the sidebar with access badges (`FULL`, `SEND`, `READ`). Full-access and read-only delegates see both inbound messages and team members' outbound replies; full-access and send-as delegates can compose and reply directly from the shared address.
* **Aliases & Distribution Lists**: Filter incoming mail by 1-to-1 alias or 1-to-many department group with one click.

### 3. Settings & Account Security (`mail-settings-modal.tsx`)
* **Sidebar-Navigated Settings**: Configure General preferences (display density, conversation view, undo send window, desktop notifications, keyboard shortcuts), Identities & HTML Signatures, Inbox Rules & Filters, Vacation Responder, Blocked & Trusted Senders, and Account Security.
* **2-Step Verification**: Manage Authenticator App (TOTP), Passkeys / Security Keys, Recovery Email, and Backup Codes directly from Webmail Settings—synchronized with the Revlet Control Plane.

---

## Getting Started (Self-Hosting & Local Development)

### Prerequisites
* **Node.js**: `v20.x` or later (LTS recommended)
* **npm**: `v10.x` or later
* **Revlet Control Plane**: Running instance of `app.revlet.me` (`http://localhost:9002` in local development)
* **Mail Stack**: Stalwart Mail Server endpoint (JMAP + SMTP) and Amazon SES v2 outbound relay

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/codexshivam/revletmail.git
cd revletmail
npm install
```

### 2. Configure Environment Variables
```bash
cp .env.example .env.local
```
Review [`.env.example`](.env.example) and populate `.env.local` with your credentials for `STALWART_BASE_URL`, `STALWART_ADMIN_USER`, `STALWART_ADMIN_TOKEN`, `REVLET_CONTROL_PLANE_URL`, `REVLET_MAIL_INTERNAL_SECRET`, `TOKEN_ENCRYPTION_SECRET`, `CRON_SECRET`, and Amazon SES v2. Ensure `REVLET_MAIL_INTERNAL_SECRET` and `TOKEN_ENCRYPTION_SECRET` match your `app.revlet.me` configuration. Never commit `.env.local` or any private keys.

### 3. Launch Development Server
```bash
npm run dev
```
Open [http://localhost:9003](http://localhost:9003) in your browser.

### 4. Verify & Build for Production
```bash
npm run typecheck
npm run lint
npm run build
```

---

## Official Documents & Configuration

| Resource | Purpose | Location |
| :--- | :--- | :--- |
| **Environment Template** | Required environment variables for local and production deployments | [.env.example](.env.example) |
| **Stalwart Configuration** | Reference Stalwart JMAP/SMTP server configuration template | [infrastructure/stalwart.toml](infrastructure/stalwart.toml) |
| **Cloud-Init Bootstrap** | Ubuntu 24.04 LTS Docker + Stalwart bootstrap script | [infrastructure/stalwart-cloud-init.sh](infrastructure/stalwart-cloud-init.sh) |
| **AWS Provisioning Script** | Lightsail + Static IP + AWS SES v2 identity provisioning script | [infrastructure/aws-provision.sh](infrastructure/aws-provision.sh) |
| **License** | Apache License, Version 2.0 legal text | [LICENSE](LICENSE) |

---

## License, Trademarks & Legal Notice

Revlet Mail is open-source software licensed under the **Apache License, Version 2.0**. See the [LICENSE](LICENSE) file for the complete legal text.

### Trademarks & Brand Assets
The **Revlet** and **Revlet Mail** names, logos, domains (`revlet.me`, `app.revlet.me`), and associated brand assets are trademarks of Revlet. The Apache-2.0 license grants rights to the source code only and does not grant permission to use Revlet trademarks or branding in a manner that suggests endorsement or official affiliation without prior written consent.

### Third-Party Services & Trademarks
References to third-party platforms and technologies (such as Amazon SES, Cloudflare, Firebase, Next.js, and Stalwart Mail) are for compatibility and descriptive purposes only. All third-party trademarks remain the property of their respective owners, and use of those services is governed by their own terms and privacy policies.

### No Warranty & Limitation of Liability
As set forth in Sections 7 and 8 of the [Apache License, Version 2.0](LICENSE), this software is provided on an **"AS IS"** basis without warranties or conditions of any kind, either express or implied, and neither the copyright holders nor contributors shall be liable for any damages arising from its use, to the fullest extent permitted by applicable law.
