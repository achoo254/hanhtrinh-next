#!/bin/bash
# Activates a Hành Trình release uploaded to /var/www/hanhtrinh/ci-incoming/<release-id> (by CI as `hanhtrinh-deploy`,
# or by infra/deploy.sh release). Installed as root at /usr/local/sbin/hanhtrinh-activate-incoming; `hanhtrinh-deploy`
# may run only this command through sudo (infra/setup-deploy-user.sh).
#   hanhtrinh-activate-incoming <release-id>
# One activation at a time (flock). Root never works on a tree another user can still reach: the upload is read as
# `hanhtrinh-deploy` and copied into a fresh directory only root can enter, then rejected if it holds links or special
# files or misses a bundle. `pnpm install --prod` for the server runs as the app user in a scratch copy (a systemd
# unit that ends with every process it started), and the result is copied back the same way. The final tree belongs
# to root (group hanhtrinh, nothing writable but by root) and replaces app/ (the previous one kept as app.prev).
# hanhtrinh-server restarts (running the database migrations) and must answer /healthz within 20 s from its own
# process, otherwise app.prev comes back and the script exits 1.
# The release never changes the host: systemd units, the nginx site and this script itself are installed only by
# `infra/deploy.sh setup` from an admin machine. A release whose units or nginx site differ from the installed ones
# gets a warning, and its code is activated anyway.
# infra/activate-incoming.test.sh sources this file for its copy and check functions.
set -euo pipefail
ROOT=/var/www/hanhtrinh
PORT=4880
APP_USER=hanhtrinh
DEPLOY_USER=hanhtrinh-deploy
PNPM=(/opt/node22/bin/npx --yes pnpm@11.9.0)
REQUIRED=(pnpm-lock.yaml apps/server/dist/server.mjs apps/web/dist/index.html packages/db/drizzle/meta/_journal.json
	infra/backup-hanhtrinh-db.sh)
# Who must own every file of the final tree (the test runs unprivileged).
TREE_OWNER=root

# Copies <src> into the empty directory <dest>, reading as <user>: a link in <src> can only reach what that user reads
# anyway, and nobody but root can enter <dest>. GNU tar refuses members with `..`, strips leading `/` and defers links
# that point out of the tree, so no member is written through a link; the umask leaves nothing open until
# set_final_modes. The lock (fd 9) is not handed to the other user.
copy_as() {
	local user="$1" src="$2" dest="$3"
	runuser -u "$user" -- tar -C "$src" -cf - . 9>&- |
		(umask 077 && tar -C "$dest" -xf - --no-same-owner --no-same-permissions --no-overwrite-dir)
}

# An upload holds regular files and directories only.
check_upload() {
	local found
	found="$(find "$1" ! -type f ! -type d -print -quit)" || return 1
	[ -z "$found" ] || { echo "has links or special files (${found#"$1"/})" >&2; return 1; }
}

