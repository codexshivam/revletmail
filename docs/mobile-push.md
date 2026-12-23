# Mobile push notifications

The mobile app registers each signed-in production account with Revlet Mail.
Android receives high-priority FCM data messages and displays actionable local
notifications. iOS receives APNs alerts through FCM. Both platforms retain
background sync as a fallback. Notification privacy is configured per account
and defaults to hiding sender, subject and preview.

## Configuration

- Configure the Firebase Android and iOS apps for `revlet.mail.app`. Enable
  Cloud Messaging and upload the APNs signing key for the iOS app in Firebase.
  Enable Push Notifications for the Apple App ID and provisioning profiles.
  The iOS entitlement uses development for Debug and production for
  Release/Profile. Keep the existing native Firebase configuration files in
  the approved secret distribution process.
- On Revlet Mail configure Upstash Redis, `FCM_PROJECT_ID`,
  `FCM_CLIENT_EMAIL`, and `FCM_PRIVATE_KEY` for a service account with
  Firebase Cloud Messaging send permission. Configure
  `MAIL_DELIVERY_WEBHOOK_SECRET` and `MAIL_PUSH_CRON_SECRET`. Use managed
  secret storage. The service account must belong to the app's Firebase project.
- On Admin Center configure the same `MAIL_DELIVERY_WEBHOOK_SECRET`. The
  existing authenticated Stalwart ingest event integration must deliver
  `message-ingest.ham` events to `/api/mail/v1/stalwart-events`. The endpoint
  verifies the mailbox and inbox membership before forwarding a signed event
  to `https://mail.revlet.me/api/webhooks/mail-delivery`. An optional
  `MAIL_DELIVERY_WEBHOOK_URL` overrides that HTTPS endpoint.
- Schedule an authenticated POST to Revlet Mail
  `/api/cron/mail-push-reconcile` every minute with
  `Authorization: Bearer <MAIL_PUSH_CRON_SECRET>`. It scans registered accounts
  incrementally and reconciles unread counts changed by other clients. The
  webmail API also sends badge updates after its own mutations. Configure
  `REVLET_MAIL_INTERNAL_SECRET` and the control-plane URL for live account
  verification as for the existing mail APIs.

## Operations

The delivery webhook authenticates a timestamp and the exact request body
with HMAC-SHA256. Redis holds per-account registrations and delivery deduplication
keys. Registration refreshes on sign-in, app resume, permission grant and token
rotation. Sign-out removes the registration when connected. Offline sign-out
cannot immediately revoke a server registration, so remote alerts may continue
until the registration expires or is removed. A device should reconnect
before signing out when immediate removal is required.

Privacy choices are sent to the server when connected. The operating system
controls lock-screen presentation, notification grouping, badge support and
background execution. iOS may defer silent updates. Android launchers vary in
badge support. Notification replies and actions use the encrypted offline
queue and are retried by sync.

Verify delivery on a physical Android device and an APNs-enabled iPhone,
including cold starts, multiple accounts, permission denial, offline actions,
and changes made in webmail. No production deployment or real push delivery
is performed by local tests.
