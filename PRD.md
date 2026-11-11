# PRODUCT REQUIREMENTS DOCUMENT (PRD)
**Project Name:** Revlet Mail — Multi-Tenant Custom Domain Email Platform, JMAP Webmail & Org Directory Manager  
**Repository:** `https://github.com/codexshivam/revletmail.git`  
**Architecture Pattern:** Stalwart Mail Server (JMAP + RocksDB + Cloudflare R2) + AWS SES v2 Outbound Relay + Centralized Control Plane  
**Target Build:** Production-Ready Monorepo / Unified Next.js Application (Webmail Client + Org Admin Portal + Provisioning & Quota Control Plane)  
**Design System:** Revlet UI Principles (Space Grotesk + Inter typography, institutional slate `#F8FAFC` / `#FFFFFF` surfaces, `#0F172A` high-contrast primary actions, `#2563EB` royal blue & `#059669` emerald semantic accents)

---

## 1. EXECUTIVE SUMMARY & CORE PRODUCT RULES
Build a fast, multi-tenant custom domain email platform featuring a clean, high-density Revlet-styled Webmail UI and an Organization Directory & Alias Management Control Plane. 

### 1.1 Core Platform Policies (Zero-Billing Architecture)
1. **No Billing / Payment Gateways:** The platform operates without payment gateways, wallets, or invoicing tables. Access and limits are governed strictly by **Organization Policy Profiles** (`ephemeral_21d` vs. `permanent` retention, and configurable daily/monthly outbound rate limits).
2. **21-Day Ephemeral Storage Engine (Configurable Per Org):**
   - Organizations set to the `ephemeral_21d` policy have any unstarred email older than 21 days automatically purged from Stalwart and Cloudflare R2 via a nightly JMAP retention worker.
   - Organizations toggled to `permanent` by the platform administrator bypass the 21-day purge.
3. **Outbound Delivery & Rate Limiting:**
   - Outbound emails are relayed through **AWS SES v2**.
   - Every organization has a configurable `monthly_outbound_limit` (default: `1,000` emails/month) and `daily_outbound_limit` (default: `100` emails/day) tracked atomically in Redis to prevent spam and protect AWS SES reputation.
4. **First-Class Email Alias System:**
   - **Individual Aliases (1-to-1):** A single mailbox (`principal@school.edu.np`) can hold multiple alias addresses (`admission@school.edu.np`, `director@school.edu.np`). The user can both **receive** mail sent to any alias AND **send** mail from any alias via a "From:" dropdown in the Webmail Compose modal (powered by JMAP `Identity/get` and `Identity/set`).
   - **Group / Role Distribution Lists (1-to-Many):** Shared addresses (`teachers@school.edu.np`, `support@company.com`) that fan out incoming emails to multiple member mailboxes simultaneously.
   - **Subaddressing (Plus Addressing):** Native support for `username+tag@domain.com` routed automatically to `username@domain.com`.
   - **Domain Catch-All (Optional Toggle):** Ability for an Org Admin to route all unmatched `@domain.com` emails to a designated fallback mailbox.

---

## 2. SYSTEM ARCHITECTURE & TECH STACK

### 2.1 Infrastructure Stack
- **Mail Engine (Inbound MX, JMAP Server, Local Index):** Stalwart Mail Server (v0.16+ / v1.0+, Rust single binary).
  - **Metadata & Full-Text Search Index:** Local NVMe Disk (`RocksDB` or `PostgreSQL`).
  - **Blob Storage (Email Bodies & Attachments):** Cloudflare R2 (S3-compatible API, content-addressable SHA-256 deduplication + LZ4 compression).
- **Outbound SMTP Relay:** AWS Simple Email Service (AWS SES v2) with per-tenant Configuration Sets (`X-SES-CONFIGURATION-SET`) for bounce/complaint webhook protection.
- **Control Plane Backend:** Next.js App Router / Node.js (TypeScript), backed by PostgreSQL / Firestore + Redis (for atomic daily/monthly outbound email quota counters).
- **Frontend Applications:**
  - **Webmail Client (`mail.domain.com` / `/mail`):** Clean, minimalist, keyboard-first Revlet interface communicating with Stalwart via **JMAP** (`/.well-known/jmap` & `/api/jmap`).
  - **Org Admin & Directory Console (`admin.domain.com` / `/admin`):** Domain onboarding, DNS verification, People Directory, Individual Alias Manager, Group Mailing List Manager, and Delivery Health logs.

