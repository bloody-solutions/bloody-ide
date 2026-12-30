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
  bash pages/compiler.sh "$compiler"
fi
(
  cd browser/host
  BLOIDE_TARGET="$stage/index.html" BLOIDE_COMPILER="$compiler" BLOIDE_INLINE=0 node build.mjs
)
python3 -B pages/package.py "$stage/index.html" -o "$archive" --asset "$stage/"*.wasm.gz
