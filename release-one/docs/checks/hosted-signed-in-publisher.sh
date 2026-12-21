#!/bin/bash
set -eu
cd /run/evidence/results
export GIT_SSH_COMMAND='ssh -i /run/evidence/publisher -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/run/evidence/known -o ConnectTimeout=8'
repo=ssh://git@ssh.github.com:443/codexshivam/revlet-stage-evidence.git
sha=$(git ls-remote "$repo" refs/heads/run-signed-in | cut -f1)
[[ $sha =~ ^[a-f0-9]{40}$ ]] || exit 0
if test -e ../last-signed && test "$sha" = "$(cat ../last-signed)"; then exit 0; fi
status=FAIL
if timeout 120 docker run --rm --network host --memory 650m --env-file /run/dot-app.env -e FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:29199 -e FIRESTORE_EMULATOR_HOST=127.0.0.1:28180 -e FIREBASE_PROJECT_ID=demo-revlet-release -e NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-revlet-release -e FIREBASE_SERVICE_ACCOUNT_KEY=emulator-only -e REVLET_ACCOUNTS_FROM=invalid-fixture -e REVLET_CONTROL_PLANE_URL=http://127.0.0.1:9002 -v /srv/admin:/app -v /srv/web:/web:ro -w /app node:24-bookworm-slim node --import tsx signed-hosted.ts >../signed-result 2>/dev/null; then status=PASS; fi
{
echo '# Hosted signed-in API check'
echo "UTC $(date -u +%FT%TZ) request $sha result $status"
echo "Fixture $(sha256sum /srv/admin/signed-hosted.ts | cut -d' ' -f1)"
grep -E '^(admin signed-in MFA status|web signed-in session|MFA pending)' ../signed-result || true
echo 'Firebase Auth emulator sign-in and live HTTP requests. Web session cookie minted by fixture. Browser login, recovery and production deployment remain unverified.'
} >signed-in.md
git add signed-in.md
git -c user.name=Staging -c user.email=staging@alpha.test commit -qm "Signed-in HTTP checks $status"
git push -q "$repo" main
echo "$sha" >../last-signed

