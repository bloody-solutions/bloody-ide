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
  BLOIDE_TARGET="$stage/classic.html" BLOIDE_COMPILER="$compiler" BLOIDE_INLINE=0 node build.mjs
)
# Ship one compressed compiler shared by both browser entry points.
node wasm/package.mjs "$stage"/blood-*.wasm.gz "$stage/index.html" --pages
# Media stays out of the editor bundle. Each castle click downloads one clip.
python3 -B browser/host/web-tools/package.py "$stage"
assets=(--asset "$stage/Bloide-Web.zip" --asset "$stage/classic.html")
for asset in "$stage/"*.wasm.gz browser/host/countess/*.mp4; do
  assets+=(--asset "$asset")
done
python3 -B pages/package.py "$stage/index.html" -o "$archive" "${assets[@]}"
