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
  gzip -dc wasm-port/blood-0.0.26-45c89d9b941e.wasm.gz > "$compiler"
  echo "45c89d9b941e6e2d1254ac14cd96e8c7f8dcd479152d11fe38c73123f939af0d  $compiler" | sha256sum -c -
fi
(
  cd browser/host
  BLOIDE_TARGET="$stage/index.html" BLOIDE_COMPILER="$compiler" BLOIDE_INLINE=0 node build.mjs
)
python3 -B pages/package.py "$stage/index.html" -o "$archive" --asset "$stage/"*.wasm.gz
