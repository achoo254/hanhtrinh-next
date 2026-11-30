#!/bin/bash
# Dumps the hanhtrinh database to /var/www/hanhtrinh/backups/hanhtrinh-<UTC time>.dump (custom format, restorable with
# pg_restore). Keeps at most the newest 14 and never one older than 14 days (the privacy page promises it), and the
# age cleanup runs even when pg_dump fails. Runs as `hanhtrinh` from hanhtrinh-db-backup.timer at 02:55 Vietnam time.
# The connection comes from /etc/hanhtrinh/production.env through PG* variables, never argv. Amounts,
# journal text and salary notes are ciphertext in the dump because the server encrypts them before storing.
set -euo pipefail
DIR=/var/www/hanhtrinh/backups
KEEP=14
umask 027
# shellcheck source=/dev/null
. "$(dirname "$0")/pg-env.sh"
prune() {
	find "$DIR" -maxdepth 1 -name 'hanhtrinh-*.dump*' -mtime +13 -delete
	# shellcheck disable=SC2012
	ls -1t "$DIR"/hanhtrinh-*.dump 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f
}
name="hanhtrinh-$(date -u +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$DIR/$name.tmp"; prune' EXIT
pg_dump --format=custom --no-owner --file "$DIR/$name.tmp"
mv "$DIR/$name.tmp" "$DIR/$name"
chmod 640 "$DIR/$name"
echo "$(date -Is) backup $name ok"
