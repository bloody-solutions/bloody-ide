#!/usr/bin/env bash
# The two WASM targets share one Blood controller, panel and bundled gallery.
set -euo pipefail
out=$1
namespace=$2
root=$(cd "$(dirname "$0")/.." && pwd)
for src in "$root"/browser/host/blood-ui/extension_{panel,controller,style}.blood; do
    sed "s/^namespace chrome$/namespace $namespace/" "$src" > "$out/${src##*/}"
done
node --input-type=module - "$root/desktop/extensions" "$namespace" > "$out/pack_samples.blood" <<'NODE'
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const [dir, ns] = process.argv.slice(2);
const quote = s => JSON.stringify(s).replaceAll('$', '\\$');
console.log('namespace ' + ns + '\nfn bundled_packs() -> Vec<PackFile> {\n    let files: Vec<PackFile> = []');
// Match the native gallery. Never include a developer's local packs.
for (const name of ['moonlit-ink.json', 'indigo-icons.json']) {
  const json = fs.readFileSync(dir+'/'+name, 'utf8');
  JSON.parse(json);
  console.log('    files.push(PackFile { file: '+quote(name)+', json: '+quote(json)+' })');
}
console.log('    files\n}');
const {names} = await import(pathToFileURL(dir+'/../../extensions/glyphs.mjs'));
console.log('fn pack_glyph_key(name: str) -> str {\n    match name {');
for (const [key, glyph] of Object.entries(names))
  console.log('        '+quote(key)+' => '+quote(glyph));
console.log('        _ => name.clone()\n    }\n}');
NODE
