#!/bin/bash
# Publishes DormantWallet on studio (https://192.168.1.166:3450). Everything must be committed.
# SKIP_WEB=1 deploys only the workers.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo "There are uncommitted changes"; exit 1; }
git archive --format=tar HEAD | ssh studio 'set -e; rm -rf ~/dormantwallet.new; mkdir ~/dormantwallet.new; tar x -C ~/dormantwallet.new; [ -d ~/dormantwallet/node_modules ] && cp -a ~/dormantwallet/node_modules ~/dormantwallet.new/ || true'
ssh studio "SKIP_WEB=${SKIP_WEB:-} bash -s" <<'R'
set -euo pipefail
cd ~/dormantwallet.new
npm ci --no-audit --no-fund --loglevel=error
set -a; . ~/dormantwallet-data/app.env; set +a
npx prisma generate >/dev/null
units="dormantwallet-worker"
[ -n "$SKIP_WEB" ] || { npx next build; units="dormantwallet-worker dormantwallet-app dormantwallet-proxy"; }
sudo systemctl stop dormantwallet-worker 2>/dev/null || true
npx prisma migrate deploy | grep -v -i update | tail -2
npx tsx scripts/seed.ts
cd ~
rm -rf dormantwallet.old; [ -d dormantwallet ] && mv dormantwallet dormantwallet.old; mv dormantwallet.new dormantwallet
for u in $units; do sudo cp dormantwallet/deploy/$u.service /etc/systemd/system/; done
sudo systemctl daemon-reload
sudo systemctl enable $units >/dev/null 2>&1
sudo systemctl restart $units
[ -n "$SKIP_WEB" ] && { echo "workers running"; exit 0; }
for i in $(seq 30); do curl -fsS -o /dev/null http://127.0.0.1:3050/login && { echo "DormantWallet is running"; exit 0; }; sleep 1; done
echo "No answer"; exit 1
R
