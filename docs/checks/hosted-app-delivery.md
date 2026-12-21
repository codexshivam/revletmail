# Release 1 H3: hosted Webmail delivery and replay

Scope: one authenticated Webmail API submission, actual synthetic recipient inbox/detail, and a bounded same-operation replay check. This is not H3 sign-off or evidence for a production deployment. It does not exercise the compose UI, quotas, SMTP log correlation, attachments, or quarantine.

## Operator prerequisites and staging wiring

1. On the approved Mac, use the existing pinned, temporary SSH route. Confirm the AWS budget and expiry, record current instance state and pinned Admin/Webmail revisions. Do not extend the window or add infrastructure. If local port 9003 is occupied, pick another approved forward and use its exact origin in both Webmail origin configuration and this runner. Do not expose either app or its private provider to the Internet.
2. Before touching either container, record the currently running image/revision and existing versioned configuration reference for rollback. Verify the disposable organizations and existing `alpha.test` / `beta.test` mail provider principals are associated with the staging Firebase fixtures. Confirm there is no route to real recipients.
3. In both isolated app containers, configure `STALWART_BASE_URL`, `STALWART_ADMIN_USER` and `STALWART_ADMIN_TOKEN` through the existing private deployment mechanism. Use only the fixture provider and its existing disposable service identity. Use the provider origin resolvable inside the containers, not the Mac's forwarded address. Verify its hostname and certificate chain from both runtimes. If an existing private CA is used, trust only the specific approved CA through the deployment's mounted CA configuration or `NODE_EXTRA_CA_CERTS`. If the lab only serves HTTP and there is no approved trusted TLS endpoint, stop and report that exact prerequisite. Never disable certificate checks.
4. Keep `REVLET_CONTROL_PLANE_URL`, `REVLET_MAIL_INTERNAL_SECRET`, the previously verified isolated Redis REST configuration, and all MFA and Turnstile controls on their authorized staging settings. Pin this Webmail candidate and run against the existing Admin revision. Confirm a known disposable Webmail inbox opens, with no customer data, before submission. Record exact image/build IDs and configuration revision, never variable values.

## Execute on the Mac

Run from the private Webmail review checkout root. Use existing Playwright and Chrome; the module must export `chromium`. If Playwright already has a managed Chromium installed, omit `REVLET_R1_CHROME_PATH`. Keep these settings local; the account passwords and MFA values go only into the actual browser forms, never into arguments or the receipt.

```sh
node --version                         # Node 24
node --test tests/stalwart-jmap-discovery.test.mjs docs/checks/hosted-app-delivery.test.mjs
export REVLET_R1_ISOLATED_MAIL_ACK=approved-synthetic-only
export REVLET_R1_WEBMAIL_ORIGIN=http://127.0.0.1:9003
export REVLET_R1_SENDER='sender@alpha.test'       # replace with existing fixture address
export REVLET_R1_RECIPIENT='recipient@beta.test' # replace with existing fixture address
export REVLET_R1_SENDER_ORG='<exact fixture organization ID>'
export REVLET_R1_RECIPIENT_ORG='<exact fixture organization ID>'
export REVLET_R1_PLAYWRIGHT_MODULE='<absolute path to installed Playwright index.mjs>'
export REVLET_R1_CHROME_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
node docs/checks/hosted-app-delivery.mjs
```

Two independent windows open. Sign in with the planned sender first and the recipient second. Complete any normal MFA challenges. Press Enter in the terminal. Expected output is a JSON `submit` record, a `received` record and a final `OBSERVED` record with matching submission references and one observed message through the 20-second replay window. The runner refuses a non-loopback browser target, a mislabeled identity, an incomplete search, or a first result without a verified receipt. If interrupted or ambiguous, correlate the printed operation ID in the isolated queue before trying again. Do not resend blindly or record a successful hosted receipt from a local test.

To complete H3, use the same run ID to reconcile Admin policy and delivery timeline, provider queue ID and recipient events, and independently check actual reservation/accounting for clean, rejected, and retried sends and both quota periods. Test attachment digests separately. Save only sanitized IDs, UTCs, candidate commits/configuration and disposition in the private evidence repo. Keep H3 partial until all listed evidence is present.

## Cleanup and rollback

The runner closes both disposable browser contexts; it does not auto-delete mail. Remove only that run's isolated synthetic fixture messages through the existing authorized workflow after preserving redacted counts. Retire disposable sessions as applicable. If staging wiring must be reverted, restore the previous pinned application images and versioned configuration, verify the prior private listeners, and preserve mail queues or holds for reconciliation. Close forwards and remove temporary ingress using the approved operator procedure. Do not touch production.

For the local-only Chromium harness (no staging dependency), use the same Playwright and Chrome variables and run `node docs/checks/hosted-app-delivery-chromium.mjs`. Its loopback fixture only proves the browser adapter and test flow; it is not a Revlet hosted run.
