#!/usr/bin/env bash
# Build the zero-import browser app. Stage the shared packages outside their
# original workspaces. Only the entry points in bridge.blood need a foreign ABI.
set -euo pipefail
if [[ -n ${BLOOD_SOURCE:-} ]]; then BLOOD_SOURCE=$(cd "$BLOOD_SOURCE" && pwd); fi
cd "$(dirname "$0")/.."
out="$PWD/.build"
stage="$out/wasm"
mkdir -p "$stage"
if [[ ! -d "$stage/zip" ]]; then
    if [[ -n ${BLOOD_SOURCE:-} ]]; then
        cp -R "$BLOOD_SOURCE/pkg/zip" "$stage/"
    else
        rev=5e39bf1df33b6f948a10ad29dc8060682bf0233d
        archive="$out/blood-$rev.tar.gz"
        if [[ ! -f $archive ]]; then
            curl -fsSL --retry 3 "https://codeload.github.com/anomalyco/blood/tar.gz/$rev" -o "$archive.part"
            mv "$archive.part" "$archive"
        fi
        printf '%s  %s\n' 36fb208d58bd6f8c749ca3d540fd16a3fa39a9d50f78456350c7fe72bf13f6ac "$archive" | shasum -a 256 -c -
        tar -xzf "$archive" -C "$stage" --strip-components=2 "blood-$rev/pkg/zip"
    fi
fi
rm -rf "$stage"/{app,editor,formatter,engine,syntax,pkg}
mkdir -p "$stage"/{app/src,editor,formatter,engine}
web=browser/host/blood-web/workspace.zip
printf '%s  %s\n' 024eb61a8b911d560a6085c679893fa4424a59e69c721aa74f4e01720de5b498 "$web" | shasum -a 256 -c -
unzip -q "$web" 'pkg/web/*' 'pkg/motion/*' 'pkg/verify/*' -d "$stage"
cp wasm/workspace.blood "$stage/"
cp wasm/package.blood "$stage/app/"
cp desktop/src/buffer.blood extensions/*.blood wasm/src/*.blood "$stage/app/src/"
bash extensions/stage-web.sh "$stage/app/src" studio
cp -R browser/syntax "$stage/"
for pair in browser/host/blood-editor:editor browser/host/blood-format:formatter browser/engine:engine; do
    for f in "${pair%:*}"/*.blood; do
        sed '/^@export(/d' "$f" > "$stage/${pair#*:}/${f##*/}"
    done
done
(
    cd "$stage"
    case "${1:-release}" in
        check|test) blood --db "$out/wasm-db" "$1" app/; exit ;;
        dev) level=1 ;;
        release) level=3 ;;
        *) echo "Use check, test, dev or release" >&2; exit 2 ;;
    esac
    blood --db "$out/wasm-db" build studio.create --target wasm32-unknown-unknown \
        --emit cdylib --opt "$level" --lto full -o "$out/studio.wasm"
)
if [[ ${1:-release} == release || ${1:-release} == dev ]]; then
    gzip -9nc "$out/studio.wasm" > wasm/studio.wasm.gz.tmp
    mv wasm/studio.wasm.gz.tmp wasm/studio.wasm.gz
fi
