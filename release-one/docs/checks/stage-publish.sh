#!/bin/bash
set -eu
cd /run/evidence/results
export GIT_SSH_COMMAND='ssh -i /run/evidence/publisher -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/run/evidence/known -o ConnectTimeout=8'
repo=ssh://git@ssh.github.com:443/codexshivam/revlet-stage-evidence.git
request=$(git ls-remote "$repo" refs/heads/run-smoke | cut -f1)
if test -e latest.md && test "$request" = "$(cat ../last-request)" && find latest.md -mmin -10 | grep -q .; then exit 0; fi
status=FAIL
if systemctl is-active --quiet stage-scan && timeout 40 python3 /run/evidence/smoke.py >/dev/null 2>&1; then status=PASS; fi
cat >latest.md <<REPORT
# Release 1 AWS component check

UTC $(date -u +%FT%TZ)  
Result **$status**  
Request commit ${request:-scheduled}  
Fixture version $(sha256sum ../smoke.py | cut -d' ' -f1)

Checks cover private networks, scanner clean fixture, Redis PING, existing Mailpit capture, four JMAP logins, cold-copy message comparison and denial across accounts. This does not exercise the application stack or send fresh mail.
REPORT
git add latest.md
git -c user.name=Staging -c user.email=staging@alpha.test commit -qm "Staging smoke $status"
git push -q "$repo" main
echo "$request" >../last-request