---

## 3. DATABASE SCHEMA (CONTROL PLANE - POSTGRESQL / FIRESTORE)

The platform implements the following clean schemas (zero billing fields):

### 3.1 `organizations`
| Field | Type | Description |
| :--- | :--- | :--- |
| `id` | `UUID` (PK) | Unique organization identifier |
| `name` | `VARCHAR(255)` | Organization name (e.g., "Apex Institute") |
| `retention_policy` | `ENUM` | `'EPHEMERAL_21D'` \| `'PERMANENT'` |
| `monthly_outbound_limit` | `INTEGER` | Default `1000` emails per rolling 30-day window |
| `daily_outbound_limit` | `INTEGER` | Default `100` emails per 24-hour window |
| `monthly_sent_count` | `INTEGER` | Current month's outbound email counter |
| `storage_quota_bytes` | `BIGINT` | Pooled org storage limit (Default `2147483648` = 2 GB) |
| `ses_bounce_rate` | `FLOAT` | Rolling bounce percentage from AWS SNS webhooks (Auto-pause > 5.0%) |
| `status` | `ENUM` | `'ACTIVE'` \| `'OUTBOUND_PAUSED'` \| `'SUSPENDED'` |
| `created_at` | `TIMESTAMPTZ` | Record creation timestamp |

### 3.2 `domains`
| Field | Type | Description |
| :--- | :--- | :--- |
| `id` | `UUID` (PK) | Unique domain ID |
| `org_id` | `UUID` (FK) | References `organizations.id` |
| `domain_name` | `VARCHAR(255)` | Custom domain (e.g., `school.edu.np`) |
| `catch_all_mailbox_id` | `UUID` (Nullable) | Optional fallback `mailboxes.id` for unmatched `@domain` recipients |
| `mx_verified` | `BOOLEAN` | True when MX points to Stalwart ingress host |
| `ses_dkim_tokens` | `JSONB` | Array of 3 CNAME tokens returned by AWS SES `CreateEmailIdentity` |
| `ses_verified` | `BOOLEAN` | True when AWS SES reports `DKIM_STATUS = SUCCESS` |
| `spf_verified` | `BOOLEAN` | True when TXT record includes platform SPF |
| `status` | `ENUM` | `'PENDING_DNS'` \| `'ACTIVE'` \| `'FAILED'` |

### 3.3 `mailboxes` (Primary Accounts)
| Field | Type | Description |
| :--- | :--- | :--- |
| `id` | `UUID` (PK) | Internal mailbox ID |
| `org_id` | `UUID` (FK) | References `organizations.id` |
| `domain_id` | `UUID` (FK) | References `domains.id` |
| `primary_email` | `VARCHAR(255)` | Primary login & default sender address (`user@domain.com`) |
| `display_name` | `VARCHAR(255)` | Full name shown in Directory and default JMAP Identity |
| `role` | `ENUM` | `'ORG_ADMIN'` \| `'TEACHER'` \| `'STUDENT'` \| `'STAFF'` \| `'MEMBER'` |
| `department_group` | `VARCHAR(100)` | Class/Section or Department tag for bulk filtering |
| `quota_bytes` | `BIGINT` | Individual mailbox storage cap |
| `is_active` | `BOOLEAN` | If false, blocks JMAP/SMTP auth via Stalwart API |

