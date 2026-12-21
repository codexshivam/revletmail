# Revlet Platform

This directory groups six independent product repositories. Run Git, npm, and Flutter commands inside the relevant product. Check its own instructions and current changes first. Treat the source, manifests and tests as the authority on implementation. Deployment status needs separate evidence.

## Products

| Folder | Responsibility | Local development |
| --- | --- | --- |
| `revlet/` | Revlet Admin Center at `app.revlet.me`. Next.js 15, Firebase Auth, Firestore and Storage. Manages organizations, domains, mailboxes, teams, governance, billing, migrations and MCP policy. AWS Amplify configuration. | `npm run dev` on 9002 |
| `revletmail/` | RevletMail at `mail.revlet.me`. Next.js 15 and Stalwart JMAP webmail, shared mailboxes, external client settings, OAuth and the remote Mail MCP server. AWS Amplify configuration. | `npm run dev` on 9003 |
| `revletmail-mobile/` | **Revlet Mail** consumer Flutter mobile app for Android and iOS (`revlet.mail.app`). Connects directly to `mail.revlet.me/api/*` with Material 3 UI, Sovereign Obsidian theme, multi-account isolated Keychain/Keystore vault, background sync, notifications, and native `mailto:` handling. | `flutter run` |
| `revlet-migrator/` | TypeScript queue worker for email imports. Docker and ECS task definitions. | `npm test` runs fixtures. `npm run dev` starts a real worker. |
| `revlet-website/` | Public site at `revlet.me`. Next.js 16 exports static pages into `out/` for Cloudflare Workers Static Assets. Read the local Next.js guide specified in its AGENTS.md. | `npm run dev` on 3000 |
| `revletmail-mcp/` | Local stdio bridge `@revlet/mail-mcp`, client plugins, reviewer materials and distribution files (`github.com/codexshivam/revletmail-mcp`). Preserve its source and release archives (`dist/` is gitignored). | `npm test` and `npm run inspect` |

## Product decisions and source files

- Admin Center verifies the records you publish with your DNS provider. See `revlet/src/lib/email/domains.ts` and `revlet/src/lib/org-routes.ts`. Use `/services/email/domains` for mail domains. The standalone DNS manager was retired.
- Webmail calls Admin Center under `/api/mail/v1/` for identity, session status, directory and policy. Stalwart handles JMAP. External client settings live in `revlet/docs/external-mail-clients.md`. The implicit TLS ports on `mx.revlet.me` are IMAP 993, POP3 995 and SMTP 465.
- Mobile app (`revletmail-mobile/`, display name **Revlet Mail**, unified Android/iOS package & bundle ID `revlet.mail.app`) talks directly to `https://mail.revlet.me/api/*` with zero embedded secrets. Each signed-in account's `HttpOnly` session cookie lives under its own isolated Keychain/Keystore key, switching accounts purges in-memory mail and thread caches, background sync uses WorkManager / `BGTaskScheduler` (`revlet.mail.app.sync`), and release builds enforce HTTPS-only, `allowBackup="false"`, and R8/ProGuard obfuscation.
- Use `revlet/src/lib/revenuecat-plans.ts` for Standard and Pro pricing, entitlements and send caps. Check `billing-catalog.ts` there for Paddle and RevenueCat mapping. Compare the website's `src/lib/regionalPricing.ts` before updating prices. Plans are per organization. Distinguish monthly sends from rolling 24-hour recipient limits.
- Admin Center dispatches migration jobs through Upstash Redis. The worker uses signed callbacks at `/api/migrations/worker-callback` and imports into Stalwart via JMAP. Check `revlet-migrator/src/connectors/` for Google, Microsoft Graph, IMAP, MBOX and EML support. PST files are rejected.
- Remote MCP uses `https://mail.revlet.me/api/mcp`. Read `revletmail/src/lib/mcp/` with `revlet/src/lib/mail-mcp-policy.ts`. Draft-Only is the default. Allow All still requires the relevant send or write scope. Disabled blocks access. The bridge is optional. Check `docs/mcp-guide.md` and `docs/mcp-publishing-guide.md` for integration and distribution.
- Keep the website's own `/docs/` hub, seven guides and links. Their source is `revlet-website/src/lib/docs-catalog.ts`. The separate `revlet-docs` project is archived outside this workspace. Keep links and redirects to `docs.revlet.me` out of the website unless explicitly requested.
- Verified entity facts (keep synced across `revlet.me`, `app.revlet.me`, `mail.revlet.me`, schemas, `llms*.txt`, and docs): Founder **Shivam Yadav**, founded **December 2026**, contact `hello@revlet.me`, official socials `linkedin.com/company/revletme`, `x.com/revletme`, `facebook.com/revletplatform`, `instagram.com/revlet.me`, `Content-Signal: search=yes, ai-input=yes, ai-train=yes`. Revlet is closed-source commercial software—do not add project GitHub links.

