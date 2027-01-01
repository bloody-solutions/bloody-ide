#!/usr/bin/env bash
# Rebuild the editor UI with Blood 0.0.26, Clang, wasm-ld and the host's npm dependencies.
set -euo pipefail
cd "$(dirname "$0")"
stage="$(mktemp -d "${TMPDIR:-/tmp}/bloide-ui.XXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$stage/ui" "$stage/target"
echo "024eb61a8b911d560a6085c679893fa4424a59e69c721aa74f4e01720de5b498  ../blood-web/workspace.zip" | sha256sum -c -
unzip -q ../blood-web/workspace.zip 'pkg/web/*' 'pkg/motion/*' 'pkg/verify/*' -d "$stage"
cp ./*.blood "$stage/ui/"
cp -R ../../syntax "$stage/"
for src in ../../../extensions/*.blood; do
    sed 's/^namespace studio$/namespace chrome/' "$src" > "$stage/ui/${src##*/}"
done
bash ../../../extensions/stage-web.sh "$stage/ui" chrome
node atlas.mjs "$stage/ui/atlas.blood"
node web-data.mjs "$stage/ui/web_data.blood"
cat > "$stage/workspace.blood" <<'WORKSPACE'
Workspace {
    toolchain: "0.0.26"
    members: ["pkg/web", "pkg/motion", "pkg/verify", "syntax", "ui"]
}
WORKSPACE
(
  cd "$stage"
  blood --db "$stage/db" build chrome.render -o target/ui.wasm --emit cdylib \
    --target wasm32-unknown-unknown --opt z --lto full
)
node test.mjs "$stage/target/ui.wasm"
node test-web.mjs "$stage/target/ui.wasm"
node test-pack-syntax.mjs "$stage/target/ui.wasm"
install -m 644 "$stage/target/ui.wasm" ui.wasm
