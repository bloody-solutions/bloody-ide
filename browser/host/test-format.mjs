import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { formatBlood, formatEdits } from './format.js';
import { parse } from './wasm.js';

const read = (path) => readFileSync(new URL(path, import.meta.url));
globalThis.BLOOD_WASM = gzipSync(read('../bloide.wasm')).toString('base64');
globalThis.BLOOD_FORMAT = read('blood-format/format.wasm').toString('base64');
globalThis.PARSE_WASM = gzipSync(read('../../parser/parse.wasm')).toString('base64');

function check(source, expected, indent = 4, manifest = false) {
  assert.deepEqual(parse(source, manifest), []);
  const edits = formatEdits(source, indent, manifest);
  for (const { from, to, insert } of edits) {
    assert.match(source.slice(from, to), /^\s*$/);
    assert.match(insert, /^\s*$/);
  }
  assert.equal(formatBlood(source, indent, manifest), expected);
  assert.deepEqual(formatEdits(expected, indent, manifest), []);
}
check('fn main(){let x=1+2}', 'fn main() {\n    let x = 1 + 2\n}\n');
check('fn next(n:u64)->u64{n+1}', 'fn next(n: u64) -> u64 {\n  n + 1\n}\n', 2);
check(
  'fn take<T>(move x:Option<T>,move alt:T)->T{match x{.Some(v)=>v\n.None=>alt}}',
  'fn take<T>(move x: Option<T>, move alt: T) -> T {\n    match x {\n        .Some(v) => v\n        .None => alt\n    }\n}\n',
);
check(
  'Package {name:"demo"\nentry:"demo.main"}',
  'Package {\n    name: "demo"\n    entry: "demo.main"\n}\n',
  4,
  true,
);
for (const value of [
  '"  🩸  { } //  \u0024{name}  "',
  '"""\n     a=b //   c  \n    """',
  'r#"\n     a=b //   c  \n    "#',
]) {
  const comment = '// keep  ←   the whitespace';
  check(
    'fn main(){let text=' + value + ' ' + comment + '\n}',
    'fn main() {\n    let text = ' + value + ' ' + comment + '\n}\n',
  );
}
assert.equal(formatEdits('fn main(){let x=1+}'), null);
for (const file of ['src/main', 'src/catalog', 'src/math', 'tests/bloide_tests', 'package']) {
  const source = read('../../example/' + file + '.blood').toString();
  check(source, source, 4, file === 'package');
}
console.log('Blood formatting, literal preservation, syntax guards and idempotence passed.');
