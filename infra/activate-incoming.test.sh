#!/bin/bash
# Checks the copy and tree checks of infra/activate-incoming.sh, unprivileged, on Linux with GNU tar (CI runs it):
#   bash infra/activate-incoming.test.sh
# `runuser` is replaced by a function that runs the command as the current user, or, for the hostile cases, writes a
# crafted archive (what a reader taken over by another process could send).
set -euo pipefail
# shellcheck source=infra/activate-incoming.sh
source "$(dirname "$0")/activate-incoming.sh"
TREE_OWNER="$(id -un)"
GROUP="$(id -gn)"
work="$(mktemp -d)"
trap 'chmod -R u+rwx "$work"; rm -rf "$work"' EXIT
failures=0
pass() { echo "ok   $1"; }
fail() { echo "FAIL $1" >&2; failures=$((failures + 1)); }
runuser() {
	[ "$1" = -u ] && shift 2
	[ "$1" = -- ] && shift
	if [ -n "${CRAFTED:-}" ]; then cat "$CRAFTED"; else "$@"; fi
}
fresh() { mktemp -d "$work/dest.XXXXXX"; }
bundle() {
	local f
	for f in "${REQUIRED[@]}"; do
		mkdir -p "$1/$(dirname "$f")" && echo x >"$1/$f"
	done
}

# An upload with a 0777 directory and RELEASE as a link to a file outside: refused, and nothing written through it.
up="$work/upload1"
bundle "$up"
chmod 0777 "$up/apps/web/dist"
echo secret >"$work/outside-file"
ln -s "$work/outside-file" "$up/apps/web/dist/RELEASE"
dest="$(fresh)"
copy_as nobody "$up" "$dest"
if check_upload "$dest" 2>/dev/null; then fail "a link in the upload is refused"; else pass "a link in the upload is refused"; fi
[ "$(cat "$work/outside-file")" = secret ] && pass "the file behind the link is untouched" || fail "the file behind the link is untouched"

# The same upload without the link: accepted, and the 0777 directory ends up writable by its owner only.
rm "$up/apps/web/dist/RELEASE"
dest="$(fresh)"
copy_as nobody "$up" "$dest"
if check_upload "$dest" && check_bundle "$dest"; then pass "a clean upload is accepted"; else fail "a clean upload is accepted"; fi
[ "$(stat -c %a "$dest/apps/web/dist")" = 700 ] && pass "the copy opens nothing before the final modes" ||
	fail "the copy opens nothing before the final modes ($(stat -c %a "$dest/apps/web/dist"))"
printf 'id\n' >"$dest/apps/web/dist/RELEASE"
if set_final_modes "$dest" "$GROUP"; then pass "final modes are set and checked"; else fail "final modes are set and checked"; fi
[ "$(stat -c %a "$dest/apps/web/dist")" = 750 ] && [ "$(stat -c %a "$dest/apps/web/dist/RELEASE")" = 640 ] &&
	pass "directories 750, files 640" || fail "directories 750, files 640"
if (TREE_OWNER=nobody; set_final_modes "$dest" "$GROUP" 2>/dev/null); then fail "a tree of another owner is refused"; else
	pass "a tree of another owner is refused"; fi

# Set-id bits are cleared by the final modes, and the final check refuses one that is still there.
dest="$(fresh)"
bundle "$dest"
chmod 4750 "$dest/apps/server/dist/server.mjs"
chmod 2750 "$dest/apps/web/dist"
if set_final_modes "$dest" "$GROUP" && [ -z "$(find "$dest" -perm /6000 -print -quit)" ]; then
	pass "final modes clear set-id bits"; else fail "final modes clear set-id bits"; fi
chmod 2750 "$dest/apps/web/dist"
if check_final "$dest" 2>/dev/null; then fail "a set-id bit is refused"; else pass "a set-id bit is refused"; fi

# A FIFO is refused.
up="$work/upload2"
bundle "$up"
mkfifo "$up/pipe"
dest="$(fresh)"
copy_as nobody "$up" "$dest"
if check_upload "$dest" 2>/dev/null; then fail "a FIFO is refused"; else pass "a FIFO is refused"; fi

# Hard links in an upload arrive as separate files; a crafted archive that makes one is refused.
up="$work/upload3"
bundle "$up"
ln "$up/apps/web/dist/index.html" "$up/apps/web/dist/copy.html"
dest="$(fresh)"
copy_as nobody "$up" "$dest"
if check_upload "$dest" && [ "$(stat -c %h "$dest/apps/web/dist/copy.html")" = 1 ]; then
	pass "hard links arrive as separate files"; else fail "hard links arrive as separate files"; fi
tar -C "$up" -cf "$work/hardlink.tar" .
dest="$(fresh)"
CRAFTED="$work/hardlink.tar" copy_as nobody "$up" "$dest"
if check_upload "$dest" 2>/dev/null; then fail "a hard link is refused"; else pass "a hard link is refused"; fi
if check_installed "$dest" 2>/dev/null; then fail "a hard link is refused after the install"; else
	pass "a hard link is refused after the install"; fi

