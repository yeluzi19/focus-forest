#!/usr/bin/env bash
set -euo pipefail
new_dir=/opt/tongpin-forest-2.2.0
node=/opt/tongpin-node24/bin/node
data=/var/lib/tongpin-forest/forest.sqlite
test "$(id -u)" = 0
test "$(pwd -P)" = "$new_dir"
test -x "$node"
test -f "$data"
test -f dist/worker.mjs
test "$(systemctl show tongpin-forest -p WorkingDirectory --value)" = /opt/tongpin-forest-2.1.0
"$node" scripts/test-plant-upgrade.mjs
install -d -m 700 /var/backups/tongpin-forest
backup=/var/backups/tongpin-forest/pre-2.2.0-$(date +%Y%m%d-%H%M%S).sqlite
systemctl stop tongpin-forest
trap 'systemctl start tongpin-forest' EXIT
DATA_FILE="$data" "$node" server/backup.mjs "$backup"
install -d /etc/systemd/system/tongpin-forest.service.d
test ! -e /etc/systemd/system/tongpin-forest.service.d/plant-collection.conf
printf '[Service]\nWorkingDirectory=/opt/tongpin-forest-2.2.0\n' > /etc/systemd/system/tongpin-forest.service.d/plant-collection.conf
systemctl daemon-reload
systemctl start tongpin-forest
trap - EXIT
sleep 2
curl --max-time 15 -fsS -H 'Host: yeluzi19.top' http://127.0.0.1:4180/healthz
printf '\nBackup saved: %s\n' "$backup"
printf 'Open https://yeluzi19.top and refresh to load the plant collection.\n'
