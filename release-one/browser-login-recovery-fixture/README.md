# Local webmail browser login and backup-code recovery

This fixture ran at the real webmail sign-in form and used its actual Next request/response handlers for login, MFA and session lookup at private webmail commit `d8f8d84f977be3ff5ccb70363e44c476c278ca1d`. The browser receives its HttpOnly cookie from the real route. The inbox destination is a minimal same-origin identity view driven by the real session endpoint, not the full deployed Next page.

The control plane is a loopback fixture with one synthetic organization/mailbox and version-checked MFA records. It seeds two synthetic backup codes and discards all state afterward. The router adapter navigates the real browser, the Turnstile UI/provider is a local pass fixture, and external telemetry/device event callbacks and WebAuthn are not exercised. No AWS target, real Firebase/Stalwart connection, email, live CAPTCHA, customer mailbox, or production authentication is used. This is not hosted acceptance, owner/last-admin recovery, password reset, authenticator/passkey enrollment, or mailbox end-to-end evidence.

## Run

Prepare a separate tools directory with Node 24.24.0 and these packages:

    npm install --ignore-scripts --no-fund --no-audit esbuild@0.28.2 next@15.5.29 react@19.3.1 react-dom@19.3.1 qrcode@1.5.4 lucide-react@0.475.0 @radix-ui/react-slot@1.2.3 @radix-ui/react-label@2.1.2 class-variance-authority@0.7.1 clsx@2.1.1 tailwind-merge@3.0.1 playwright-core@1.56.1

Use Chromium Headless Shell 141.0.7390.37, from Playwright 1.56.1. Run from this fixture's directory (the build writes two ignored disposable output files there):

    REVLET_SOURCE_ROOT=/path/to/exact/private/webmail-checkout \
      REVLET_NODE_MODULES=/path/to/tools/node_modules \
      PW_MODULE=/path/to/tools/node_modules/playwright-core \
      CHROME=/path/to/headless_shell node run.mjs

Use a dedicated isolated machine and Chromium profile. The server binds only to a random loopback port and the test uses a fresh browser context for replay. Install/package fetching is separate from the fixture. The provider stubs prevent network calls to external services. Do not set a production endpoint or reuse customer accounts.

Expected trace: bad password 401 with no session cookie; valid password receives a pending HttpOnly cookie and session lookup 403; a bad backup code returns 400; a valid backup code returns 200, updates the single-use record exactly once, and yields session lookup 200 with the expected mailbox marker; replay from a second fresh browser returns 400 and that new session remains 403/pending. The redacted receipt contains only methods, paths and status codes.