### 3.4 `email_aliases` (1-to-1 User Aliases & Send-As Identities)
| Field | Type | Description |
| :--- | :--- | :--- |
| `id` | `UUID` (PK) | Unique alias ID |
| `org_id` | `UUID` (FK) | References `organizations.id` |
| `domain_id` | `UUID` (FK) | References `domains.id` |
| `mailbox_id` | `UUID` (FK) | References target `mailboxes.id` |
| `alias_email` | `VARCHAR(255)` | Unique alias address (e.g., `principal@school.edu.np`) |
| `display_name` | `VARCHAR(255)` | Custom sender display name when sending from this alias (e.g., `"Office of the Principal"`) |
| `can_send_as` | `BOOLEAN` | Default `true`. If true, provisions a JMAP `Identity` for outbound "Send-As" |
| `created_at` | `TIMESTAMPTZ` | Creation timestamp |

### 3.5 `group_aliases` (1-to-Many Department / Mailing Lists)
| Field | Type | Description |
| :--- | :--- | :--- |
| `id` | `UUID` (PK) | Unique group list ID |
| `org_id` | `UUID` (FK) | References `organizations.id` |
| `domain_id` | `UUID` (FK) | References `domains.id` |
| `group_email` | `VARCHAR(255)` | Group address (e.g., `faculty@school.edu.np`, `class10@school.edu.np`) |
| `name` | `VARCHAR(255)` | Human-readable group name |
| `member_emails` | `JSONB` | Array of member email strings receiving copies of mail sent to `group_email` |

---

## 4. CORE BACKEND WORKFLOWS & ALIAS SYNCHRONIZATION

### 4.1 Stalwart Principal & Alias Provisioning API (`POST / PATCH /api/principal`)
Stalwart manages accounts, aliases, and mailing lists inside its unified **Principal Directory**. The Control Plane must synchronize changes to Stalwart immediately:

1. **Creating/Updating a User Mailbox + Its 1-to-1 Aliases:**
   - In Stalwart, a user principal (`"type": "individual"`) accepts an `emails` array where the **first item is the primary email** and all subsequent items are **aliases**.
   - Whenever an admin adds or removes an alias in `email_aliases`, the Control Plane updates the user's principal in Stalwart:
     ```json
     PATCH /api/principal/user@domain.com
     [
       {
         "action": "set",
         "field": "emails",
         "value": [
           "user@domain.com",
           "principal@domain.com",
           "admissions@domain.com"
         ]
       }
     ]
     ```
2. **Synchronizing JMAP "Send-As" Identities (`Identity/get` & `Identity/set`):**
   - Stalwart automatically exposes every address in a user's `emails` array as a valid JMAP `Identity`.
   - **Important Stalwart JMAP Quirk to Handle in Code:** Stalwart's `Identity/get` endpoint can return aliases in reverse document-ID order (placing an alias before the primary email). In the Webmail UI, always sort the returned `Identity` list so the address matching `session.username` (`primary_email`) is selected as the **default "From" address**, while all aliases appear below it in the "From" dropdown selector.
3. **Provisioning 1-to-Many Group Aliases (`group_aliases`):**
   - When an admin creates a department group like `teachers@school.edu.np`, call Stalwart's Principal API with `"type": "group"` or `"type": "list"`:
     ```json
     POST /api/principal
     {
       "type": "list",
       "name": "teachers@school.edu.np",
       "description": "All Teaching Staff",
       "emails": ["teachers@school.edu.np"],
       "members": ["t1@school.edu.np", "t2@school.edu.np"]
     }
     ```
4. **Domain Catch-All Provisioning:**
   - When `catch_all_mailbox_id` is enabled on a domain, append `"@domain.com"` to the target mailbox's `emails` array in Stalwart.

### 4.2 Outbound Rate-Limiting & Alias Verification Proxy (AWS SES Relay)
Before Stalwart relays an outbound message to AWS SES:
1. **Envelope & Alias Validation:** JMAP `EmailSubmission/set` verifies the `identityId` belongs to the authenticated user (either their `primary_email` or one of their verified `email_aliases`).
2. **Quota Check (Redis):**
   - Lookup `org:{org_id}:daily_sent` and `org:{org_id}:monthly_sent`.
   - If `monthly_sent + recipient_count > monthly_outbound_limit` (default 1,000) or `daily_sent + recipient_count > daily_outbound_limit` (default 100), reject submission with `451 4.7.1 Organization outbound email quota reached.`
   - Otherwise, increment counters atomically and relay to AWS SES (`email-smtp.<region>.amazonaws.com:465`) with header `X-SES-CONFIGURATION-SET`.

