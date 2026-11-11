# Revlet Mail (`revletmail`)

**Multi-Tenant Custom Domain Email Platform, JMAP Webmail & Org Directory Manager**  
Engineered with **Stalwart Mail Server (JMAP + RocksDB + Cloudflare R2)** + **AWS SES v2 Outbound Relay** + **Revlet Design System**.

- **Repository:** [https://github.com/codexshivam/revletmail](https://github.com/codexshivam/revletmail)
- **Master Specification:** [`PRD.md`](./PRD.md)

---

## Core Architecture & Features

1. **Zero-Billing Policy Engine (`EPHEMERAL_21D` vs `PERMANENT`):**
   - Organizations governed strictly by retention policy profiles and Redis-backed daily (`100/day`) and monthly (`1,000/month`) outbound rate limits.
   - **Nightly 21-Day Ephemeral Storage Purge Engine (`/api/cron/ephemeral-purge`):** Queries `EPHEMERAL_21D` organizations at `02:00 UTC` and destroys unstarred emails older than 21 days via Stalwart JMAP `Email/query` + `Email/set #destroy` while preserving starred (`isFlagged: true`) messages and reclaiming Cloudflare R2 storage bytes.

2. **Full Multi-Level Email Aliasing:**
   - **1-to-1 Individual Aliases & JMAP "Send-As" Identities (`email_aliases`):** Attach multiple aliases (`principal@`, `admissions@`, `support@`) to a single primary mailbox. Synchronized to Stalwart's Principal Directory (`PATCH /api/principal/{user}`) with `primary_email` always placed at index `0` of `emails`.
   - **Stalwart JMAP `Identity/get` Sort Fix:** Automatically sorts returned JMAP identities so `primary_email` (`session.username`) is always selected as the default `"From"` address when composing a new email.
   - **Smart Reply-From Matching:** Clicking **Reply** on an email delivered to an alias (`admissions@school.edu.np`) automatically pre-selects `admissions@school.edu.np` as the `"From"` identity in the Compose modal.
   - **1-to-Many Group Distribution Lists (`group_aliases`):** Provisions `"type": "list"` principals in Stalwart (`faculty@`, `teachers@`, `all-staff@`) that fan out incoming emails to all member mailboxes simultaneously.
   - **Subaddressing (`username+tag@domain.com`) & Domain Catch-All (`@domain.com`):** Native plus-addressing and optional per-domain Catch-All fallback routing.

3. **Revlet UI Principles:**
   - Typography: `Space Grotesk` headings & metrics + `Inter` body copy + monospace protocol/DNS tokens.
   - Surfaces: Institutional slate `#F8FAFC` canvas, `#FFFFFF` cards with `1px` `#E2E8F0` borders, `#0F172A` high-contrast primary actions, and semantic Royal Blue (`#2563EB`) & Emerald (`#059669`) indicators.

---

## Getting Started

```bash
npm install
npm run dev
```

Open `http://localhost:9003`:
- **`/` or `/mail`**: Revlet JMAP Webmail Client (with Inbox Alias Filter Chips, `[to: alias@]` row badges, Smart Reply-From Matching, Floating Compose Modal with `From:` JMAP Identity Switcher, and per-alias Signature Settings).
- **`/admin`**: Org Admin & Alias Directory Portal (Domains & DNS Setup, People Directory with Bulk CSV Import, 1-to-1 Alias & 1-to-Many Group List Hub, and Outbound Quota & 21-Day Retention Health).
