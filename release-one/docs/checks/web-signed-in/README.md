# RevletMail local signed-in shell fixture

Target: private `codexshivam/revletmail` commit `1183bd53893cdc0d357c3c6a578e5eaf59bd11cd`. This is synthetic local integration evidence, not a hosted sign-in, authentication provider, actual MFA, or full mailbox E2E check.

The exact checkout supplies the authentication shell, React context/provider, browser session probe, private cache, seed data, and pagination. The harness replaces Next router navigation with a recorded intent, replaces the mailbox renderer with an account-identifier marker, and stubs unrelated UI/mail services. The application uses an actual loopback HTTP server with per-scenario HttpOnly cookie and controlled session responses. It never uses production, Firebase Auth, real cookies, JMAP, SMTP or other customer data.

## Run

Use Node 24, and copy this README, `run.mjs` and `fixture.tsx` next to each other. In a separate tools directory install `esbuild@0.28.2 react@19.3.1 react-dom@19.3.1 jsdom@26.1.0 fake-indexeddb@6.2.4`. From the fixture directory:

    REVLET_SOURCE_ROOT=/path/to/exact/revletmail-checkout REVLET_NODE_MODULES=/path/to/tools/node_modules FIXTURE_NODE_MODULES=/path/to/tools/node_modules DOM_FIXTURE=1 node run.mjs

For Chromium instead of jsdom, omit `DOM_FIXTURE` and set `CHROME` to a Chromium or Chromium Headless Shell binary path. No Chrome profile from the user is read. The harness listens only on 127.0.0.1 and removes its disposable profile.

Expected assertions: one synthetic `503` shows retry and preserves cached account data without entering the mailbox or issuing a login redirect; clicking retry obtains `200` and renders the correct account marker on the same inbox path. A definitive `401` removes the private cache canary and requests login without mounting the mailbox. A pending-MFA `403` removes the canary and requests `/login?mfa=1&next=…` without mounting the mailbox.
