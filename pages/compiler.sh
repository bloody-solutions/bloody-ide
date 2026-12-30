#!/usr/bin/env bash
# Keep the compiler and immutable K2 components separately replaceable in git.
# The editor fetches just one self-contained module, including in subdirectories.
set -euo pipefail
cd "$(dirname "$0")/.."
compiler="${1:?expected a WASM output path}"
mkdir -p .build
stage="$(mktemp -d "$PWD/.build/sysroot.XXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
store="$stage/store"
mkdir -p "$store/k2-std/browser"
gzip -dc wasm-port/prebuilt/compiler.wasm.gz > "$stage/compiler.wasm"
gzip -dc wasm-port/prebuilt/sysroot.k2.gz > "$store/sysroot.k2"
for part in genesis.k2 backing.pack std.names; do
  gzip -dc "wasm-port/prebuilt/$part.gz" > "$store/k2-std/browser/$part"
done
python3 -B wasm-port/embed_std.py "$stage/compiler.wasm" "$store" "$stage/blood.wasm"
echo "dae4d4b274b483c2fe42872010e2a1c6f9501ee902ab85fda7724afec4d3edd1  $stage/blood.wasm" | sha256sum -c -
mv "$stage/blood.wasm" "$compiler"
