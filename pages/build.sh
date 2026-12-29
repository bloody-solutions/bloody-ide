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
  gzip -dc wasm-port/blood-0.0.26-a6461a1c96e0.wasm.gz > "$compiler"
  echo "a6461a1c96e0f094ec8fa390660673dea62bb6bc7fee494e6d11b364b1c181fd  $compiler" | sha256sum -c -
fi
(
  cd browser/host
  BLOIDE_TARGET="$stage/index.html" BLOIDE_COMPILER="$compiler" BLOIDE_INLINE=0 node build.mjs
)
python3 -B pages/package.py "$stage/index.html" -o "$archive" --asset "$stage/"*.wasm.gz
