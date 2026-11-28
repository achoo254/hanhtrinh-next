#!/bin/bash
# Sourced by the other scripts: exports PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE parsed from DATABASE_URL in
# /etc/hanhtrinh/production.env, so psql and pg_dump never receive the password in argv. The URL is the usual
# Postgres connection URI (scheme, user and password before the @, host with an optional port, then the database
# name and optional query); percent-escapes in the user and password are decoded.
ENV_FILE=/etc/hanhtrinh/production.env
url="$(grep -m1 '^DATABASE_URL=' "$ENV_FILE" | cut -d= -f2- | tr -d '\r')"
[ -n "$url" ] || { echo "pg-env: DATABASE_URL missing in $ENV_FILE" >&2; exit 1; }
url="${url%\"}"
url="${url#\"}"
pg_unescape() { printf '%b' "${1//%/\\x}"; }
rest="${url#*://}"
creds="${rest%%@*}"
hostpart="${rest#*@}"
PGUSER="$(pg_unescape "${creds%%:*}")"
PGPASSWORD="$(pg_unescape "${creds#*:}")"
hostport="${hostpart%%/*}"
export PGHOST="${hostport%%:*}"
if [ "$hostport" = "$PGHOST" ]; then export PGPORT=5432; else export PGPORT="${hostport##*:}"; fi
db="${hostpart#*/}"
export PGUSER PGPASSWORD PGDATABASE="${db%%\?*}"
unset url rest creds hostpart hostport db
