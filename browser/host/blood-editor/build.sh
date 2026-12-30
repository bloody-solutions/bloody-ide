#!/usr/bin/env bash
# Run with Blood 0.0.26, Clang and wasm-ld. Build outside the application
# workspace so unrelated packages and nested manifests never enter either DB.
set -euo pipefail
cd "$(dirname "$0")"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$stage/document" "$stage/lexer"
cp ./*.blood "$stage/document/"
cp -R ../../engine ../../syntax ../../workspace.blood "$stage/lexer/"
(
  cd "$stage/document"
  blood --db "$stage/doc-db" build editor.create -o target/document.wasm \
    --emit cdylib --target wasm32-unknown-unknown --opt 3 --lto full
)
(
  cd "$stage/lexer"
  blood --db "$stage/lexer-db" build bloide.analyse -o target/bloide.wasm \
    --emit cdylib --target wasm32-unknown-unknown --opt z --lto full
)
cp "$stage/document/target/document.wasm" document.wasm
cp "$stage/lexer/target/bloide.wasm" ../../bloide.wasm
node test-document.mjs
node ../../test_incremental.mjs
