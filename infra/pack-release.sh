#!/usr/bin/env bash
# Copies what a Hành Trình release needs from a built checkout into <out-dir>: the server bundle, the web build, the
# db package (its migrations, found through @hanhtrinh/db at run time) and infra/. The release keeps the workspace
# layout; the server installs node_modules (never shipped). Used by .github/workflows/deploy.yml and by
# infra/deploy.sh release.
#   bash infra/pack-release.sh <out-dir>
set -euo pipefail
out="${1:?usage: infra/pack-release.sh <out-dir>}"
cd "$(dirname "$0")/.."
mkdir -p "$out"
COPYFILE_DISABLE=1 tar -cf - --exclude node_modules --exclude '._*' --exclude .DS_Store \
	package.json pnpm-lock.yaml pnpm-workspace.yaml infra packages \
	apps/server/package.json apps/server/dist \
	apps/web/package.json apps/web/dist |
	tar -xf - -C "$out"
