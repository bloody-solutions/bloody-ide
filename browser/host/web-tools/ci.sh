#!/usr/bin/env bash
# Optional integration suite for Ubuntu x86-64 hosts with Clang and disk space for native IR.
set -euo pipefail
cd "$(dirname "$0")"
stage=$(mktemp -d "$RUNNER_TEMP/bloide-web.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
cd "$stage"
name=blood-0.0.26-linux-x86_64.tar.gz
curl --proto '=https' --tlsv1.2 --connect-timeout 10 --max-time 60 --retry 2 -fsSL "https://github.com/anomalyco/blood/releases/download/v0.0.26/$name" -o "$name"
echo "48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6  $name" | sha256sum -c -
mkdir toolchain
tar -xzf "$name" -C toolchain
export BLOOD_TOOLCHAIN=local BLOOD_BIN="$stage/toolchain/blood" BLOOD_CACHE_DIR="$stage/cache"
export BLOOD_DEV_BACKEND=x64 BLOOD_JOBS=2
export PATH="$stage/toolchain:$PATH"
cd "$OLDPWD"
if ! command -v wasm-ld >/dev/null; then
  for linker in /usr/lib/llvm-*/bin/wasm-ld; do
    if [[ -x "$linker" ]]; then
      export PATH="$(dirname "$linker"):$PATH"
    fi
  done
fi
if ! command -v wasm-ld >/dev/null; then
  sudo timeout 90s apt-get -qq update
  sudo timeout 90s apt-get install -y --no-install-recommends lld
fi
export BLOOD_CC="$(command -v clang)"
printf '%s' '<html lang="en"><title>Bloide test</title></html>' > "$stage/index.html"
python3 -B package.py "$stage"
unzip -q "$stage/Bloide-Web.zip" -d "$stage/workspace"
export BLOIDE_LAUNCHER="$stage/bloide-launcher"
(
  cd "$stage/workspace"
  blood --db "$stage/launcher-db" build bloide.launcher.main --dev -o "$BLOIDE_LAUNCHER"
)
python3 -Bu test_tools.py
timeout -k 15s 8m python3 -Bu check_native.py --timeout 240 --workspace "$stage/workspace"
