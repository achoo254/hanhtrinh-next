#!/usr/bin/env bash
# Sets up and (break-glass only) deploys Hành Trình on the shared server (.65). Run from a dev machine at any path
# inside the repo.
#
#   SSH_TARGET=<user>@<SERVER_65_IP> SSH_OPTS="-p <SSH_PORT> -i <key>" bash infra/deploy.sh setup
#   SSH_TARGET=... SSH_OPTS=... bash infra/deploy.sh release
#
# setup    one-time and idempotent: system user `hanhtrinh` (nginx joins its group to read the web build),
#          /var/www/hanhtrinh (751) and its backups/ (700), /etc/hanhtrinh, the systemd units and the daily database
#          backup timer, the nginx site (nginx -t first), the activation command. It writes no secret: the env file /etc/hanhtrinh/production.env comes
#          from the encrypted env volume "/Volumes/ENV-PROD/hanhtrinh-next/" (see docs/deployment-guide.md). The database, the
#          deploy user and the nginx site are separate steps of that guide.
# release  break-glass only: deploys go through .github/workflows/deploy.yml. Refuses a dirty tree or a commit not on
#          origin/main, runs the gates and the build here, packs (infra/pack-release.sh), uploads to ci-incoming/<id>
#          as `hanhtrinh-deploy` (as CI does) and runs the activation command `setup` installed (infra/activate-incoming.sh:
#          copy into a root-only directory, pnpm install --prod as the app user and take back only its node_modules,
#          switch app/, keep app.prev, /healthz, rollback). A changed activate-incoming.sh needs `setup` first.
# Units, the nginx site and the activation command reach the host only through `setup` (an admin login): a release
# uploaded by CI cannot change them.
#
# Rollback: ssh in, `cd /var/www/hanhtrinh && rm -rf app && mv app.prev app && systemctl restart hanhtrinh-server`.
# The database only ever gains migrations that keep the previous release working.
set -euo pipefail

: "${SSH_TARGET:?set SSH_TARGET to the ssh target of the server}"
read -r -a ssh_opts <<<"${SSH_OPTS:-}"
REMOTE=/var/www/hanhtrinh
PNPM="npx --yes pnpm@11.9.0"
export COPYFILE_DISABLE=1

cd "$(git rev-parse --show-toplevel)"

remote() { ssh "${ssh_opts[@]}" "$SSH_TARGET" "$@"; }

setup() {
	# A fresh directory of its own (mktemp), never a fixed /tmp path another user could create first.
	tar -czf - infra | remote "set -euo pipefail
		d=\$(mktemp -d)
		trap 'rm -rf \"\$d\"' EXIT
		tar xzf - --no-same-owner -C \"\$d\"
		id hanhtrinh >/dev/null 2>&1 || useradd --system --home-dir $REMOTE --shell /sbin/nologin hanhtrinh
		usermod -aG hanhtrinh nginx
		mkdir -p $REMOTE /etc/hanhtrinh
		chown root:root $REMOTE && chmod 751 $REMOTE
		install -d -m 700 -o hanhtrinh -g hanhtrinh $REMOTE/backups
		chmod 750 /etc/hanhtrinh && chown root:hanhtrinh /etc/hanhtrinh
		install -m 644 \$d/infra/systemd/* /etc/systemd/system/
		install -m 755 -o root -g root \$d/infra/activate-incoming.sh /usr/local/sbin/hanhtrinh-activate-incoming
		systemctl daemon-reload
		systemctl enable hanhtrinh-db-backup.timer
		conf=/etc/nginx/conf.d/hanhtrinh.hoandat.com.conf
		if ! cmp -s \$d/infra/nginx/hanhtrinh.hoandat.com.conf \$conf; then
			[ -f \$conf ] && cp \$conf \$conf.prev
			install -m 644 \$d/infra/nginx/hanhtrinh.hoandat.com.conf \$conf
			if nginx -t; then systemctl reload nginx && rm -f \$conf.prev && echo 'nginx site installed'
			else if [ -f \$conf.prev ]; then mv \$conf.prev \$conf; else rm -f \$conf; fi; echo 'nginx -t failed: site restored' >&2; exit 1; fi
		fi
		[ -s /etc/hanhtrinh/production.env ] || echo 'next: write /etc/hanhtrinh/production.env (docs/deployment-guide.md), then release'
		echo setup done"
}

release() {
	echo "== guards"
	# The release must be exactly a commit that is already on origin/main.
	if [ -n "$(git status --porcelain)" ]; then
		echo "working tree is not clean: commit or stash first (git status)" >&2
		exit 1
	fi
	git fetch --quiet origin main
	if ! git merge-base --is-ancestor HEAD origin/main; then
		echo "HEAD $(git rev-parse --short HEAD) is not on origin/main: push it first" >&2
		exit 1
	fi

	echo "== gates and build"
	$PNPM install --frozen-lockfile
	$PNPM lint
	$PNPM typecheck
	$PNPM test
	$PNPM build

	local id work
	id="$(date -u +%Y%m%d-%H%M%S)-$(git rev-parse --short=12 HEAD)"
	work="$(mktemp -d)"
	# Expanded now on purpose: $work is local to release().
	# shellcheck disable=SC2064
	trap "rm -rf '$work'" EXIT
	bash infra/pack-release.sh "$work/release"

	echo "== upload $id"
	# Uploaded as the deploy user, like CI. The activation command is never installed from an upload: only `setup` does.
	tar -czf - -C "$work/release" . |
		remote "set -euo pipefail; cd /
			runuser -u hanhtrinh-deploy -- mkdir $REMOTE/ci-incoming/$id
			runuser -u hanhtrinh-deploy -- tar xzf - -C $REMOTE/ci-incoming/$id"

	echo "== activate (the same step CI runs; it waits for any other activation)"
	remote "/usr/local/sbin/hanhtrinh-activate-incoming $id" </dev/null
}

case "${1:-release}" in
	setup) setup ;;
	release) release ;;
	*) echo "usage: $0 setup|release" >&2; exit 2 ;;
esac
