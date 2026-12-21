# AWS rehearsal on 21 December 2026

The release remains open. This run used synthetic data in Mumbai. It did not use any customer credentials or production mail.

## Recovery

The source in ap-south-1a was stopped for a consistent archive of the Stalwart data and configuration volumes, then restarted. The disposable destination in ap-south-1b used a separate encrypted volume and an internal Docker network. A local operator process encrypted the snapshot with AES-256-GCM. The random key lived only in the operator process for this exercise. The process retrieved the ciphertext from the second host, authenticated and decrypted it, compared the archive SHA-256 to the source and streamed the restored data to the target over SSH. The archive contained 108,288 encrypted bytes. Its SHA-256 was 887c9bc0b58e9d283d55461aeba0f7628e00c839f6ac45d7a002f788774e2237.

From retrieval through container launch took 10.72 seconds and the capture through launch took 19.71 seconds. These are partial timings. Subsequent JMAP verification matched all four synthetic accounts after sorting by stable IDs. The comparison included folder names, roles, hierarchy, message IDs, folder membership, attachment metadata, timestamps and SHA-256 of downloaded message bytes. There were 20 folders, four messages, three attachments and 7,985 message bytes. The two nonempty mailboxes contained 1,613 and 6,372 bytes respectively.

This demonstrates a separate host restore from a fresh synthetic snapshot. The ephemeral key was discarded. This does not exercise scheduled Lightsail and R2 alignment, an independently retained recovery key, custodian failover, loss of the primary AWS account, or measured time to full service. Keep the 24-hour recovery point and four-hour recovery time targets unverified.

## Hosted applications

The temporary Admin Center included the combined delivery and offboarding changes, staging fixes, DNS monitor and Nepal checkout patches from the 96f8aa5 handoff. All 85 tests passed on the AWS Node 24 runtime. An anonymous outbound policy POST returned 401. The isolated webmail build combined 83c0f12 and aa95de3. Anonymous mail access returned 401 and GET on the MCP endpoint returned 405. The initial session check returned 500 without an Admin Center connection.

## Connected HTTP run

On the second host, Webmail and Admin Center ran as Next.js development servers on an internal Docker network with a fresh shared credential and a Firestore emulator. No application ports were published. The unauthenticated control-plane request returned 401. The first session requests hit the 8-second timeout and yielded 500. Warm requests yielded 401. Repetition reached 429 with a Retry-After value and the emulator had one rate counter. After patching webmail, pausing only the staging Admin container yielded 503 with Retry-After 10 and resuming it restored 401. The private release-one/web-staging branch contains both reviewed webmail changes plus this fix. Type checking, lint and 27 tests passed locally. The skipped browser test then passed in an isolated Chrome fixture.

This was a hosted service integration check with anonymous requests. It did not verify a signed-in browser, real Firebase Auth, SMTP policy integration, provider checkout, MFA, offboarding or hosted quarantine release. Keep the no-go decision. Payment provider verification was explicitly deferred. No production or mobile release occurred. The second host is disposable. These results describe a completed run, not a permanent endpoint.
