#!/usr/bin/env bash
# Run from a fresh checkout after installing the dependencies in README.md.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build
stage="$(mktemp -d "$PWD/.build/check.XXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
compiler="$stage/blood.wasm"
bash pages/compiler.sh "$compiler"
for test in browser/host/test-*.mjs browser/test_incremental.mjs parser/test.mjs; do
  case "$test" in
    browser/host/test-wasm-*.mjs) node "$test" "$compiler" ;;
    *) node "$test" ;;
  esac
done
node wasm-port/test.mjs "$compiler"
bash pages/build.sh "$compiler"
python3 -B pages/test-pages.py Bloide-Pages.zip
