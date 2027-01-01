#!/usr/bin/env bash
# Build the native app from the same document and lexer sources as Pages.
set -euo pipefail
case "${1:-release}" in
    check)   args=(check app/) ;;
    test)    args=(test app/) ;;
    dev)     args=(build studio.main --dev -o ../bloide) ;;
    release) args=(build studio.main --opt 3 --lto full -o ../bloide) ;;
    *) echo "Use check, test, dev or release" >&2; exit 2 ;;
esac
if [[ -n ${BLOOD_SOURCE:-} ]]; then BLOOD_SOURCE=$(cd "$BLOOD_SOURCE" && pwd); fi
cd "$(dirname "$0")/.."
out="$PWD/.build"
stage="$out/desktop"
mkdir -p "$stage"

fetch() {
    local file=$1 digest=$2 url=$3
    if [[ ! -f $file ]]; then
        curl -fsSL --retry 3 "$url" -o "$file.part"
        mv "$file.part" "$file"
    fi
    if command -v sha256sum >/dev/null; then
        printf '%s  %s\n' "$digest" "$file" | sha256sum -c -
    else
        printf '%s  %s\n' "$digest" "$file" | shasum -a 256 -c -
    fi
}

# Blood v0.0.26. Keep the UI and its dependencies in a separate workspace.
rev=5e39bf1df33b6f948a10ad29dc8060682bf0233d
if [[ -n ${BLOOD_SOURCE:-} || ! -f "$stage/pkg/.$rev" ]] ||
    [[ ! -d "$stage/pkg/zip" ]] || ! cmp -s desktop/input.patch "$stage/pkg/.input.patch" ||
    ! cmp -s desktop/renderer.patch "$stage/pkg/.renderer.patch" ||
    ! cmp -s desktop/audio.patch "$stage/pkg/.audio.patch"; then
    rm -rf "$stage/pkg"
    if [[ -n ${BLOOD_SOURCE:-} ]]; then
        mkdir "$stage/pkg"
        cp -R "$BLOOD_SOURCE"/pkg/{abi,color,gpu,motion,ui,verify,zip} "$stage/pkg/"
    else
        archive="$out/blood-$rev.tar.gz"
        fetch "$archive" 36fb208d58bd6f8c749ca3d540fd16a3fa39a9d50f78456350c7fe72bf13f6ac \
            "https://codeload.github.com/anomalyco/blood/tar.gz/$rev"
        tar -xzf "$archive" -C "$stage" --strip-components=1 "blood-$rev"/pkg/{abi,color,gpu,motion,ui,verify,zip}
    fi
    rm -rf "$stage"/pkg/abi/export_tests "$stage"/pkg/ui/{android,app,desktop,examples,terminal,web}
    # Query the adapter already selected by the UI. Patch only the staged copy.
    patch -sf -p1 -d "$stage/pkg/ui" < desktop/renderer.patch
    patch -sf -p1 -d "$stage/pkg/ui" < desktop/input.patch
    patch -sf -p1 -d "$stage/pkg/ui" < desktop/audio.patch
    cp desktop/audio.patch "$stage/pkg/.audio.patch"
    cp desktop/input.patch "$stage/pkg/.input.patch"
    cp desktop/renderer.patch "$stage/pkg/.renderer.patch"
    if [[ -z ${BLOOD_SOURCE:-} ]]; then touch "$stage/pkg/.$rev"; fi
fi
if ! cmp -s desktop/audio.h "$stage/pkg/ui/linux/bloide_audio.h"; then
    cp desktop/audio.h "$stage/pkg/ui/linux/bloide_audio.h"
fi

# On Linux, BLOIDE_FETCH_WGPU=1 keeps the renderer next to the executable.
if [[ ${BLOIDE_FETCH_WGPU:-0} == 1 && $(uname -s) == Linux ]]; then
    arch=$(uname -m)
    case "$arch" in
        x86_64) sha=95a4d90c071005a98d03eab348beaa6b07e16eb00d1dcdb9f8348f75eb97ec5a ;;
        aarch64) sha=015fcdf1dbae82e614a783cc38017e5399ae0927a889fe9b69c9b664bc61b47a ;;
        *) echo "No pinned wgpu-native build for $arch" >&2; exit 1 ;;
    esac
    zip="$out/wgpu-$arch-29.0.1.1.zip"
    fetch "$zip" "$sha" "https://github.com/gfx-rs/wgpu-native/releases/download/v29.0.1.1/wgpu-linux-$arch-release.zip"
    unzip -qo "$zip" 'include/webgpu/*.h' -d "$out"
    unzip -qjo "$zip" lib/libwgpu_native.so -d "$out"
    {
        printf '#!/usr/bin/env bash\ncc=%q\n' "${BLOOD_CC:-clang}"
        # Test cohorts are linked into a private temporary directory.
        if [[ ${1:-} == test ]]; then printf 'rpath=%q\n' "$out"; else printf '%s\n' "rpath='\$ORIGIN'"; fi
        cat <<'CLANG'
dir=$(cd "$(dirname "$0")" && pwd)
if [[ $1 == -v && $# -le 2 ]]; then exec "$cc" "$@"; fi
exec "$cc" -Qunused-arguments -DUI_LINUX_HAS_SHELL=1 -DUI_LINUX_HAS_TEXT=1 -DUI_LINUX_HAS_WGPU=1 \
    -I"$dir/include" -L"$dir" "-Wl,-rpath,$rpath" "$@"
CLANG
    } > "$out/wgpu-clang"
    chmod +x "$out/wgpu-clang"
    export BLOOD_CC="$out/wgpu-clang"
fi

# Refresh only generated package copies, retaining the incremental compiler store.
rm -rf "$stage"/{app,editor,syntax,engine,formatter}
mkdir -p "$stage"/{app/src,editor,engine,formatter}
cp desktop/workspace.blood "$stage/"
cp desktop/package.blood "$stage/app/"
cp extensions/*.blood desktop/src/*.blood wasm/src/{menu,format,symbols,format_tests,symbols_tests,jobs,jobs_tests}.blood "$stage/app/src/"
cp -R browser/syntax "$stage/"
sed 's/^namespace chrome$/namespace studio/' browser/host/blood-ui/haunting.blood > "$stage/app/src/haunting.blood"
# Native callers use plain Blood functions. Only the browser needs the Wasm ABI.
for pair in browser/host/blood-editor:editor browser/host/blood-format:formatter browser/engine:engine; do
    for file in "${pair%:*}"/*.blood; do
        sed '/^@export(/d' "$file" > "$stage/${pair#*:}/${file##*/}"
    done
done
cd "$stage"
blood --db "$out/desktop-db" "${args[@]}"
