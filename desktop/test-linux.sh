#!/usr/bin/env bash
# Run after package-linux.sh with Xvfb, xauth and xdotool on PATH.
# Regression test for the archive, including Vulkan presentation and XKB.
# All keyboard input goes to an isolated Xvfb server.
set -euo pipefail
cd "$(dirname "$0")/.."
archive=${1:-.build/Bloide-Linux-x86_64-v3.tar.gz}
mkdir -p .build
work=$(mktemp -d "$PWD/.build/desktop test.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
tar -xzf "$archive" -C "$work"
cd "$work/Bloide-v3"
mkdir -m 700 "$work/home"
{ printf '%s\n' '// bloide smoke 123'; cat example/src/main.blood; } > "$work/expected"
xvfb-run -a bash -eu <<'TEST'
# Broken system Vulkan paths must fall back to the private driver. Do not
# donate a system XKB path or a search path for libraries to the app.
env -i PATH=/usr/bin:/bin HOME="$PWD/../home" DISPLAY="$DISPLAY" XAUTHORITY="$XAUTHORITY" \
    XKB_CONFIG_ROOT=/missing XLOCALEDIR=/missing FONTCONFIG_FILE=/missing \
    VK_DRIVER_FILES=/missing/no-driver.json VK_LOADER_DRIVERS_DISABLE='*' \
    ./bloide > ../app.log 2>&1 &
pid=$!
cleanup() {
    status=$?
    kill "$pid" 2>/dev/null || true
    if ((status)); then cat ../app.log >&2; fi
}
trap cleanup EXIT
for i in {1..200}; do
    kill -0 "$pid"
    if grep -q 'retrying' ../app.log &&
        window=$(xdotool search --onlyvisible --name '^Bloide$'); then break; fi
    sleep .1
done
test -n "${window:-}"
xdotool windowfocus --sync "$window"
xdotool key --clearmodifiers ctrl+Home
xdotool type --delay 35 '// bloide smoke 123'
xdotool key Return
xdotool key ctrl+s
for i in {1..100}; do
    if cmp -s ../expected example/src/main.blood; then break; fi
    sleep .1
done
cmp ../expected example/src/main.blood
kill -0 "$pid"
if grep -q 'xkbcommon: ERROR' ../app.log; then exit 1; fi
xdotool key ctrl+q
for i in {1..50}; do
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep .1
done
if kill -0 "$pid" 2>/dev/null; then exit 1; fi
wait "$pid"
echo 'Bloide opened the native window, saved the exact edit and closed.'
TEST
