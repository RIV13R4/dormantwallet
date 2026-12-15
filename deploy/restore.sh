#!/bin/bash
# Replaces the whole database with a copy made by backup.sh. Run it on the server, by hand.
#   bash deploy/restore.sh <file.dump> [--stop-services]
# Everything happens in one transaction: if any part fails, the database stays as it was.
set -euo pipefail
die() { echo "$*" >&2; exit 1; }
file="" stop=""
for a in "$@"; do case "$a" in --stop-services) stop=1 ;; -*) die "Unknown option: $a" ;; *) [ -z "$file" ] || die "Only one file"; file="$a" ;; esac; done
[ -n "$file" ] || die "Usage: bash deploy/restore.sh <file.dump> [--stop-services]"
[ -f "$file" ] || die "There is no file $file"
file="$(realpath "$file")"
cd "$(dirname "$0")/.."
set -a; . "$HOME/dormantwallet-data/app.env"; set +a
url="${DATABASE_URL%%\?*}"
name="${url##*/}"
[ -n "$name" ] || die "DATABASE_URL has no database name"
list="$(pg_restore -l "$file")" || die "That file is not a readable copy"
for t in Wallet BlockchainBlock _prisma_migrations; do grep -q "TABLE DATA public $t " <<<"$list" || die "That file does not contain the table $t: it is not a complete copy of DormantWallet"; done

running=()
for u in dormantwallet-worker dormantwallet-app; do if systemctl is-active --quiet "$u"; then running+=("$u"); fi; done
if [ ${#running[@]} -gt 0 ] && [ -z "$stop" ]; then die "Still running: ${running[*]}. Stop them, or add --stop-services to stop them now and start them again at the end."; fi

echo "Database to replace: $name"
psql "$url" -qXAt -c "SELECT 'It holds ' || count(*) || ' wallets and takes ' || pg_size_pretty(pg_database_size(current_database())) FROM \"Wallet\"" 2>/dev/null || echo "It has no wallets table"
echo "Copy to restore:     $file ($(stat -c '%y' "$file" | cut -c1-16))"
echo "Everything stored after that copy will be lost."
read -r -p "Type the name of the database to continue: " answer || true
[ "${answer:-}" = "$name" ] || die "Nothing has been changed."

finish() {
  code=$?
  if [ "$state" = untouched ]; then
    [ ${#running[@]} -eq 0 ] || sudo systemctl start "${running[@]}"
    [ $code -eq 0 ] || echo "Not restored. The database is as it was." >&2
  elif [ "$state" = restored ]; then
    echo "The copy was restored but its structure could not be updated, so the services stay stopped. The previous data is in $safe" >&2
  fi
}
state=untouched
safe=""
trap finish EXIT
[ ${#running[@]} -eq 0 ] || sudo systemctl stop "${running[@]}"
others="$(psql "$url" -qXAt -c "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'")"
[ "$others" = 0 ] || die "$others other connections are using the database. Close them first."

# Another name on purpose: the daily rotation only counts and deletes dormantwallet-*.dump.
umask 077
safe="$HOME/dormantwallet-data/backups/before-restore-$(date +%Y%m%d-%H%M%S).dump"
echo "Copying the present data to $safe"
pg_dump -Fc "$url" -f "$safe.part"
pg_restore -l "$safe.part" >/dev/null
mv "$safe.part" "$safe"

echo "Restoring"
# Tables and types are removed first, also those newer than the copy. COMMIT is only sent if the whole copy was read.
{
  cat <<'SQL'
BEGIN;
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT tablename AS n FROM pg_tables WHERE schemaname = 'public' LOOP EXECUTE format('DROP TABLE public.%I CASCADE', r.n); END LOOP;
  FOR r IN SELECT typname AS n FROM pg_type WHERE typnamespace = 'public'::regnamespace AND typtype = 'e' LOOP EXECUTE format('DROP TYPE public.%I CASCADE', r.n); END LOOP;
END $$;
SQL
  # That setting comes from newer client tools and PostgreSQL 16 does not know it.
  pg_restore --no-owner --no-privileges -f - "$file" | sed '/^SET transaction_timeout = /d' && echo 'COMMIT;'
} | psql "$url" -qX -v ON_ERROR_STOP=1 >/dev/null
state=restored
# The dates in the database are UTC. That is a property of the role, so a copy taken to another server does not bring it.
psql "$url" -qX -v ON_ERROR_STOP=1 -c "ALTER ROLE CURRENT_USER SET timezone = 'UTC'"
npx prisma migrate deploy
state=done
psql "$url" -qX -c 'ANALYZE' || echo "Statistics not updated: PostgreSQL will do it by itself"
[ ${#running[@]} -eq 0 ] || sudo systemctl start "${running[@]}"
echo "Restored. The data from before is in $safe: delete it when you no longer need it."
