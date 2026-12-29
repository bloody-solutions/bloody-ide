#!/usr/bin/env bash
# Run from a fresh checkout after installing the dependencies in README.md.
set -euo pipefail
cd "$(dirname "$0")/.."
for test in browser/host/test-*.mjs browser/test_incremental.mjs parser/test.mjs; do
  node "$test"
done
node wasm-port/test.mjs wasm-port/blood-0.0.26-9b39fe4776a4.wasm.gz
bash pages/build.sh
python3 -B pages/test-pages.py Bloide-Pages.zip
