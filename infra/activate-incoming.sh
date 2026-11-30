#!/bin/bash
# Activates a Hành Trình release uploaded to /var/www/hanhtrinh/ci-incoming/<release-id> (by CI as `hanhtrinh-deploy`,
# or by infra/deploy.sh release). Installed as root at /usr/local/sbin/hanhtrinh-activate-incoming; `hanhtrinh-deploy`
# may run only this command through sudo (infra/setup-deploy-user.sh).
#   hanhtrinh-activate-incoming <release-id>
# One activation at a time (flock). Root never works on a tree another user can still reach: the upload is read as
# `hanhtrinh-deploy` and copied into a fresh directory only root can enter, then rejected if it holds links, hard
# links, special files or node_modules, or misses a bundle. `pnpm install --prod` for the server runs as the app user
# in a scratch copy (a systemd unit with a time limit that ends with every process it started); its result is copied
# back the same way, and only the node_modules directories next to a package.json of the upload are taken from it,
# so the install cannot change any other file of the release. The final tree belongs to root (group hanhtrinh,
# nothing writable but by root, no set-id bit) and replaces app/ (the previous one kept as app.prev).
# hanhtrinh-server restarts (running the database migrations) and must answer /healthz within 20 s from its own
# process. If anything fails after app/ was replaced, app.prev comes back as app/ and the script exits non-zero.
# The release never changes the host: systemd units, the nginx site and this script itself are installed only by
# `infra/deploy.sh setup` from an admin machine. A release whose units or nginx site differ from the installed ones
# gets a warning, and its code is activated anyway.
# infra/activate-incoming.test.sh sources this file for its copy and check functions. GNU tools (tar, head, find,
# realpath, timeout) are assumed, as on the server.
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
# A copy larger than MAX_TAR_BYTES is refused (a release with its node_modules is far smaller); a copy taking longer
# than COPY_TIMEOUT seconds, or the install longer than INSTALL_TIMEOUT, is stopped.
MAX_TAR_BYTES=$((2 * 1024 * 1024 * 1024))
COPY_TIMEOUT=600
INSTALL_TIMEOUT=900

# Passes stdin through, failing once more than <bytes> came: GNU head reads no further than it writes, so whatever
# is left on stdin afterwards is the excess.
capped() {
	head -c "$1" || return 1
	[ "$(head -c 1 | wc -c)" -eq 0 ] || { echo "stream larger than $1 bytes" >&2; return 1; }
}

# Copies <src> into the empty directory <dest>, reading as <user>: a link in <src> can only reach what that user reads
# anyway, and nobody but root can enter <dest>. Hard links are archived as plain files, so a tree copied this way
# legitimately has none. GNU tar refuses members with `..`, strips leading `/` and creates a link whose target leaves
# the tree only after the other members (a placeholder until then), but a crafted archive can still make a hard link
# to a file outside the tree through such a link. So every received tree is checked for links and hard links
# (check_upload, check_installed) before anything changes a mode, reads a file or moves a directory in it, and is
# only ever removed (rm -rf unlinks, it never follows a link) when refused. The umask leaves nothing open until
# set_final_modes. Both ends have a time limit and the stream a size limit. The lock (fd 9) is not handed to the other
# user.
copy_as() {
	local user="$1" src="$2" dest="$3"
	runuser -u "$user" -- timeout -k 10 "$COPY_TIMEOUT" tar -C "$src" --hard-dereference -cf - . 9>&- |
		capped "$MAX_TAR_BYTES" |
		(umask 077 && timeout -k 10 "$COPY_TIMEOUT" tar -C "$dest" -xf - --no-same-owner --no-same-permissions \
			--no-overwrite-dir)
}

# An upload holds directories and regular files with a single name only, and no node_modules (the server installs
# them).
check_upload() {
	local found
	found="$(find "$1" ! -type f ! -type d -print -quit)" || return 1
	[ -z "$found" ] || { echo "has links or special files (${found#"$1"/})" >&2; return 1; }
	found="$(find "$1" -type f -links +1 -print -quit)" || return 1
	[ -z "$found" ] || { echo "has hard links (${found#"$1"/})" >&2; return 1; }
	found="$(find "$1" -name node_modules -print -quit)" || return 1
	[ -z "$found" ] || { echo "ships node_modules (${found#"$1"/})" >&2; return 1; }
}

