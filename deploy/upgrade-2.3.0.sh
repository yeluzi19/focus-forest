#!/usr/bin/env bash
set -euo pipefail
new_dir=/opt/tongpin-forest-2.3.0
node=/opt/tongpin-node24/bin/node
data=/var/lib/tongpin-forest/forest.sqlite
override=/etc/systemd/system/tongpin-forest.service.d/zz-monthly-forest.conf
test "$(id -u)" = 0
test "$(pwd -P)" = "$new_dir"
test -x "$node"
test -f "$data"
test ! -e "$override"
test "$(systemctl show tongpin-forest -p WorkingDirectory --value)" = /opt/tongpin-forest-2.2.0
"$node" --check web/forest.js
"$node" scripts/test-worker.mjs
install -d -m 700 /var/backups/tongpin-forest
backup=/var/backups/tongpin-forest/pre-2.3.0-$(date +%Y%m%d-%H%M%S).sqlite
systemctl stop tongpin-forest
rollback() {
  if test -f "$override"; then mv "$override" "$backup.failed-override"; fi
  systemctl daemon-reload
  systemctl start tongpin-forest
}
trap rollback EXIT
DATA_FILE="$data" "$node" server/backup.mjs "$backup"
printf '[Service]\nWorkingDirectory=/opt/tongpin-forest-2.3.0\n' > "$override"
systemctl daemon-reload
systemctl start tongpin-forest
healthy=0
for attempt in {1..10}; do
  if curl --max-time 3 -fsS -H 'Host: yeluzi19.top' http://127.0.0.1:4180/healthz | grep -q '2.3.0'; then healthy=1; break; fi
  sleep 1
done
test "$healthy" = 1
trap - EXIT
printf 'Monthly forest 2.3.0 is healthy. Backup: %s\n' "$backup"
