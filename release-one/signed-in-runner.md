# Hosted signed-in API checks

Request a fixed run using an authenticated clone of codexshivam/revlet-stage-evidence.

    git fetch origin main run-signed-in
    git rev-parse origin/main
    git push origin refs/remotes/origin/main:refs/heads/run-signed-in

Wait up to six minutes for signed-in.md on main to match the request SHA. Shared staging jobs use a lock. Do not force push. The host expires on 21 December at 12:56 UTC.

The [verified receipt](https://github.com/codexshivam/revlet-stage-evidence/blob/main/signed-in.md) matched request 511127e8ff620b2caac6410445b6ba62f4f680a5. Firebase Auth sign-in produced an ID token accepted by the Admin MFA endpoint (200). A fixture-minted webmail session returned 200, MFA pending returned 403, and suspension returned 401. This tests live loopback HTTP with emulators. The webmail cookie was created by the server helper. Browser sign-in, password recovery, passkeys, hosted quarantine and independent scheduled recovery remain unverified. No production data or provider billing was used.

The first MFA test needed disposable signing secrets. The first Firestore permissions run lacked rules. After loading firestore.rules explicitly, the hosted mail trace and MFA integration exercises passed. Emulator checks cannot establish deployed index readiness.
