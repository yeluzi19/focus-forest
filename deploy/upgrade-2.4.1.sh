#!/usr/bin/env bash
set -euo pipefail
node=/opt/tongpin-node24/bin/node
data=/var/lib/tongpin-forest/forest.sqlite
override=/etc/systemd/system/tongpin-forest.service.d/zzzzz-password-length.conf
test "$(id -u)" = 0
test "$(pwd -P)" = /opt/tongpin-forest-2.4.1
test -x "$node"
test -f "$data"
test ! -e "$override"
test "$(systemctl show tongpin-forest -p WorkingDirectory --value)" = /opt/tongpin-forest-2.4.0
"$node" --check web/app.js
"$node" --check worker/auth.js
"$node" scripts/test-worker.mjs
"$node" scripts/test-plant-upgrade.mjs
install -d -m 700 /var/backups/tongpin-forest
backup=/var/backups/tongpin-forest/pre-2.4.1-$(date +%Y%m%d-%H%M%S).sqlite
systemctl stop tongpin-forest
rollback() {
  if test -f "$override"; then mv "$override" "$backup.failed-override"; fi
  systemctl daemon-reload
  systemctl start tongpin-forest
}
trap rollback EXIT
DATA_FILE="$data" "$node" server/backup.mjs "$backup"
printf '[Service]\nWorkingDirectory=/opt/tongpin-forest-2.4.1\n' > "$override"
systemctl daemon-reload
systemctl start tongpin-forest
healthy=0
for attempt in {1..15}; do
  if curl --max-time 3 -fsS -H 'Host: yeluzi19.top' http://127.0.0.1:4180/healthz 2>/dev/null | grep -q '2.4.1'; then healthy=1; break; fi
  sleep 1
done
test "$healthy" = 1
trap - EXIT
printf 'Accounts and stopwatch 2.4.1 are healthy. Backup: %s\n' "$backup"
