#!/usr/bin/env bash
# Blood 0.0.26, Clang and wasm-ld
set -euo pipefail
cd "$(dirname "$0")"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
mkdir "$stage/formatter"
cp ./*.blood "$stage/formatter/"
(
    cd "$stage/formatter"
    blood --db "$stage/db" build formatter.layout -o target/format.wasm \
      --emit cdylib --target wasm32-unknown-unknown --opt 3 --lto full
)
cp "$stage/formatter/target/format.wasm" format.wasm
node ../test-format.mjs
node test-edits.mjs
