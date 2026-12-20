<div align="center">

<p>
  <strong>RevletMail</strong> (<code>mail.revlet.me</code>) — Ad-Free Custom-Domain Business Webmail by <strong>Revlet Platform</strong>
</p>

<p>
  <a href="https://mail.revlet.me/login"><strong>Webmail Sign In</strong></a> &middot;
  <a href="https://revlet.me/mail/"><strong>Product Overview</strong></a> &middot;
  <a href="https://revlet.me/docs/domain-setup/"><strong>Domain setup guide</strong></a> &middot;
  <a href="https://app.revlet.me/signup"><strong>Create Free Mailbox</strong></a> &middot;
  <a href="https://revlet.me/contact/"><strong>Help &amp; Support</strong></a>
</p>

</div>

---

## Fast, Secure Custom-Domain Webmail Powered by JMAP, Stalwart & Amazon SES

**RevletMail** (**Revlet Mail**, [`https://mail.revlet.me/login`](https://mail.revlet.me/login)) is the dedicated, multi-tenant **Enterprise Webmail & Communications Client** for **Revlet Platform** ([`https://revlet.me/`](https://revlet.me/)) and **Revlet Admin Center** ([`https://app.revlet.me/`](https://app.revlet.me/login)). Built on **RFC 8620 / RFC 8621 JMAP**, **Stalwart Mail Server**, and **Amazon SES v2**, RevletMail gives organizations a fast, ad-free, keyboard-first webmail experience—free to start at **$0/mo** for up to **1,000 mailboxes**, **25 aliases per user**, and **unlimited incoming mail**—with native **Delegated Shared Mailboxes**, **Outbound DLP & Mail Flow Governance**, and **2-Step Verification**.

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
| **Retention & Legal Hold Compliance** | Automatic 14-day deletion of Spam & Trash messages (with R2 blob reclamation) plus optional 21-day `EPHEMERAL_21D` purge, preserving Legal Hold custodians | Control plane daily cron (`/api/cron/ephemeral-purge` & `/api/mail/v1/purge-expired`) checking `mailLegalHolds` |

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

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | Next.js 15 (App Router, React 19, Turbopack) |
| **Language** | TypeScript 5 (strict mode) |
| **Styling** | Tailwind CSS 3.4 (HSL design tokens, dark-mode ready) |
| **UI Components** | shadcn/ui + Radix UI primitives + Lucide icons |
| **State Management** | React Context + Server-Sent Events (SSE) |
| **Forms & Validation** | Zod + React Hook Form |
| **Mail Protocol** | RFC 8620/8621 JMAP (Stalwart) + Amazon SES v2 |
| **Auth** | HMAC-SHA256 HttpOnly cookies + TOTP / WebAuthn / Email OTP |
| **Real-time** | Server-Sent Events (`/api/mail/events`) |
| **Testing** | Vitest + React Testing Library + Playwright (E2E) |
| **Lint/Format** | ESLint (Airbnb + TypeScript) + Prettier |
| **CI/CD** | GitHub Actions + AWS Amplify |

---

## Architecture Overview

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                           REVLETMAIL ARCHITECTURE                            │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌──────────────┐     ┌─────────────────┐     ┌──────────────────────────┐  │
│  │   Browser    │◄───►│  Next.js 15     │◄───►│  Revlet Control Plane    │  │
│  │  (React 19)  │     │  (App Router)   │     │  (app.revlet.me)         │  │
│  └──────┬───────┘     └────────┬────────┘     └───────────┬──────────────┘  │
│         │                      │                          │                  │
│         │              ┌───────▼───────┐                   │                  │
│         │              │  RevletMail   │                   │                  │
│         │              │  (Webmail)    │                   │                  │
│         │              └───────┬───────┘                   │                  │
│         │                     │                             │                  │
│         │         ┌───────────▼───────────┐                │                  │
│         │         │   JMAP over HTTPS     │                │                  │
│         │         │   (Stalwart)          │                │                  │
│         │         └───────────┬───────────┘                │                  │
│         │                     │                             │                  │
│         │         ┌───────────▼───────────┐                │                  │
│         └────────►│   Amazon SES v2       │                │                  │
│                   │   (Outbound Relay)    │                │                  │
│                   └───────────────────────┘                │                  │
│                                                            │                  │
└────────────────────────────────────────────────────────────┘
```

---

## Getting Started (Self-Hosting & Local Development)

### Prerequisites
* **Node.js** `24.x` (see `package.json`)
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
Review [`.env.example`](.env.example) and populate `.env.local` with your credentials for `STALWART_BASE_URL`, `STALWART_ADMIN_USER`, `STALWART_ADMIN_TOKEN`, `REVLET_CONTROL_PLANE_URL`, `REVLET_MAIL_INTERNAL_SECRET`, `TOKEN_ENCRYPTION_SECRET`, `CRON_SECRET`, `RSPAMD_HOOK_SECRET`, Upstash Redis, and Cloudflare Turnstile. Ensure `REVLET_MAIL_INTERNAL_SECRET` and `TOKEN_ENCRYPTION_SECRET` match your `app.revlet.me` configuration. **Never commit `.env.local` or any private keys.**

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

## Environment Variables

| Variable | Description | Required |
| :--- | :--- | :--- |
| `STALWART_BASE_URL` | Stalwart JMAP/SMTP server base URL | ✅ |
| `STALWART_ADMIN_USER` | Stalwart admin username | ✅ |
| `STALWART_ADMIN_TOKEN` | Stalwart admin API token | ✅ |
| `REVLET_CONTROL_PLANE_URL` | Revlet Control Plane base URL (`https://app.revlet.me`) | ✅ |
| `REVLET_MAIL_INTERNAL_SECRET` | Shared internal secret with Revlet Control Plane | ✅ |
| `TOKEN_ENCRYPTION_SECRET` | AES-256-GCM key for session & step-up cookies | ✅ |
| `CRON_SECRET` | Bearer secret for scheduled cron endpoints | ✅ |
| `RSPAMD_HOOK_SECRET` | Shared secret for Rspamd webhook forwarding | ✅ |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST URL for distributed rate limiting & security state | Recommended |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST token | Recommended |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key for login bot protection | Recommended |
| `TURNSTILE_SECRET` | Cloudflare Turnstile server verification secret | Recommended |
| `WEBAUTHN_RP_ID` | WebAuthn Relying Party ID (e.g. `mail.revlet.me`) | Optional |
| `STALWART_TRUST_AUTH_RESULTS` | Set `true` after configuring ingress to strip forged `Authentication-Results` headers | Optional |
| `STALWART_AUTH_RESULTS_ID` | Trusted Stalwart `authserv-id` (e.g. `mx.revlet.me`) for SPF/DKIM/DMARC display | Optional |
| `NEXT_PUBLIC_APP_URL` | Public webmail URL (e.g., `https://mail.revlet.me`) | ✅ |

---

## Official Documents & Configuration

| Resource | Purpose | Location |
| :--- | :--- | :--- |
| **Environment Template** | Required environment variables for local and production deployments | [.env.example](.env.example) |
| **Amplify Build Spec** | AWS Amplify Hosting build & `.env.production` allowlist | [amplify.yml](amplify.yml) |
| **Next.js Security Config** | CSP headers, HSTS, source-map & console stripping | [next.config.ts](next.config.ts) |
| **Gitleaks Config** | Secret scanning allowlist for build/vendor paths | [.gitleaks.toml](.gitleaks.toml) |
| **License** | Apache License, Version 2.0 legal text | [LICENSE](LICENSE) |

---

## Development Workflow

### Available Scripts
```bash
npm run dev              # Start dev server with Turbopack (port 9003)
npm run build            # Production build
npm run start            # Start production server (port 9003)
npm run typecheck        # TypeScript strict type checking
npm run lint             # ESLint (Next.js) checks
```

### Code Quality Standards
- **TypeScript**: Strict mode enabled (`npm run typecheck`)
- **ESLint**: Next.js + React hooks rules (`npm run lint`)
- **Security**: No hardcoded fallback secrets, no `productionBrowserSourceMaps`, strict CSP, and sanitized user-facing error toasts

---

## Deployment

### AWS Amplify (Recommended)
1. Connect the repository to AWS Amplify Hosting (configured via [amplify.yml](amplify.yml), Node `24.x`).
2. Set all required environment variables in the Amplify Console (`REVLET_*`, `STALWART_*`, `TOKEN_ENCRYPTION_SECRET`, `UPSTASH_*`, `TURNSTILE_*`, `CRON_SECRET`, `RSPAMD_HOOK_SECRET`, `NEXT_PUBLIC_*`).
3. Push to `main` to trigger a production build and deployment.

### Manual Server
```bash
npm ci
npm run build
npm run start
# Run behind a TLS reverse proxy (nginx/Caddy/CloudFront)
```

---

## API Endpoints

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/api/auth/login` | POST | Mailbox sign-in with Turnstile, Upstash rate limiting, & MFA evaluation |
| `/api/auth/logout` | POST | Session revocation & HttpOnly cookie clearing |
| `/api/auth/me` | GET | Active mailbox session & live directory metadata |
| `/api/auth/mfa` | GET/POST/DELETE | TOTP, WebAuthn Passkeys, recovery email, & backup codes |
| `/api/auth/password` | POST | Mailbox password change with MFA step-up & session rotation |
| `/api/auth/app-passwords` | GET/POST/DELETE | Device app-password management for IMAP/POP3/SMTP |
| `/api/mail/emails` | GET/PATCH/POST | JMAP email query, folder/star/read mutations, & outbound submission |
| `/api/mcp` | POST | Streamable HTTP for scoped mail tools, resources and prompts. The default Draft-Only policy blocks sending and mailbox changes. |
| `/api/mail/events` | GET | SSE stream for real-time mailbox updates |
| `/api/mail/scheduled` | GET/POST/PATCH/DELETE | Scheduled Send queue management |
| `/api/mail/settings` | GET/PUT | User preferences, signatures, templates (snippets), & Sieve rules |
| `/api/mail/raw` | GET | Download raw RFC 5322 `.eml` message |
| `/api/mail/attachments` | GET/POST | Upload & download message attachments |
| `/api/cron/dispatch-scheduled` | GET/POST | Minute-level cron target for Scheduled Send & due Snoozes |
| `/api/cron/ephemeral-purge` | GET/POST | Retention cron proxy to Control Plane |
| `/api/mail/v1/rspamd-webhook` | POST | Rspamd quarantine/reject webhook proxy to Control Plane |

---

## Project Structure

```
revletmail/
├── .github/workflows/       # Security analysis & CI workflows
├── public/                  # Static icons, PWA manifest, service worker, brand mark
├── src/
│   ├── app/                 # Next.js App Router pages & API routes
│   │   ├── api/             # Auth, JMAP mail, cron, & webhook routes
│   │   ├── mail/            # Webmail workspace pages
│   │   └── login/           # Authentication pages
│   ├── components/
│   │   ├── ui/              # shadcn/ui + custom primitives
│   │   ├── webmail/         # Webmail UI, compose, settings, rules, & readers
│   │   ├── layout/          # Auth frame & shells
│   │   └── security/        # Runtime script guard & security components
│   ├── context/             # React Context providers (`revlet-mail-context.tsx`)
│   ├── hooks/               # Custom React hooks
│   ├── lib/                 # JMAP client, session crypto, cache DB, parsers, sanitizers
│   └── middleware.ts        # Auth, CSRF origin check, & security middleware
├── .env.example             # Environment template
├── .gitleaks.toml           # Secret scan config
├── amplify.yml              # AWS Amplify build spec
├── next.config.ts           # Next.js & CSP security config
├── tailwind.config.ts       # Tailwind + design tokens
├── tsconfig.json            # TypeScript strict config
└── package.json
```

---

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feat/your-feature`
3. Make changes with tests
4. Run `npm run typecheck && npm run lint`. With `tsx` installed, run `node --import tsx --test tests/*.test.ts tests/*.test.mjs`.
5. Submit a pull request describing the change and your test results.

---

## Official Ecosystem & Channels

* **RevletMail (`Revlet Mail`):** [`https://mail.revlet.me/login`](https://mail.revlet.me/login) · [Product Overview](https://revlet.me/mail/) · [Domain setup guide](https://revlet.me/docs/domain-setup/)
* **Revlet Platform:** [`https://revlet.me/`](https://revlet.me/) ([Domain setup](https://revlet.me/docs/domain-setup/) · [Security Whitepaper](https://revlet.me/security-whitepaper/) · [About](https://revlet.me/company/))
* **Revlet Console:** [`https://app.revlet.me/login`](https://app.revlet.me/login) · [`https://app.revlet.me/signup`](https://app.revlet.me/signup)
* **Repositories:** [`codexshivam/revletmail`](https://github.com/codexshivam/revletmail) · [`codexshivam/revlet`](https://github.com/codexshivam/revlet) · [`codexshivam/revlet-website`](https://github.com/codexshivam/revlet-website)
* **Social & Contact:** [`hello@revlet.me`](mailto:hello@revlet.me) · [X (`@revletme`)](https://x.com/revletme) · [Instagram (`@revlet.me`)](https://www.instagram.com/revlet.me) · [LinkedIn](https://www.linkedin.com/company/revlet) · [Facebook](https://www.facebook.com/revletplatform)

---

## License, Trademarks & Legal Notice

RevletMail (Revlet Mail) is open-source software licensed under the **Apache License, Version 2.0**. See the [LICENSE](LICENSE) file for the complete legal text.

### Trademarks & Brand Assets
The **Revlet**, **Revlet Platform**, and **RevletMail** (`Revlet Mail`) names, logos, domains (`revlet.me`, `app.revlet.me`, `mail.revlet.me`), and associated brand assets are trademarks of Revlet Platform. The Apache-2.0 license grants rights to the source code only and does not grant permission to use Revlet trademarks or branding in a manner that suggests endorsement or official affiliation without prior written consent.

### Third-Party Services & Trademarks
References to third-party platforms and technologies (such as Amazon SES, Cloudflare, Firebase, Next.js, and Stalwart Mail) are for compatibility and descriptive purposes only. All third-party trademarks remain the property of their respective owners, and use of those services is governed by their own terms and privacy policies.

### No Warranty & Limitation of Liability
As set forth in Sections 7 and 8 of the [Apache License, Version 2.0](LICENSE), this software is provided on an **"AS IS"** basis without warranties or conditions of any kind, either express or implied, and neither the copyright holders nor contributors shall be liable for any damages arising from its use, to the fullest extent permitted by applicable law.
## Email Log Search

Admin Center owns delivery search at `/services/email/logs`. Deploy its ingestion and Firestore configuration before this client. The outbound submission helper tags web, mobile, direct MCP and scheduled submissions and sends only To and Cc as visible addresses alongside the protected envelope. Preserve the submission ID on retries. See the Admin Center runbook `docs/email-log-search.md`.