# An upload that ships node_modules is refused.
up="$work/upload4"
bundle "$up"
mkdir -p "$up/node_modules/x"
dest="$(fresh)"
copy_as nobody "$up" "$dest"
if check_upload "$dest" 2>/dev/null; then fail "shipped node_modules are refused"; else pass "shipped node_modules are refused"; fi

# A stream larger than the limit is refused.
if (MAX_TAR_BYTES=1024; copy_as nobody "$up" "$(fresh)" 2>/dev/null); then fail "an oversized stream is refused"; else
	pass "an oversized stream is refused"; fi

# Only the node_modules next to a package.json of the upload come back from the install.
tree="$(fresh)"
bundle "$tree"
echo '{}' >"$tree/package.json"
echo '{}' >"$tree/apps/server/package.json"
installed="$(fresh)"
cp -R "$tree/." "$installed"
mkdir -p "$installed/node_modules/.pnpm/x" "$installed/apps/server/node_modules/@hanhtrinh" "$installed/apps/web/dist/node_modules"
ln -s ../../../../packages/db "$installed/apps/server/node_modules/@hanhtrinh/db"
echo changed >"$installed/apps/server/dist/server.mjs"
echo added >"$installed/apps/web/dist/extra.js"
if check_installed "$installed" && take_node_modules "$installed" "$tree" && check_installed "$tree"; then
	pass "node_modules are taken from the install"; else fail "node_modules are taken from the install"; fi
[ -d "$tree/node_modules/.pnpm/x" ] && [ -L "$tree/apps/server/node_modules/@hanhtrinh/db" ] &&
	[ "$(cat "$tree/apps/server/dist/server.mjs")" = x ] && [ ! -e "$tree/apps/web/dist/extra.js" ] &&
	[ ! -e "$tree/apps/web/dist/node_modules" ] &&
	pass "nothing else of the install reaches the release" || fail "nothing else of the install reaches the release"
installed="$(fresh)"
mkdir -p "$installed/elsewhere"
ln -s elsewhere "$installed/node_modules"
tree="$(fresh)"
echo '{}' >"$tree/package.json"
if take_node_modules "$installed" "$tree" 2>/dev/null; then fail "a link as node_modules is refused"; else
	pass "a link as node_modules is refused"; fi

# A crafted archive (a link to a directory outside, then a member under that link) writes nothing outside.
mkdir -p "$work/outside-dir" "$work/craft/a" "$work/craft/b/l"
ln -s "$work/outside-dir" "$work/craft/a/l"
echo pwned >"$work/craft/b/l/pwn"
tar -C "$work/craft/a" -cf "$work/crafted.tar" ./l
tar -C "$work/craft/b" -rf "$work/crafted.tar" ./l/pwn
dest="$(fresh)"
CRAFTED="$work/crafted.tar" copy_as nobody "$work/craft" "$dest" 2>/dev/null || true
[ ! -e "$work/outside-dir/pwn" ] && pass "a member under a link is not written outside" ||
	fail "a member under a link is not written outside"
# Members with `..` are skipped (the destination sits two levels down, so ../../l/pwn would land in $work/d1).
(cd "$work/craft/b" && tar -cf "$work/dotdot.tar" -P --transform 's,^\./,../../,' ./l/pwn)
mkdir -p "$work/d1/d2"
dest="$(mktemp -d "$work/d1/d2/dest.XXXXXX")"
CRAFTED="$work/dotdot.tar" copy_as nobody "$work/craft" "$dest" 2>/dev/null || true
[ "$(tar -tf "$work/dotdot.tar")" = ../../l/pwn ] && [ ! -e "$work/d1/l/pwn" ] &&
	pass "a member with .. is not written outside" || fail "a member with .. is not written outside"

# After the install: links inside node_modules that stay in the tree pass; any other link is refused.
tree="$(fresh)"
bundle "$tree"
mkdir -p "$tree/node_modules/.pnpm/x" "$tree/apps/server/node_modules/@hanhtrinh"
ln -s .pnpm/x "$tree/node_modules/x"
ln -s ../../../../packages/db "$tree/apps/server/node_modules/@hanhtrinh/db"
if check_installed "$tree"; then pass "links inside node_modules are accepted"; else fail "links inside node_modules are accepted"; fi
ln -s /etc "$tree/node_modules/etc"
if check_installed "$tree" 2>/dev/null; then fail "a node_modules link out of the tree is refused"; else
	pass "a node_modules link out of the tree is refused"; fi
rm "$tree/node_modules/etc"
ln -s ../../../.. "$tree/node_modules/x/up"
if check_installed "$tree" 2>/dev/null; then fail "a relative link out of the tree is refused"; else
	pass "a relative link out of the tree is refused"; fi
rm "$tree/node_modules/x/up"
ln -s packages "$tree/apps/packages"
if check_installed "$tree" 2>/dev/null; then fail "a link out of node_modules is refused"; else
	pass "a link out of node_modules is refused"; fi

[ "$failures" = 0 ] || { echo "$failures failed" >&2; exit 1; }
echo "all passed"
