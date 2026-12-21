#!/bin/bash
set -eu
cd /run/evidence/results
export GIT_SSH_COMMAND='ssh -i /run/evidence/publisher -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/run/evidence/known -o ConnectTimeout=8'
repo=ssh://git@ssh.github.com:443/codexshivam/revlet-stage-evidence.git
sha=$(git ls-remote "$repo" refs/heads/run-mail-path | cut -f1)
[[ $sha =~ ^[a-f0-9]{40}$ ]] || exit 0
if test -e ../last-path && test "$sha" = "$(cat ../last-path)"; then exit 0; fi
test "$(docker network inspect rehearsal --format '{{.Internal}}')" = true
systemctl is-active --quiet dot-milter
trap 'systemctl start dot-milter' EXIT
status=FAIL
if timeout 145 python3 -I /run/rehearse.py >../mail-result 2>../mail-error; then status=PASS; fi
systemctl start dot-milter
{
echo '# AWS staging SMTP and routing'
echo "UTC $(date -u +%FT%TZ) request $sha result $status"
echo "Fixture $(sha256sum /run/rehearse.py | cut -d' ' -f1)"
echo 'First line is run ID, clean and flagged SMTP codes, then matching mailbox counts. Outage shows SMTP code and count. Before and after show SMTP code, retained and removed recipient counts.'
echo '~~~'
grep -E '^([a-f0-9]{32}|outage|before|after|retry) [0-9 ]+$' ../mail-result || true
echo '~~~'
echo 'Stalwart v1.1.1 with staging ClamAV. Direct synthetic SMTP and mailing list tests only. No production claims.'
} >mail-path.md
git add mail-path.md
git -c user.name=Staging -c user.email=staging@alpha.test commit -qm "SMTP and routing $status"
git push -q "$repo" main
echo "$sha" >../last-path