### 4.3 The 21-Day Ephemeral Storage Purge Engine (Nightly Cron)
Run every night at `02:00 UTC`:
1. Query all organizations where `retention_policy = 'EPHEMERAL_21D'`.
2. Compute `cutoff_iso = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000).toISOString()`.
3. For each mailbox in those organizations, invoke Stalwart's JMAP endpoint to query and destroy expired messages (`isFlagged: false` so starred emails are optionally preserved, or purge all):
   ```json
   {
     "using": ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"],
     "methodCalls": [
       ["Email/query", {
         "accountId": "ACCOUNT_ID",
         "filter": { "before": "2026-10-21T00:00:00Z" },
         "limit": 1000
       }, "q0"],
       ["Email/set", {
         "accountId": "ACCOUNT_ID",
         "#destroy": {
           "resultOf": "q0",
           "name": "Email/query",
           "path": "/ids"
         }
       }, "d0"]
     ]
   }
   ```

---

## 5. FRONTEND UI/UX SPECIFICATIONS (REVLET DESIGN PRINCIPLES)

### 5.1 Revlet Visual & Interaction Design
* **Typography:** `Space Grotesk` (`--font-space-grotesk`) for authoritative headings, lockups, and metrics; `Inter` (`--font-inter`) for high-legibility body copy, tables, and message threads; monospace for DNS records, headers, and addresses.
* **Color Architecture:** Institutional slate canvas (`#F8FAFC`), pure white card and content surfaces (`#FFFFFF`), `1px` crisp slate borders (`#E2E8F0`), deep slate primary typography (`#0F172A`), high-contrast slate-900 primary action buttons (`bg-slate-900 hover:bg-black text-white`), and semantic badges in Royal Blue (`#2563EB`) and Emerald (`#059669`).
* **Zero Lag:** Optimistic UI updates on Archive (`e`), Delete (`#`), Star (`s`), and Read/Unread toggles via JMAP.

### 5.2 Revlet JMAP Webmail Client (`/mail`)
1. **Top Search & Filter Bar (`56px` height):**
   * Instant search bar supporting `from:`, `to:`, `subject:`, `has:attachment`, and **alias filtering** (clicking a quick chip `To: admissions@school.edu.np` filters the inbox to show only emails sent to that specific alias).
   * Right-aligned status badge: Displays `21-Day Ephemeral Inbox` pill if the organization is on the `EPHEMERAL_21D` policy, plus an account switcher and Admin Console shortcut.
2. **Left Navigation Rail (`256px` expanded, `bg-slate-50 border-r border-slate-200`):**
   * Official `Revlet Mail` brand lockup + prominent **`+ Compose`** button (`bg-slate-900 text-white`).
   * Core system folders: `Inbox`, `Starred`, `Sent`, `Drafts`, `Spam`, `Trash`.
   * **"Aliases / Views" Smart Section:** Automatically lists the user's assigned 1-to-1 aliases and 1-to-many group memberships (`principal@`, `admissions@`, `faculty@`) so clicking an alias filters the thread list to messages delivered to that alias (`Delivered-To` / `to` JMAP filter).
   * Clean storage usage bar at the bottom (`420 MB / 2 GB used`).
