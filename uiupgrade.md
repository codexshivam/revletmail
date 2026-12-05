# RevletMail (`mail.revlet.me`) — Detailed UI/UX & Loading Speed Upgrade Guide

**Constraints:** Zero-chroma Sovereign Obsidian / Machined Titanium palette (`zinc-*` / `slate-*`), no color or design-language changes, no new npm dependencies, no Storybook.

---

## 0. Rules for AI Agents (READ FIRST)

### DO
- Work one phase at a time (**Phase 1 → Phase 2 → Phase 3**).
- Re-read the exact target lines before editing.
- Run `npm run typecheck && npm run lint` in `revletmail/` after each phase and fix all errors.
- Keep all new component props optional (`?`) so existing callers don't break.

### DO NOT
- **Do not** change colors, theme tokens, or introduce non-zero-chroma accents.
- **Do not** duplicate `app.revlet.me` privacy forms ("Download my data" / "Delete account") inside `revletmail/` — the **Data & Privacy** tab in `mail-settings-modal.tsx` already links to `https://app.revlet.me/management/settings#privacy`.
- **Do not** add "Copy password" to the App Passwords list (passwords are hashed at rest).
- **Do not** push to `main` or deploy without explicit user approval.

---

## Phase 1: Skeleton Loaders & First-Email Load Speed (Highest Impact)

### 1.1 Message List & Reading Pane Skeletons
- **File:** `src/components/webmail/webmail-client.tsx` (around line `3789`, `aria-label="Loading messages"`).
- **Current:** Has `role="status"` container; ensure **all** loading states (initial inbox load, folder switch, search, and reading pane body fetch) render shape-matched skeletons instead of plain `"Loading…"` text or spinners:
  - **Message list skeleton:** 10 rows with `h-[68px] px-4 py-3`, sender bar (`h-3.5 w-28 bg-zinc-200/70 rounded animate-pulse`), subject bar (`h-3.5 w-48`), snippet bar (`h-3 w-64`), and right-aligned timestamp (`h-3 w-12`).
  - **Reading pane skeleton:** Subject header (`h-6 w-2/3`), sender row (`h-8 w-8 rounded-full` + 2 meta lines), and 6 body lines of varying widths (`w-full`, `w-11/12`, `w-4/5`).

### 1.2 Faster First-Load & First-Email Open (`src/context/revlet-mail-context.tsx` + `src/app/api/mail/emails/route.ts`)
- **1. Parallelize initial boot:**
  - Ensure `/api/auth/me`, `Mailbox/get` (folders + unread counts), and the initial `INBOX` `Email/query` + `Email/get` run in parallel (`Promise.all`) rather than waiting sequentially.
- **2. Split list metadata from body fetch:**
  - Initial `GET /api/mail/emails` should request **list-only** JMAP properties (`id`, `threadId`, `from`, `to`, `subject`, `receivedAt`, `preview`, `keywords`, `hasAttachment`, `mailboxIds`) — never `bodyValues` for all 50 rows on first load.
- **3. Prefetch top 1–2 email bodies immediately:**
  - As soon as the initial `INBOX` list resolves, fire a background prefetch for `emails[0]` (and `emails[1]` if present) into the context's body cache so clicking or auto-selecting the first email renders **instantly** with zero spinner.
  - When a user selects message `i`, prefetch `i + 1` and `i - 1` in the background.
- **4. Instant sidebar via `sessionStorage`:**
  - Cache `Mailbox/get` folder list + counts in `sessionStorage` keyed by `revletmail:mailboxes:${orgId}:${userId}` so reloads render the sidebar immediately, then revalidate in the background.

---

## Phase 2: P0 Widget Upgrades

### 2.1 Floating Compose Modal (`src/components/webmail/floating-compose-modal.tsx`)
- **Recipient chips:** Render To/CC/BCC addresses as removable pill chips (`Backspace` removes last chip, click to edit), backed by existing directory/alias autocomplete.
- **Draft auto-save indicator:** Debounce draft saves (1.5s) and display `"Saved at HH:MM"` in the compose footer; show a confirmation prompt on close if dirty.
- **Attachment upload progress:** Show a slim progress bar per uploading file and announce completion via `aria-live="polite"`.
- **Accessibility:** Add `aria-label` to all toolbar icon buttons and `role="textbox" aria-multiline="true"` on the rich-text editor.

### 2.2 Mail Settings Modal (`src/components/webmail/mail-settings-modal.tsx`)
- **Dirty-state warning:** Track unsaved changes per tab (`general`, `snippets`, `password`, etc.); prompt before switching tabs or closing.
- **Tab persistence:** Store `activeTab` in `sessionStorage` (`revletmail:settings_tab`) for the current session.

### 2.3 Core Webmail Client (`src/components/webmail/webmail-client.tsx`)
- **`j`/`k` keyboard focus ring:** Add `ring-2 ring-zinc-400/60 ring-inset` on the keyboard-focused message row.
- **Thread controls:** Add **Expand all** / **Collapse all** button on multi-message threads.
- **Contextual empty & offline states:** Folder-specific empty states (Starred, Sent, Trash, Search) and a top banner (`"Working offline — changes will sync when reconnected"`) when `navigator.onLine === false`.

---

## Phase 3: P1 / P2 Polish

- **Command Palette (`src/components/webmail/command-palette.tsx`):** Fuzzy match on label + shortcut, show last 3 used commands when query is empty, right-align shortcut hints.
- **Step-Up MFA Modal (`src/components/webmail/step-up-mfa-modal.tsx`):** Auto-focus first TOTP input, support 6-digit paste auto-submit, show inline error text instead of toast.
- **UI Primitives (`src/components/ui/button.tsx`, `input.tsx`):** Add optional `loading?: boolean` prop to `Button` (renders `Loader2`) and `clearable?: boolean` to `Input`.

---

## Verification Checklist
- [ ] `npm run typecheck && npm run lint` pass with **0 errors**.
- [ ] Initial inbox load renders skeleton rows (no plain `"Loading…"` text) and opens the first email without a second full-list round-trip.
- [ ] Compose chips, `"Saved at …"` indicator, Settings dirty-state warning, and `j`/`k` focus ring work in browser.
