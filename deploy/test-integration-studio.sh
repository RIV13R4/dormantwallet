#!/bin/bash
# Runs all tests on studio against the database dormantwallet_test. Never touches the real one.
set -euo pipefail
cd "$(dirname "$0")/.."
tar cz --exclude=node_modules --exclude=.next --exclude=.git . | ssh studio 'mkdir -p ~/dormantwallet-ci && cd ~/dormantwallet-ci && find . -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} + && tar xz'
ssh studio 'bash -s' <<'R'
set -euo pipefail
cd ~/dormantwallet-ci
npm ci --no-audit --no-fund --loglevel=error
set -a; . ~/dormantwallet-data/app.env; set +a
export DATABASE_URL="$TEST_DATABASE_URL" LOG_LEVEL=fatal
npx prisma generate >/dev/null
npx prisma migrate deploy | tail -2
npx vitest run
R