# After the install, links are allowed under node_modules only, and each must resolve inside the tree.
check_installed() {
	local tree="$1" real found link target
	real="$(realpath -e -- "$tree")" || return 1
	found="$(find "$tree" ! -type f ! -type d ! -type l -print -quit)" || return 1
	[ -z "$found" ] || { echo "has special files (${found#"$tree"/})" >&2; return 1; }
	found="$(find "$tree" -type l ! -path '*/node_modules/*' -print -quit)" || return 1
	[ -z "$found" ] || { echo "has a link out of node_modules (${found#"$tree"/})" >&2; return 1; }
	while IFS= read -r -d '' link; do
		target="$(realpath -m -- "$link")" || { echo "has a link that does not resolve (${link#"$tree"/})" >&2; return 1; }
		case "$target" in
			"$real"/*) ;;
			*) echo "has a link out of the release (${link#"$tree"/})" >&2; return 1 ;;
		esac
	done < <(find "$tree" -type l -print0)
	# A listing cut short would leave links unchecked.
	wait "$!" || { echo "could not be listed" >&2; return 1; }
}

check_bundle() {
	local f
	for f in "${REQUIRED[@]}"; do
		[ -f "$1/$f" ] || { echo "has no $f" >&2; return 1; }
	done
}

# Readable by the app user and by nginx (in group hanhtrinh, from setup), writable by root only, by nobody else at all;
# then every file is checked, so nothing another user could still change reaches app/.
set_final_modes() {
	local tree="$1" group="$2" found
	chgrp -R -h "$group" "$tree" && chmod -R u=rwX,g=rX,o= "$tree" || return 1
	found="$(find "$tree" \( ! -user "$TREE_OWNER" -o \( ! -type l -perm /022 \) \) -print -quit)" || return 1
	[ -z "$found" ] || { echo "has a file not owned by $TREE_OWNER or writable by others (${found#"$tree"/})" >&2; return 1; }
}

# /healthz must come from the unit's own process: a leftover process holding the port would answer for a release that
# never started.
healthy() {
	local pid
	for _ in $(seq 1 20); do
		pid="$(systemctl show -p MainPID --value hanhtrinh-server)"
		if [ "${pid:-0}" -gt 0 ] && ss -Hltnp "sport = :$PORT" | grep -q "pid=$pid," &&
			curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null; then
			return 0
		fi
		sleep 1
	done
	return 1
}

main() {
	local id="${1:?usage: hanhtrinh-activate-incoming <release-id>}"
	[[ "$id" =~ ^[0-9]{8}-[0-9]{6}-[0-9a-f]{12}$ ]] || { echo "bad release id" >&2; exit 2; }
	[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
	umask 022
	cd /

	# One activation at a time: a CI deploy and a manual release from a dev machine may meet.
	exec 9>/run/hanhtrinh-activate.lock
	flock -w 600 9 || { echo "another activation still holds /run/hanhtrinh-activate.lock" >&2; exit 1; }

	[ -s /etc/hanhtrinh/production.env ] || { echo "no /etc/hanhtrinh/production.env: run setup and write it first" >&2; exit 1; }
	SRC="$ROOT/ci-incoming/$id"
	[ -d "$SRC" ] && [ ! -L "$SRC" ] || { echo "incoming release $id missing" >&2; exit 2; }
	NEW="" SCRATCH="" FINAL=""
	# Whatever happens, the upload and the work directories go (rm -rf never follows a link).
	trap 'rm -rf -- "$SRC" ${NEW:+"$NEW"} ${SCRATCH:+"$SCRATCH"} ${FINAL:+"$FINAL"}' EXIT
	reject() {
		echo "incoming release $id $1" >&2
		exit 2
	}

	NEW="$(mktemp -d "$ROOT/.activate.XXXXXXXX")"
	copy_as "$DEPLOY_USER" "$SRC" "$NEW" || reject "could not be read as $DEPLOY_USER"
	rm -rf -- "$SRC"
	check_upload "$NEW" || reject "is refused"
	check_bundle "$NEW" || reject "is incomplete"

	# Install scripts of the dependencies run as the app user, which runs this code anyway, in a scratch copy that
	# user owns, inside a directory it cannot rename (root:hanhtrinh 710). The unit takes every process with it.
	SCRATCH="$(mktemp -d "$ROOT/.install.XXXXXXXX")"
	mkdir "$SCRATCH/home" "$SCRATCH/tree"
	chown "$APP_USER:$APP_USER" "$SCRATCH/home" "$SCRATCH/tree"
	chgrp "$APP_USER" "$SCRATCH" && chmod 710 "$SCRATCH"
	tar -C "$NEW" -cf - . | runuser -u "$APP_USER" -- tar -C "$SCRATCH/tree" -xf - 9>&- ||
		reject "could not be copied for the install"
	rm -rf -- "$NEW"
	NEW=""
	systemd-run --quiet --wait --pipe --collect --uid="$APP_USER" --gid="$APP_USER" -p PrivateTmp=yes \
		--working-directory="$SCRATCH/tree" -E HOME="$SCRATCH/home" -E npm_config_cache="$SCRATCH/home/npm" \
		-E PATH=/opt/node22/bin:/usr/bin:/bin -- \
		"${PNPM[@]}" install --prod --frozen-lockfile --filter '@hanhtrinh/server...' --reporter=silent </dev/null 9>&- ||
		reject "failed pnpm install"

	FINAL="$(mktemp -d "$ROOT/.activate.XXXXXXXX")"
	copy_as "$APP_USER" "$SCRATCH/tree" "$FINAL" || reject "could not be read back as $APP_USER"
	rm -rf -- "$SCRATCH"
	SCRATCH=""
	check_installed "$FINAL" || reject "is refused after the install"
	check_bundle "$FINAL" || reject "is incomplete after the install"
	printf '%s\n' "$id" >"$FINAL/apps/web/dist/RELEASE"
	set_final_modes "$FINAL" "$APP_USER" || reject "is refused"

	cd "$ROOT"
	rm -rf app.prev
	if [ -d app ]; then mv app app.prev; fi
	mv "$FINAL" app
	FINAL=""

	# The backups directory (the timer's dumps) belongs to the app user and nobody else.
	install -d -m 700 -o "$APP_USER" -g "$APP_USER" "$ROOT/backups"

	# Host files come only from `infra/deploy.sh setup`: here they are compared, never installed.
	local host_drift=0 unit
	for unit in app/infra/systemd/*; do
		cmp -s "$unit" "/etc/systemd/system/$(basename "$unit")" || { echo "warning: $(basename "$unit") differs from the installed unit" >&2; host_drift=1; }
	done
	cmp -s app/infra/nginx/hanhtrinh.hoandat.com.conf /etc/nginx/conf.d/hanhtrinh.hoandat.com.conf ||
		{ echo "warning: the nginx site differs from the installed one" >&2; host_drift=1; }
	if [ "$host_drift" = 1 ]; then echo "warning: run infra/deploy.sh setup from an admin machine to install them" >&2; fi
	systemctl enable --now hanhtrinh-db-backup.timer >/dev/null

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
	echo "healthz ok: hanhtrinh.hoandat.com now serves $id"
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
	main "$@"
fi
