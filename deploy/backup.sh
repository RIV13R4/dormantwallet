#!/bin/bash
# Daily copy of the database. Keeps the last 7. Restore: see README.
set -euo pipefail
. "$HOME/dormantwallet-data/app.env"
dir="$HOME/dormantwallet-data/backups"
file="$dir/dormantwallet-$(date +%Y%m%d-%H%M).dump"
umask 077
pg_dump -Fc "${DATABASE_URL%%\?*}" -f "$file.part"
pg_restore -l "$file.part" >/dev/null
mv "$file.part" "$file"
ls -1t "$dir"/dormantwallet-*.dump | tail -n +8 | xargs -r rm --
