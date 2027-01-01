#!/usr/bin/env bash
# Run from a fresh checkout after installing the dependencies in README.md.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build
stage="$(mktemp -d "$PWD/.build/check.XXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
compiler="$stage/blood.wasm"
python3 -B browser/host/web-tools/test_tools.py
# The optional native integration suite needs a separate Linux toolchain.
# Pages builds exercise the launcher, shipped WASM and editor without it.
if [[ "${BLOIDE_NATIVE_WEB:-}" == 1 ]]; then
  RUNNER_TEMP="${RUNNER_TEMP:-/tmp}" bash browser/host/web-tools/ci.sh
fi
bash pages/compiler.sh "$compiler"
for test in browser/host/test-*.mjs browser/host/blood-editor/test-document.mjs browser/host/blood-format/test-edits.mjs browser/host/blood-ui/test.mjs browser/host/blood-ui/test-pack-syntax.mjs browser/test_incremental.mjs parser/test.mjs; do
  case "$test" in
    browser/host/test-wasm-*.mjs) node "$test" "$compiler" ;;
    *) node "$test" ;;
  esac
done
node wasm-port/test.mjs "$compiler"
bash pages/build.sh "$compiler"
python3 -B pages/test-pages.py Bloide-Pages.zip
gzip -nc "$compiler" > "$stage/compiler.wasm.gz"
node wasm/package.mjs "$stage/compiler.wasm.gz" "$stage/Bloide.html"
python3 -B wasm/test-ui.py "$stage/Bloide.html"
python3 -B wasm/test-compiler.py "$stage/Bloide.html"
