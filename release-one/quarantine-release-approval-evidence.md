# Quarantine approval acceptance (local only)

21 December 2026, 02:59 UTC. Firebase CLI emulator run and script exited 0. Admin base `63eeba7cf3341e26b4156a191a7acf90280301c7`; private test patch commit `74490c5b7b99b4717d82b0114c2ff8e680c02a53`.

This test invoked the actual Admin `resolveQuarantineItem` server action using an emulator-authenticated organization owner and a fixture-signed step-up token, live local Auth, Firestore, and Storage SDK calls, and synthetic downstream scanner and JMAP responses. The original was held using the application's governance action and persisted to the emulator vault.

- Scanner unavailable: rescan ran, approval returned failure, held state became `release_failed`, and no reservation or provider submission was made.
- On clean retry: the original attachment was uploaded again with checked bytes, envelope contained To/Cc/Bcc, and the visible JMAP message omitted Bcc. Confirmed provider response advanced the hold to `released` and the quota record to `submitted`. Re-approval did not send again.
- Ambiguous provider response: the hold stayed `release_pending` and repeat approval did not submit again.

Reproduce in an isolated Admin checkout with its dependencies and emulator binaries:

~~~sh
git am /path/to/quarantine-release-approval.patch
env -u GOOGLE_APPLICATION_CREDENTIALS FIREBASE_PROJECT_ID=demo-revlet-quarantine-release NODE_ENV=test \
  firebase emulators:exec --only auth,firestore,storage --project demo-revlet-quarantine-release \
  --config firebase.quarantine-release.json 'node --import tsx tests/quarantine-release-approval.integration.ts'
~~~

This is not hosted browser, interactive MFA, actual ClamAV, real provider delivery, or production acceptance. The signed-in AWS runner did not exercise quarantine. Keep hosted quarantine authorization and Release 1 open.
