#!/usr/bin/env bash
# Build the browser compiler separately from the IDE.
set -euo pipefail
cd "$(dirname "$0")/.."
upstream="$(realpath "${1:-upstream}")"
out="$PWD/.build/port"
mkdir -p "$out"
export BLOOD_JOBS="${BLOOD_JOBS:-3}"
export BLOIDE_NO_FDS="$out/no-fds.o"
"${BLOOD_CC:-clang}" --target=wasm32-unknown-unknown -c wasm-port/no-fds.c -o "$BLOIDE_NO_FDS"
export BLOOD_WASM_LD="$PWD/wasm-port/wasm-ld"
chmod +x "$BLOOD_WASM_LD"
python3 -B wasm-port/prepare.py "$upstream" "$out/tree"
cd "$out/tree"
blood --db "$out/db" build bloide-wasm --emit cdylib \
  --target wasm32-unknown-unknown --offline --opt 0 -o ../blood.wasm
