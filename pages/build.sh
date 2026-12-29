#!/usr/bin/env bash
# Build a static site for deployment at / or any repository subpath.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
archive="${2:-Bloide-Pages.zip}"
mkdir -p .build
stage="$(mktemp -d "$root/.build/pages.XXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
if [[ -n "${1:-}" ]]; then
  compiler="$(realpath "$1")"
else
  compiler="$stage/blood.wasm"
  gzip -dc wasm-port/blood-0.0.26-9b39fe4776a4.wasm.gz > "$compiler"
  echo "9b39fe4776a4b112181ad9fc07f1397269a3b126c056489e9c484fd399e98b0b  $compiler" | sha256sum -c -
fi
(
  cd browser/host
  BLOIDE_TARGET="$stage/index.html" BLOIDE_COMPILER="$compiler" BLOIDE_INLINE=0 node build.mjs
)
python3 -B pages/package.py "$stage/index.html" -o "$archive" --asset "$stage/"*.wasm.gz
