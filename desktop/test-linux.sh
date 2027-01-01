#!/usr/bin/env bash
# Run after package-linux.sh with Xvfb, xauth and xdotool on PATH.
# Regression test for the archive, including Vulkan presentation and XKB.
# All keyboard input goes to an isolated Xvfb server.
set -euo pipefail
cd "$(dirname "$0")/.."
archive=${1:-.build/Bloide-Linux-x86_64-v11.tar.gz}
mkdir -p .build
work=$(mktemp -d "$PWD/.build/desktop test.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
tar -xzf "$archive" -C "$work"
cd "$work/Bloide-v11"
mkdir -m 700 "$work/home" "$work/run"
# The packaged editor reads this catalogue directly, including receivers.
grep -q $'^std[.]sys[.]Stdio[.]write_out\t' runtime/hover.idx
grep -q $'^#Vec[.]push\t' runtime/hover.idx
grep -q $'^@derive\t' runtime/hover.idx
grep -q $'^#web[.]View[.]button\t' runtime/hover.idx
test -s runtime/reference/std@copy.blood
test -s runtime/reference/pkg@web@types.blood
test -s runtime/films/decoder.so
test -s runtime/films/title.rgba
while read -r hash file; do
    key=${file%.rgba.mp4}
    test -s "runtime/films/$key.avc"
    test -s "runtime/voices/film-$key.pcm"
done < "$work/../.."/desktop/films.lock
test -s runtime/films/laugh.avc
test -s runtime/voices/film-visitor.pcm
test -s runtime/films/blight-5.rgba
test "$(stat -c %s runtime/flight.rgba)" = 204800
test -s runtime/scene/castle.rgba
test -s runtime/scene/night0.rgba
test -s runtime/voices/wrath-manners.pcm
test -s runtime/audio/libpulse-simple.so.0
# Extension tools run without a display and never overwrite an installed pack.
(
    export HOME="$work/home" XDG_CONFIG_HOME="$work/pack config"
    unset WAYLAND_DISPLAY DISPLAY
    ./bloide --install-extension extensions/moonlit-ink.json
    ./bloide --install-extension extensions/indigo-icons.json
    dest="$XDG_CONFIG_HOME/bloide/extensions"
    cmp extensions/moonlit-ink.json "$dest/moonlit-ink.json"
    ./bloide --list-extensions 2>&1 | grep -Fx indigo-icons.json
    cp extensions/indigo-icons.json "$work/moonlit-ink.json"
    if ./bloide --install-extension "$work/moonlit-ink.json"; then exit 1; fi
    cmp extensions/moonlit-ink.json "$dest/moonlit-ink.json"
    echo '{"name":' > "$work/invalid.json"
    if ./bloide --install-extension "$work/invalid.json"; then exit 1; fi
    test ! -e "$dest/invalid.json"
    ln -s "$PWD/extensions/moonlit-ink.json" "$work/symlink.json"
    if ./bloide --install-extension "$work/symlink.json"; then exit 1; fi
    test ! -e "$dest/symlink.json"
    test -s extensions/example.ink
)
# Use the packaged loader and libraries only, from a path containing spaces.
# No host Blood toolchain is installed or available on PATH.
(
    cd runtime
    src=$'namespace demo\npub fn main() -> u8 { 7u8 + 2u8 }\n'
    entry=demo.main
    result=$(printf '1 0 0 %d %d\n%s%s' "${#src}" "${#entry}" "$src" "$entry" |
        env -i ./ld-linux-x86-64.so.2 --inhibit-cache --library-path "$PWD" "$PWD/compiler-worker")
    [[ $result == $'9\nstdout:9:' ]]
)
{ printf '%s\n' '// bloide smoke 123'; cat example/src/main.blood; } > "$work/expected"
# Verify the explicit CPU option independently, even on a GPU-equipped runner.
env -i HOME="$work/home" PATH=/usr/bin:/bin ./bloide --graphics --software example \
    --headless-render "$work/frame.png" --frames 2 > "$work/render.log" 2>&1
test -s "$work/frame.png"
grep -F 'Bloide graphics: bundled CPU renderer' "$work/render.log"
grep -F 'Bloide renderer: CPU' "$work/render.log"
if grep -q 'retrying' "$work/render.log"; then exit 1; fi

# Even a functioning loader may offer only a CPU adapter. Prove that
# strict GPU mode rejects it rather than reporting hardware acceleration.
status=0
env -i HOME="$work/home" PATH=/usr/bin:/bin LD_LIBRARY_PATH="$PWD/runtime/mesa" \
    VK_DRIVER_FILES="$PWD/runtime/mesa/lvp_icd.json" ./bloide --system-gpu example \
    --headless-render "$work/unexpected.png" --frames 2 > "$work/strict.log" 2>&1 || status=$?
test "$status" -eq 2
test ! -e "$work/unexpected.png"
if grep -q 'retrying' "$work/strict.log"; then exit 1; fi

xvfb-run -a bash -eu <<'TEST'
# Broken system Vulkan paths must fall back to the private driver. Do not
# donate a system XKB path or a search path for libraries to the app.
# Point audio at an unavailable endpoint so the settings cue cannot reach
# the host session or trigger a local PulseAudio daemon in a clean HOME.
env -i PATH=/usr/bin:/bin HOME="$PWD/../home" XDG_RUNTIME_DIR="$PWD/../run" \
    PULSE_SERVER=tcp:127.0.0.1:0 DISPLAY="$DISPLAY" XAUTHORITY="$XAUTHORITY" \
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
    if grep -q 'retrying' ../app.log && grep -q 'Bloide renderer:' ../app.log &&
        window=$(xdotool search --onlyvisible --name '^Bloide$'); then break; fi
    sleep .1
done
test -n "${window:-}"
xdotool windowfocus --sync "$window"
# Choose Light and turn off format on save so both text comparisons
# exercise exact edits. No sound server is running in this session.
xdotool key --clearmodifiers --delay 100 ctrl+comma Return Down Down Return Tab Tab Tab space Escape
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
if grep -Eq 'xkbcommon: ERROR|ui linux: no Wayland|ui wgpu: no Vulkan|could not open a window' ../app.log; then exit 1; fi
xdotool key ctrl+q
for i in {1..50}; do
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep .1
done
if kill -0 "$pid" 2>/dev/null; then exit 1; fi
wait "$pid"
check_preferences() {
    local state=(../home/.local/state/bloide/session-*.json)
    test "${#state[@]}" -eq 1
    grep -Eq '"colour"[[:space:]]*:[[:space:]]*"light"' "${state[0]}"
    grep -Eq '"format_on_save"[[:space:]]*:[[:space:]]*false' "${state[0]}"
}
check_preferences
# A fresh process must restore the caret after the newline, not silently
# replace the project on boot or put the next insert back at byte zero.
env -i PATH=/usr/bin:/bin HOME="$PWD/../home" XDG_RUNTIME_DIR="$PWD/../run" \
    PULSE_SERVER=tcp:127.0.0.1:0 DISPLAY="$DISPLAY" XAUTHORITY="$XAUTHORITY" \
    ./bloide --software > ../app.log 2>&1 &
pid=$!
window=
for i in {1..200}; do
    kill -0 "$pid"
    if grep -q 'Bloide renderer: CPU' ../app.log &&
        window=$(xdotool search --onlyvisible --name '^Bloide$'); then break; fi
    sleep .1
done
test -n "${window:-}"
xdotool windowfocus --sync "$window"
cmp ../expected example/src/main.blood
xdotool type --delay 35 '// resumed '
xdotool key ctrl+s
sed '2s|^|// resumed |' ../expected > ../resumed
for i in {1..100}; do
    if cmp -s ../resumed example/src/main.blood; then break; fi
    sleep .1
done
cmp ../resumed example/src/main.blood
# Installing a preview from the panel must not apply its theme, consume
# editor input, switch tabs or change the file on disk.
xdotool key --clearmodifiers --delay 100 ctrl+shift+x Return
for i in {1..50}; do
    if test -f ../home/.config/bloide/extensions/moonlit-ink.json; then break; fi
    sleep .1
done
cmp extensions/moonlit-ink.json ../home/.config/bloide/extensions/moonlit-ink.json
xdotool key --clearmodifiers --delay 100 Down Return Escape
for i in {1..50}; do
    if test -f ../home/.config/bloide/extensions/indigo-icons.json; then break; fi
    sleep .1
done
cmp extensions/indigo-icons.json ../home/.config/bloide/extensions/indigo-icons.json
cmp ../resumed example/src/main.blood
xdotool key ctrl+q
for i in {1..50}; do
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep .1
done
if kill -0 "$pid" 2>/dev/null; then exit 1; fi
wait "$pid"
check_preferences
echo 'Bloide restored the theme, save preference and caret, then saved the exact resumed edit.'
TEST
