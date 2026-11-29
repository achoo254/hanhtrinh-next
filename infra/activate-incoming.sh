#!/bin/bash
# Activates a Hành Trình release uploaded to /var/www/hanhtrinh/ci-incoming/<release-id> (by CI as `hanhtrinh-deploy`,
# or by infra/deploy.sh release). Installed as root at /usr/local/sbin/hanhtrinh-activate-incoming; `hanhtrinh-deploy`
# may run only this command through sudo (infra/setup-deploy-user.sh).
#   hanhtrinh-activate-incoming <release-id>
# One activation at a time (flock). The upload moves to a root-owned directory, is rejected if it holds links or
# special files or misses a bundle, gets `pnpm install --prod` for the server (run as the app user, never as root),
# then replaces app/ (the previous one kept as app.prev). hanhtrinh-server restarts (running the database migrations)
# and must answer /healthz within 20 s, otherwise app.prev comes back and the script exits 1.
# The release never changes the host: systemd units, the nginx site and this script itself are installed only by
# `infra/deploy.sh setup` from an admin machine. A release whose units or nginx site differ from the installed ones
# gets a warning, and its code is activated anyway.
set -euo pipefail
ROOT=/var/www/hanhtrinh
PORT=4880
PNPM="npx --yes pnpm@11.9.0"
ID="${1:?usage: hanhtrinh-activate-incoming <release-id>}"
[[ "$ID" =~ ^[0-9]{8}-[0-9]{6}-[0-9a-f]{12}$ ]] || { echo "bad release id" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }

# One activation at a time: a CI deploy and a manual release from a dev machine may meet.
exec 9>/run/hanhtrinh-activate.lock
flock -w 600 9 || { echo "another activation still holds /run/hanhtrinh-activate.lock" >&2; exit 1; }

[ -s /etc/hanhtrinh/production.env ] || { echo "no /etc/hanhtrinh/production.env: run setup and write it first" >&2; exit 1; }
SRC="$ROOT/ci-incoming/$ID"
NEW="$ROOT/incoming"
[ -d "$SRC" ] && [ ! -L "$SRC" ] || { echo "incoming release $ID missing" >&2; exit 2; }

rm -rf "$NEW"
mv "$SRC" "$NEW"
chown -R root:root "$NEW"
reject() {
	rm -rf "$NEW"
	echo "incoming release $ID $1" >&2
	exit 2
}
[ -z "$(find "$NEW" ! -type f ! -type d -print -quit)" ] || reject "has links or special files"
for f in pnpm-lock.yaml apps/server/dist/server.mjs apps/web/dist/index.html packages/db/drizzle/meta/_journal.json infra/backup-hanhtrinh-db.sh; do
	[ -f "$NEW/$f" ] || reject "has no $f"
done
printf '%s\n' "$ID" >"$NEW/apps/web/dist/RELEASE"

export PATH=/opt/node22/bin:$PATH
# Install scripts of the dependencies run as the app user, which runs this code anyway, in a throwaway home.
chown -R hanhtrinh:hanhtrinh "$NEW"
INSTALL_HOME="$(mktemp -d)"
chown hanhtrinh:hanhtrinh "$INSTALL_HOME"
runuser -u hanhtrinh -- env HOME="$INSTALL_HOME" npm_config_cache="$INSTALL_HOME/npm" PATH="$PATH" 	sh -c "cd '$NEW' && $PNPM install --prod --frozen-lockfile --filter '@hanhtrinh/server...' --reporter=silent"
rm -rf "$INSTALL_HOME"
# Readable by the app user and by nginx (in group hanhtrinh, from setup), by nobody else.
chown -R root:hanhtrinh "$NEW" && chmod -R g+rX,o-rwx "$NEW"
cd "$ROOT"
rm -rf app.prev
if [ -d app ]; then mv app app.prev; fi
mv incoming app

# The backups directory (the timer's dumps) belongs to the app user and nobody else.
install -d -m 700 -o hanhtrinh -g hanhtrinh "$ROOT/backups"

# Host files come only from `infra/deploy.sh setup`: here they are compared, never installed.
host_drift=0
for unit in app/infra/systemd/*; do
	cmp -s "$unit" "/etc/systemd/system/$(basename "$unit")" || { echo "warning: $(basename "$unit") differs from the installed unit" >&2; host_drift=1; }
done
cmp -s app/infra/nginx/hanhtrinh.hoandat.com.conf /etc/nginx/conf.d/hanhtrinh.hoandat.com.conf ||
	{ echo "warning: the nginx site differs from the installed one" >&2; host_drift=1; }
if [ "$host_drift" = 1 ]; then echo "warning: run infra/deploy.sh setup from an admin machine to install them" >&2; fi
systemctl enable --now hanhtrinh-db-backup.timer >/dev/null

healthy() {
	for _ in $(seq 1 20); do
		curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null && return 0
		sleep 1
	done
	return 1
}
systemctl enable hanhtrinh-server >/dev/null
systemctl restart hanhtrinh-server
if ! healthy; then
	journalctl -u hanhtrinh-server -n 40 --no-pager || true
	if [ -d app.prev ]; then
		echo "healthz failed: switching back to the previous release" >&2
		rm -rf app.failed && mv app app.failed && mv app.prev app
		systemctl restart hanhtrinh-server
		if healthy; then echo "previous release is back and healthy" >&2; else echo "previous release is not healthy either" >&2; fi
	fi
	exit 1
fi
echo "healthz ok: hanhtrinh.hoandat.com now serves $ID"
