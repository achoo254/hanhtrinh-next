#!/bin/bash
# Dumps the hanhtrinh database to /var/www/hanhtrinh/backups/hanhtrinh-<UTC time>.dump (custom format, restorable with
# pg_restore) and keeps the newest 14. Runs as `hanhtrinh` from hanhtrinh-db-backup.timer at 02:55 Vietnam time.
# The connection comes from /etc/hanhtrinh/production.env through PG* variables, never argv. Money fields stay
# ciphertext in the dump: they are encrypted by the server before they are stored.
set -euo pipefail
DIR=/var/www/hanhtrinh/backups
KEEP=14
umask 027
# shellcheck source=/dev/null
. "$(dirname "$0")/pg-env.sh"
name="hanhtrinh-$(date -u +%Y%m%d-%H%M%S).dump"
pg_dump --format=custom --no-owner --file "$DIR/$name.tmp"
mv "$DIR/$name.tmp" "$DIR/$name"
chmod 640 "$DIR/$name"
# shellcheck disable=SC2012
ls -1t "$DIR"/hanhtrinh-*.dump 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f
echo "$(date -Is) backup $name ok"
