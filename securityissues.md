# RevletMail (`mail.revlet.me`) — Security Issues & Remediation Guide

Verified against `revletmail/` on 2026-12-05. Only implement items in **§1–§3**. Do **not** implement items in **§4 (False Positives)**.

---

## 0. Rules for AI Agents (READ FIRST)

### DO
- Work one issue at a time in priority order (**P0 → P1 → P2**). Re-read the exact lines before editing.
- Keep changes backwards-compatible with active user sessions where possible, or document if a change invalidates cookies.
- Run `npm run typecheck && npm run lint` in `revletmail/` after each fix.
- Use `crypto.timingSafeEqual` for all secret comparisons.
- Fail closed in production when required secrets are missing.

### DO NOT
- **Never print, log, commit, or inline secret values** (`.env.local`, `TOKEN_ENCRYPTION_SECRET`, `REVLET_MAIL_INTERNAL_SECRET`, `RSPAMD_HOOK_SECRET`).
- **Never deploy to production** or push to `main` without explicit user confirmation. Never run `rm -rf`, `git push --force`, or `git reset --hard`.
- **Never implement §4 (False Positives)** — they are already mitigated.
- Do not add heavy dependencies without asking.

---

## 1. P0 — Critical (Fix First)

### C-02 — Remove `'unsafe-eval'` from CSP
- **File:** `next.config.ts:5`
- **Problem:** `script-src 'self' 'unsafe-inline' 'unsafe-eval' https:` allows `eval()` / `new Function()`.
- **Fix:** Remove `'unsafe-eval'` from `script-src` in `next.config.ts`. (Keep `'unsafe-inline'` only if required by Next.js until nonce CSP is added.)
- **Verify:** `npm run build` succeeds; webmail login, compose, and JMAP views load with no `unsafe-eval` CSP errors in DevTools.

### C-03 — Server-side magic-byte validation on attachment uploads
- **File:** `src/app/api/mail/attachments/route.ts` (~L76-77, 110, 122)
- **Problem:** Trusts client-declared `Content-Type` / `file.type` without inspecting file bytes.
- **Fix:** Inspect the leading magic bytes of the uploaded buffer (PDF `%PDF-`, PNG, JPEG, GIF, WebP, ZIP/Office, plain text) and reject/block dangerous executable types (`MZ`/PE, ELF, Mach-O, HTML/SVG served inline) or mismatching MIME declarations.
- **Verify:** Uploading an `.exe` or `.html` renamed to `.png` is rejected with `400`/`415`.

### H-03 — Timing-safe secret comparison in Rspamd webhook
- **File:** `src/app/api/mail/v1/rspamd-webhook/route.ts:78`
- **Problem:** Uses `providedSecret !== RSPAMD_HOOK_SECRET` (vulnerable to timing attacks).
- **Fix:** Replace with `crypto.timingSafeEqual` (checking buffer lengths first, matching `bounce/route.ts:18-21`).
- **Verify:** Invalid secret → `401`; valid secret → `200`.

### C-01 — Bind session tokens to client context (soft/hashed fingerprint)
- **File:** `src/lib/session.ts:103-108`
- **Problem:** `MailUserSession` has `jti`, `iat`, `exp`, but no client context (`ua_hash` / `ip_prefix_hash`).
- **Fix:** Add optional `uaHash?: string` (SHA-256 of normalized `User-Agent`, truncated to 16 hex chars) to `MailUserSession` on creation and verify on read when present. *(Avoid strict full-IP binding so mobile users switching networks aren't logged out.)*
- **Verify:** Session token replayed from a different `User-Agent` is rejected.

---

## 2. P1 — High

### H-01 — Add IP-based rate limiting to MFA step-up
- **File:** `src/app/api/auth/mfa/route.ts` (~L369-370)
- **Problem:** Rate limit key is only `mfa:{orgId}:{userId}`, allowing distributed/unauthenticated brute-force across accounts from one IP.
- **Fix:** Add a secondary IP-based rate limit check (`mfa:ip:{hashedIp}`) alongside the per-UID limit.

### H-02 — Reduce trusted-device TTL & enforce `jti`
- **File:** `src/app/api/auth/mfa/route.ts:183`
- **Problem:** `createSessionToken({ ...upgraded, purpose: 'trusted-device', jti: undefined, exp: Date.now() + 30 * 86400_000 })` sets a 30-day TTL with no `jti` revocation support.
- **Fix:** Reduce TTL to 7 days (`7 * 86400_000`) and generate a `jti` (`crypto.randomUUID()`).

### M-03 — Security headers on attachment downloads
- **File:** `src/app/api/mail/attachments/route.ts` (~L225-235)
- **Problem:** `GET` download responses lack `X-Frame-Options: DENY` and `X-Content-Type-Options: nosniff` (and `Content-Disposition: attachment` for non-PDFs).
- **Fix:** Always set `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Content-Security-Policy: default-src 'none'; sandbox` on attachment responses.

---

## 3. P2 — Medium / Hardening (Backlog)

- **M-02:** Consider reducing `SESSION_COOKIE_MAX_AGE` in `src/lib/session.ts:75` from 7 days to 24h–72h (with sliding refresh).
- **M-04:** Review `src/lib/html-sanitizer.ts` to strip `url(...)` in inline `style` attributes to prevent CSS exfiltration.
- **M-07:** In `src/components/webmail/sandboxed-email-body.tsx:168`, block remote `https:` images by default (`img-src 'self' data:`) unless the user clicks "Load remote images" (matching `webmail-client.tsx:2331`).
- **L-04:** Add `payment=()` to `Permissions-Policy` in `next.config.ts`.

---

## 4. False Positives — Do NOT Implement

| ID | Why it is already handled |
|---|---|
| **H-06** | `bounce/route.ts:18-21` already uses `crypto.timingSafeEqual`. |
| **M-01** | `turnstile.ts:20-22` already fails closed (`ok: false` if `expectedHostnames.size === 0`). |
| **M-06** | `mfa/route.ts:121-123` already hashes backup codes with HMAC-SHA256. |
| **M-09** | `TOKEN_ENCRYPTION_SECRET` (session AES-GCM) and `REVLET_MAIL_INTERNAL_SECRET` (inter-service Bearer) are already separate. |