## Files and naming

Use lowercase kebab-case for descriptive files and folders, for example `mail-mcp.md`. Match page topics to their route slugs. Preserve framework and tool names such as `AGENTS.md`, `README.md`, `SKILL.md`, `Dockerfile`, package manifests and Next.js route conventions. Follow existing component and hook conventions in code. Preserve external package names, published URLs, release filenames and checksums. Update imports, mirrors and links together when renaming.

- Shared brand masters live in `branding/revlet/`, `branding/revletmail/`, `branding/revletmail-mcp/`, `branding/revlet-migrator/` and `branding/social-banners/` (incl. adaptive light/dark `favicon.svg`, `icon-maskable-512x512.png`, `512px` schema logos, `96px` WebP marks, and `"Email Service from Revlet"` OG banners). Sole unified typeface is `Plus Jakarta Sans` (`400–800`) with sentence-case UI CTAs and verified WCAG 2.2 AA/AAA contrast. See `branding-guidelines.pdf` (Edition 3.0, December 2026) and the `revlet-brand-voice` skill.
- Shared policies live in `docs/`. The website reads its own `content/legal/` copies first. Keep the five mirrored files identical, including dates and versions. Check actual controls before making compliance claims.
- `docs/about/` contains product briefs. `docs/reviews/` contains historical findings against earlier revisions. Recheck them before using them as current product facts. `docs/previews/` contains design references.
- Preserve nested Git worktrees, local setup, credentials, shipping assets and dependency lockfiles. Keep generated caches out of version control.

## Working safely

Never open, print, commit or inline `firebase-adminsdk.json`, local environment files or private keys. Use `.env.example` for variable names. For explicitly requested credential transfers, pass values silently. Keep tenant authorization and step-up checks in server code. Read the `revlet-security-audit` skill (Edition 3.0 — OWASP ASVS 5.0 / API / LLM-MCP Top 10 / NIST SSDF) and run its scoped `quick-audit.sh` for security reviews; read `revlet-release` for releases. Obtain explicit approval before destructive commands, production deployments or publishing.

## Local checks

Use Node 24 for workspace verification. As of 2026-12-18, Admin Center still pins Node 22 in Amplify and its security workflow. See [workspace verification](docs/reviews/workspace-2026-12-18.md). Run `npm run typecheck` and `npm run lint --if-present` in each affected product, then its tests and `npm run build --if-present`. Use isolated test fixtures. Next.js builds fetch fonts. The Admin Center production build also initializes Firebase Admin.

- Admin Center runs `node --import tsx --test tests/*.test.ts`.
- From RevletMail, run `node --import ../revlet/node_modules/tsx/dist/loader.mjs --test tests/*.test.ts tests/*.test.mjs` using the sibling Admin Center's installed tsx.
- Migrator and MCP each run `npm test`. The MCP Inspector launches its own webmail fixture on port 9003. Use a free port and isolated checkout. Verify packaged files from `revletmail-mcp/dist/` with `shasum -a 256 -c SHA256SUMS`.
- For `revletmail-mobile/`, run `flutter analyze --no-fatal-infos`, `flutter test`, and `gitleaks detect --no-git --source lib` (plus `android` and `ios`).
- For the website, verify exported HTML, local links, sitemap, redirects and the five policy copies. Live PageSpeed Insights baseline (mobile, 2026-12-19, Lighthouse 13.8.0): `100` Perf / `100` A11y / `100` Best Practices / `100` SEO / `3/3` Agentic Browsing (`265 KiB`, `CLS 0`). Keep the shared docs directory available when testing fallback paths.
