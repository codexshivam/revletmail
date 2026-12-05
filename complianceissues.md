# RevletMail (`mail.revlet.me`) — Compliance Remediation Guide

Verified against `revletmail/` on 2026-12-06.  
`revletmail` is the **webmail client**; `revlet` (`app.revlet.me`) is the **control plane** that owns Firestore, signup, DSARs, and retention TTLs.

---

## 0. Rules for AI Agents (READ FIRST)

### DO
- Implement **only** §1 below.
- Run `npm run typecheck && npm run lint` in `revletmail/` after each change.
- Keep session cookies backwards-compatible during rollout (or handle missing fields cleanly).

### DO NOT
- **Never implement §2 (False Positives)** — those belong in `revlet` (`app.revlet.me`), where they already exist.
- **Never print, log, or commit secrets** (`.env.local`, `TOKEN_ENCRYPTION_SECRET`, `REVLET_MAIL_INTERNAL_SECRET`).
- **Never push to `main` or deploy** without explicit user confirmation.

---

## 1. Real Compliance Items for `revletmail/`

### 1.1 Session Cookie Data Minimization (`src/lib/session.ts`) — Low/Medium
- **Problem:** `MailUserSession` stores `aliases`, `sharedMailboxes`, `identities`, `orgUnitPath`, `isCatchAllTarget`, and `enrolledMethods` inside the encrypted session cookie sent on every request.
- **Fix:** Trim `MailUserSession` to minimal auth claims (`uid`, `email`, `orgId`, `role`, `jti`, `uaHash`, `iat`, `exp`, `mfaPending`, `purpose`) and fetch aliases/shared mailboxes from `/api/auth/me` or JMAP on demand.
- **Verify:** Cookie size shrinks; login, JMAP, and shared-mailbox views still work.

### 1.2 Privacy & DSAR Links in Webmail UI — Low
- **Problem:** Ensure signed-in webmail users can reach the Privacy Policy, Terms, and DSAR/account-deletion portal.
- **Fix:** Link to `https://revlet.me/privacy/`, `https://revlet.me/terms/`, `https://revlet.me/cookies/`, and `https://app.revlet.me/management/settings#privacy` (plus `mailto:revlet@shivm.co`) in the webmail settings/footer.
- **Verify:** Links resolve and `npm run typecheck && npm run lint` pass.

---

## 2. False Positives — Do NOT Implement in `revletmail/`

| Item | Why it does NOT belong in `revletmail/` |
|---|---|
| `/api/privacy/dsar`, `exportPersonalAccountData`, `deletePersonalAccount`, `purgeMemberMailbox`, `breach-response.ts` | Owned by `revlet/` (`app.revlet.me`), already implemented there. |
| Signup age 18+ verification | `revletmail/` has no signup; org admins provision users in `app.revlet.me`. |
| `firestore.indexes.json` TTLs & `backfill-retention.mjs` | `revletmail/` does not own Firestore; `revlet/` already deployed TTLs. |
| Telemetry consent banner | `revletmail/` does not load Firebase Analytics or GTM. |
| Cross-border DPAs / SCCs | Legal/console confirmation by the owner (Google, AWS, Cloudflare, RevenueCat), not code. |
