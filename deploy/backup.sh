#!/bin/bash
# Daily copy of the database. Keeps the last 7. Restore: deploy/restore.sh, see docs/operations.md.
set -euo pipefail
. "$HOME/dormantwallet-data/app.env"
dir="$HOME/dormantwallet-data/backups"
file="$dir/dormantwallet-$(date +%Y%m%d-%H%M).dump"
url="${DATABASE_URL%%\?*}"
umask 077
pg_dump -Fc "$url" -f "$file.part"
pg_restore -l "$file.part" >/dev/null
mv "$file.part" "$file"
# For Settings, Queues and health. The copy is already good, so a failure here only means that the page shows an old date.
psql "$url" -qX -v ON_ERROR_STOP=1 -v file="$(basename "$file")" -v bytes="$(stat -c %s "$file")" <<'SQL' || echo "The date of the copy could not be noted" >&2
INSERT INTO "Setting" ("key", "value") VALUES ('backup:last', jsonb_build_object('at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'file', :'file', 'bytes', :bytes))
ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value";
SQL
ls -1t "$dir"/dormantwallet-*.dump | tail -n +8 | xargs -r rm --
