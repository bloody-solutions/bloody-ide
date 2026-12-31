#!/usr/bin/env bash
# Package the Pages compiler as a sandboxed, import-free native worker.
# Usage: bash desktop/compiler/build.sh RUNTIME LICENCES
set -euo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mkdir -p "${1:?expected runtime directory}" "${2:?expected licences directory}"
lib=$(cd "$1" && pwd)
notices=$(cd "$2" && pwd)
cache=${BLOIDE_COMPILER_CACHE:-"$root/.build/compiler"}
mkdir -p "$cache"
tmp=$(mktemp -d "$cache/.compiler.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
tmp=$(cd "$tmp" && pwd)

archive=${BLOIDE_WASMTIME_ARCHIVE:-"$cache/wasmtime.tar.xz"}
url=https://github.com/bytecodealliance/wasmtime/releases/download/v36.0.2/wasmtime-v36.0.2-x86_64-linux-c-api.tar.xz
archive_sha=4dbae55d2df8e6dafbd5bf65c18426b51a7cdca765fd2fe67ac574bffcad6058
if [[ ! -f $archive && -z ${BLOIDE_WASMTIME_ARCHIVE:-} ]]; then
    curl -fsSL --retry 3 "$url" -o "$tmp/wasmtime.tar.xz"
    printf '%s  %s\n' "$archive_sha" "$tmp/wasmtime.tar.xz" | sha256sum --quiet -c -
    mv "$tmp/wasmtime.tar.xz" "$archive"
fi
printf '%s  %s\n' "$archive_sha" "$archive" | sha256sum --quiet -c -
tar -xJf "$archive" -C "$tmp" --strip-components=1
cp "$tmp/LICENSE" "$notices/Wasmtime.txt"
cp "$tmp/lib/libwasmtime.so" "$lib/"

wasm=${BLOIDE_COMPILER_WASM:-"$tmp/compiler.wasm"}
if [[ -z ${BLOIDE_COMPILER_WASM:-} ]]; then bash "$root/pages/compiler.sh" "$wasm"; fi
# Verify the full module before removing its standard library custom section.
"${BLOIDE_PYTHON:-python3}" "$here/split.py" "$wasm" "$tmp/code.wasm" "$lib/blood.std"
cc=("${CC:-cc}" -std=c11 -O2 -Wall -Wextra -I"$tmp/include")
"${cc[@]}" "$here/worker.c" -L"$tmp/lib" -lwasmtime -o "$lib/compiler-worker"

# Deserialisation loads executable code. Reuse an AOT module only if it
# matches the deterministic build of these exact compiler and engine versions.
aot_sha=b588619a422c8c56296e50fbc83a4422df0d9671d7bdc1b7685ffa1c567f993a
if [[ ! -f $cache/compiler.cwasm ]] ||
   ! printf '%s  %s\n' "$aot_sha" "$cache/compiler.cwasm" | sha256sum --status -c -; then
    "${cc[@]}" "$here/prepare.c" -L"$tmp/lib" -lwasmtime -o "$tmp/prepare"
    LD_LIBRARY_PATH="$tmp/lib" RAYON_NUM_THREADS="${RAYON_NUM_THREADS:-5}" \
        "$tmp/prepare" "$tmp/code.wasm" "$tmp/compiler.cwasm"
    mv "$tmp/compiler.cwasm" "$cache/compiler.cwasm"
fi
cp "$cache/compiler.cwasm" "$lib/compiler.cwasm"
printf '%s  %s\n' "$aot_sha" "$lib/compiler.cwasm" | sha256sum --quiet -c -
