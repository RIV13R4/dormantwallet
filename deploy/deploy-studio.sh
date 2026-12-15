#!/bin/bash
# Publishes DormantWallet on studio (https://192.168.1.166:3450). Everything must be committed.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo "There are uncommitted changes"; exit 1; }
git archive --format=tar HEAD | ssh studio 'set -e; rm -rf ~/dormantwallet.new; mkdir ~/dormantwallet.new; tar x -C ~/dormantwallet.new; [ -d ~/dormantwallet/node_modules ] && cp -a ~/dormantwallet/node_modules ~/dormantwallet.new/ || true'
ssh studio bash -s <<'R'
set -euo pipefail
cd ~/dormantwallet.new
npm ci --no-audit --no-fund --loglevel=error
set -a; . ~/dormantwallet-data/app.env; set +a
npx prisma generate >/dev/null
units="dormantwallet-worker dormantwallet-app dormantwallet-proxy"
npx tsx scripts/build-recovery.ts
npx next build
sudo systemctl stop dormantwallet-worker 2>/dev/null || true
# Whatever goes wrong from here, the workers are not left stopped.
trap 'sudo systemctl start dormantwallet-worker' ERR
npx prisma migrate deploy
npx tsx scripts/seed.ts
cd ~
rm -rf dormantwallet.old; [ -d dormantwallet ] && mv dormantwallet dormantwallet.old; mv dormantwallet.new dormantwallet
for u in $units; do sudo cp dormantwallet/deploy/$u.service /etc/systemd/system/; done
sudo systemctl daemon-reload
sudo systemctl enable $units >/dev/null 2>&1
sudo systemctl restart $units
for i in $(seq 30); do curl -fsS -o /dev/null http://127.0.0.1:3050/login && { echo "DormantWallet is running"; exit 0; }; sleep 1; done
echo "No answer"; exit 1
R
