# Isolated legal-hold retention rehearsal

The actual Admin Center `POST /api/mail/v1/purge-expired` handler ran with synthetic records in a disposable local Firestore emulator. The test invokes the route handler with `NextRequest`; it does not deploy or exercise a hosted HTTP server. Admin source base: `63eeba7cf3341e26b4156a191a7acf90280301c7`.

## Reproduce

Copy [the fixture](docs/checks/legal-hold-retention-emulator.integration.ts) into the Admin checkout at `tests/legal-hold-retention-emulator.integration.ts`, with its locked dependencies installed. Use Node v24.24.0, OpenJDK 25.0.5.1 and Firestore emulator 1.23.0. Start a fresh emulator bound to loopback:

    java -jar /path/to/cloud-firestore-emulator-v1.23.0.jar --host 127.0.0.1 --port 18087

From the Admin checkout:

    env -u GOOGLE_APPLICATION_CREDENTIALS FIRESTORE_EMULATOR_HOST=127.0.0.1:18087 \
      node --experimental-test-module-mocks --import tsx tests/legal-hold-retention-emulator.integration.ts

Stop the emulator after checking the result. Fixture SHA-256: `7a78f3dc161d740aafb4b31f278e4554567812fba90d5c1e30078847552f74a9`.

## What passed

- Unauthenticated request: 401, no audit change. Fixture cron credential: 200.
- An expired mailbox covered by an active hold on its normalized alias remained soft-deleted. An inactive organization due for purge, with an active organization-wide hold, retained its mailbox and scheduled-purge timestamp. A mailbox still within its recovery window remained intact.
- Both holds produced real `LEGAL_HOLD_PURGE_BLOCKED` Firestore audit entries with the expected targets. Zero purges, notification deliveries or provider HTTP attempts; the active organization's routing reservation was released.

The fixture stubs secret loading, independent device/spam/ephemeral retention duties, cache, email delivery and the outgoing fetch boundary. Actual route authorization logic, hold matching and purge decisions, Firestore writes and routing reservation transactions ran. It does not establish hold creation through the browser, positive unheld purge, hosted scheduler/provider behavior, permanent deletion, mail content recoverability, or the whole offboarding checklist. No production data, end-user account, deployment, or payment was used.