# After the install, links are allowed under node_modules only, and each must resolve inside the tree; nothing but a
# directory has more than one name. A path that cannot be resolved refuses the tree.
check_installed() {
	local tree="$1" real found link target
	real="$(realpath -e -- "$tree")" || { echo "cannot be resolved" >&2; return 1; }
	found="$(find "$tree" ! -type f ! -type d ! -type l -print -quit)" || return 1
	[ -z "$found" ] || { echo "has special files (${found#"$tree"/})" >&2; return 1; }
	found="$(find "$tree" ! -type d -links +1 -print -quit)" || return 1
	[ -z "$found" ] || { echo "has hard links (${found#"$tree"/})" >&2; return 1; }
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

# Moves into <tree> the node_modules directory the install left next to each package.json of <tree>, taken from
# <installed>, which already passed check_installed (so no path component outside node_modules is a link). Nothing
# else of <installed> reaches <tree>.
take_node_modules() {
	local installed="$1" tree="$2" manifest dir from
	while IFS= read -r -d '' manifest; do
		dir="$(dirname -- "$manifest")"
		from="$installed${dir#"$tree"}/node_modules"
		if [ -L "$from" ]; then
			echo "returned a link as node_modules (${from#"$installed"/})" >&2
			return 1
		fi
		[ -e "$from" ] || continue
		[ -d "$from" ] || { echo "returned a node_modules that is not a directory (${from#"$installed"/})" >&2; return 1; }
		mv -T -- "$from" "$dir/node_modules" || return 1
	done < <(find "$tree" -name package.json -type f -print0)
	wait "$!" || { echo "could not be listed" >&2; return 1; }
}

check_bundle() {
	local f
	for f in "${REQUIRED[@]}"; do
		[ -f "$1/$f" ] || { echo "has no $f" >&2; return 1; }
	done
}

# The last check before a tree becomes app/: every file owned by TREE_OWNER, none writable by group or others, none
# with a set-user-ID or set-group-ID bit.
check_final() {
	local tree="$1" found
	found="$(find "$tree" \( ! -user "$TREE_OWNER" -o \( ! -type l -perm /6022 \) \) -print -quit)" || return 1
	[ -z "$found" ] || {
		echo "has a file not owned by $TREE_OWNER, writable by others or with a set-id bit (${found#"$tree"/})" >&2
		return 1
	}
}

# Readable by the app user and by nginx (in group hanhtrinh, from setup), writable by root only, by nobody else at all,
# no set-id or sticky bit; then every file is checked, so nothing another user could still change reaches app/.
set_final_modes() {
	local tree="$1" group="$2"
	chgrp -R -h "$group" "$tree" && chmod -R u=rwX,g=rX,o=,a-st "$tree" || return 1
	check_final "$tree"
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

# Puts app.prev back as app/ and restarts the server on it. A first release has no app.prev to go back to.
roll_back() {
	cd "$ROOT" || return 1
	if [ ! -d app.prev ]; then
		echo "no previous release to switch back to" >&2
		return 1
	fi
	echo "switching back to the previous release" >&2
	rm -rf app.failed
	if [ -d app ]; then mv -T app app.failed || return 1; fi
	mv -T app.prev app || return 1
	systemctl restart hanhtrinh-server
	if healthy; then echo "previous release is back and healthy" >&2; else echo "previous release is not healthy either" >&2; fi
}

# Runs on every exit once the upload is known: an activation that stops after app/ was replaced (a failed step, the
# health check, a signal) goes back to the previous release, and the upload and the work directories go.
SRC="" NEW="" SCRATCH="" INSTALLED="" SWITCHED=0
finish() {
	local status=$?
	set +e
	if [ "$SWITCHED" = 1 ]; then
		[ "$status" -ne 0 ] || status=1
		roll_back
	fi
	rm -rf -- ${SRC:+"$SRC"} ${NEW:+"$NEW"} ${SCRATCH:+"$SCRATCH"} ${INSTALLED:+"$INSTALLED"}
	exit "$status"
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

	# The app root is root's own: nobody else may rename or replace what root moves around in it.
	[ -d "$ROOT" ] && [ ! -L "$ROOT" ] || { echo "no $ROOT: run infra/deploy.sh setup first" >&2; exit 1; }
	chown root:root "$ROOT" && chmod 751 "$ROOT"
	[ -s /etc/hanhtrinh/production.env ] || { echo "no /etc/hanhtrinh/production.env: run setup and write it first" >&2; exit 1; }
	local src="$ROOT/ci-incoming/$id"
	[ -d "$src" ] && [ ! -L "$src" ] || { echo "incoming release $id missing" >&2; exit 2; }
	SRC="$src"
	trap finish EXIT
	trap 'exit 129' HUP
	trap 'exit 130' INT
	trap 'exit 143' TERM
	reject() {
		echo "incoming release $id $1" >&2
		exit 2
	}

	NEW="$(mktemp -d "$ROOT/.activate.XXXXXXXX")"
	copy_as "$DEPLOY_USER" "$SRC" "$NEW" || reject "could not be read as $DEPLOY_USER"
	rm -rf -- "$SRC"
	SRC=""
	check_upload "$NEW" || reject "is refused"
	check_bundle "$NEW" || reject "is incomplete"

	# Install scripts of the dependencies run as the app user, which runs this code anyway, in a scratch copy that
	# user owns, inside a directory it cannot rename (root:hanhtrinh 710). The unit takes every process with it and
	# is stopped after INSTALL_TIMEOUT seconds. NEW stays out of that user's reach meanwhile.
	SCRATCH="$(mktemp -d "$ROOT/.install.XXXXXXXX")"
	mkdir "$SCRATCH/home" "$SCRATCH/tree"
	chown "$APP_USER:$APP_USER" "$SCRATCH/home" "$SCRATCH/tree"
	chgrp "$APP_USER" "$SCRATCH" && chmod 710 "$SCRATCH"
	tar -C "$NEW" -cf - . |
		runuser -u "$APP_USER" -- timeout -k 10 "$COPY_TIMEOUT" tar -C "$SCRATCH/tree" -xf - 9>&- ||
		reject "could not be copied for the install"
	systemd-run --quiet --wait --pipe --collect --uid="$APP_USER" --gid="$APP_USER" -p PrivateTmp=yes \
		-p RuntimeMaxSec="$INSTALL_TIMEOUT" \
		--working-directory="$SCRATCH/tree" -E HOME="$SCRATCH/home" -E npm_config_cache="$SCRATCH/home/npm" \
		-E PATH=/opt/node22/bin:/usr/bin:/bin -- \
		"${PNPM[@]}" install --prod --frozen-lockfile --filter '@hanhtrinh/server...' --reporter=silent </dev/null 9>&- ||
		reject "failed pnpm install"

	# The install comes back whole into a root-only directory, is checked there and gives only its node_modules.
	INSTALLED="$(mktemp -d "$ROOT/.installed.XXXXXXXX")"
	copy_as "$APP_USER" "$SCRATCH/tree" "$INSTALLED" || reject "could not be read back as $APP_USER"
	rm -rf -- "$SCRATCH"
	SCRATCH=""
	check_installed "$INSTALLED" || reject "is refused after the install"
	take_node_modules "$INSTALLED" "$NEW" || reject "is refused after the install"
	rm -rf -- "$INSTALLED"
	INSTALLED=""
	check_installed "$NEW" || reject "is refused with its node_modules"
	check_bundle "$NEW" || reject "is incomplete after the install"
	printf '%s\n' "$id" >"$NEW/apps/web/dist/RELEASE"
	set_final_modes "$NEW" "$APP_USER" || reject "is refused"

	# From here on, any failure or signal puts app.prev back (finish).
	cd "$ROOT"
	rm -rf app.prev
	SWITCHED=1
	if [ -d app ]; then mv -T app app.prev; fi
	mv -T "$NEW" app
	NEW=""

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
		echo "healthz failed" >&2
		exit 1
	fi
	SWITCHED=0
	echo "healthz ok: hanhtrinh.hoandat.com now serves $id"
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
	main "$@"
fi