3. **Thread List & Split Conversation Reader:**
   * **Compact High-Density Rows:** Checkbox, Star icon, Sender Name, Subject + muted 1-line body preview snippet, **"Alias Pill Badge"** (if the email was sent to one of the user's aliases, plus-address, or group list rather than their bare primary address, show a subtle `[to: support@]` tag next to the subject), attachment icon, and hover quick-actions (*Archive, Delete, Mark Unread*).
   * **Smart Reply-From Matching (Critical Alias UX):** When a user clicks **Reply** on an email that was sent to their alias `admissions@school.edu.np`, the Compose box **automatically pre-selects `admissions@school.edu.np` as the "From" identity** instead of defaulting to their personal primary address.
4. **Floating Compose Modal (Bottom-Right):**
   * **`From:` Identity Dropdown:** Renders a clean dropdown in the `From` row allowing the user to switch between their primary address and any `can_send_as` alias (`Shivam Yadav <shivam@domain.com>` *(Primary)*, `Admissions Office <admissions@domain.com>` *(Alias)*, `Support Desk <support@domain.com>` *(Alias)*).
   * `To / Cc / Bcc` recipient chip inputs with auto-complete against the Organization's People & Alias Directory.
   * Rich-text formatting, attachment upload (`POST /api/jmap/upload`), and `Cmd/Ctrl + Enter` to send.
5. **User Settings Modal (`⚙️ Settings -> Aliases & Identities`):**
   * Allows the logged-in user to customize the **Display Name** and **Email Signature** independently for their Primary Email and each of their assigned Aliases (synced via JMAP `Identity/set`).

### 5.3 Org Admin & Directory Console (`/admin`)
1. **Domains & DNS Setup Tab:**
   * Add custom domain, inspect one-click copyable MX, SPF, and AWS SES DKIM CNAME records, verify DNS records, and toggle **Catch-All Routing**.
2. **People Directory (`Mailboxes` Tab):**
   * High-density table filterable by Role (`Student`, `Teacher`, `Staff`, `Admin`, `Member`) and Department/Class.
   * **Inline Alias Badges:** Each user row displays their primary email (`rahul@school.edu.np`) alongside pill badges for their active aliases (`+2 aliases: principal@, info@`) with a quick **`+ Add Alias`** button.
   * **Bulk CSV Import:** Supports importing users and their comma-separated aliases in one pass (`name, primary_email, role, department, aliases, temp_password`).
3. **Aliases & Group Lists Tab (Dedicated Hub):**
   * **Sub-tab 1: Individual Aliases (`1-to-1`):** Searchable directory of all aliases across the organization, showing `Alias Address` $\rightarrow$ `Target Mailbox` $\rightarrow$ `Send-As Enabled` toggle $\rightarrow$ `Delete` action.
   * **Sub-tab 2: Group Mailing Lists (`1-to-Many`):** Create and manage department/class lists (e.g., `all-staff@`, `grade-12@`) with a modal to add/remove member mailboxes in bulk.
4. **Outbound Quota & Delivery Health Tab:**
   * Displays current 30-day and 24-hour outbound email usage (`340 / 1,000 monthly emails used`), Retention Policy switcher (`EPHEMERAL_21D` vs `PERMANENT`), AWS SES bounce/complaint health metrics, and recent delivery logs.

---

## 6. IMPLEMENTATION PHASES

* **Phase 1: Database Schema & Stalwart Principal/Alias Sync Engine.** Scaffold the repository, create the PostgreSQL/Firestore tables (`organizations`, `domains`, `mailboxes`, `email_aliases`, `group_aliases`), and build the `StalwartAdminService` capable of creating principals, updating the `emails` alias array, and provisioning `"type": "list"` group distribution lists.
* **Phase 2: AWS SES v2 Onboarding, Quota Limiter & 21-Day JMAP Purge Worker.** Build the DNS verification service, the Redis-backed daily/monthly outbound rate-limiter, the AWS SNS bounce webhook receiver, and the nightly 21-day JMAP `Email/query` + `Email/set` purge cron job.
* **Phase 3: Org Admin & Alias Directory Portal.** Build the Revlet Admin UI for Domain DNS verification, People Directory (with CSV bulk import), the 1-to-1 Alias Manager, and the 1-to-Many Group Mailing List builder.
* **Phase 4: Revlet JMAP Webmail Client with Multi-Identity Alias Support.** Build the 3-pane Webmail UI, JMAP client wrapper, inbox alias filter chips, `[to: alias@]` row badges, floating Compose modal with the `From:` JMAP Identity switcher, automatic reply-from alias matching, and per-alias signature settings.
