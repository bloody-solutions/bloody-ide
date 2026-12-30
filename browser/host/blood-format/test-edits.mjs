// Golden UTF-16 edits captured from the pre-migration formatter. Testing the
// ranges as well as their effects catches cursor and breakpoint regressions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { formatEdits } from '../format.js';

const read = path => readFileSync(new URL(path, import.meta.url));
globalThis.BLOOD_WASM = gzipSync(read('../../bloide.wasm')).toString('base64');
globalThis.PARSE_WASM = gzipSync(read('../../../parser/parse.wasm')).toString('base64');
globalThis.BLOOD_FORMAT = read('format.wasm').toString('base64');

function check(source, width, expected, ranges = null, manifest = false) {
  const selection = ranges?.map(([from, to]) => ({ from, to })) ?? null;
  const edits = formatEdits(source, width, manifest, selection);
  assert.deepEqual(edits, expected?.map(([from, to, insert]) => ({ from, to, insert })) ?? null, source);
}

const greet = 'fn greet(){\n let who="🩸"\n let text="Hey ${who}!" // keep   me\n if true{\n\tlet n=1+2\n }\n}';
check(greet, 2, [
  [26, 27, '  '], [35, 35, ' '], [36, 36, ' '], [73, 74, '    '],
  [79, 79, ' '], [80, 80, ' '], [81, 81, ' '], [82, 82, ' '],
], [[26, 63], [73, 84]]);
check(greet, 2, [[35, 35, ' '], [36, 36, ' ']], [[31, 50]]);
check(greet, 2, [], []);
check('fn main(){\n let i = 1..=4\n for v in i { let j = -v }\n}', 2, [
  [9, 9, ' '], [10, 12, '\n  '], [25, 27, '\n  '],
  [39, 40, '\n    '], [50, 51, '\n  '], [54, 54, '\n'],
]);
check('Package {name:"demo"\nentry:"demo.main"}', 2, [
  [9, 9, '\n  '], [14, 14, ' '], [20, 21, '\n  '],
  [27, 27, ' '], [38, 38, '\n'], [39, 39, '\n'],
], null, true);
check('fn next(n:u64)->u64\n requires n > 0\n{ n+1 }', 3, [
  [10, 10, ' '], [14, 14, ' '], [16, 16, ' '], [19, 21, '\n   '], [37, 38, '\n   '],
  [39, 39, ' '], [40, 40, ' '], [41, 42, '\n'], [43, 43, '\n'],
]);
check('fn x(){let a=-1;let b=2;let d:Vec<Vec<u8>>=[]}', 4, [
  [6, 6, ' '], [7, 7, '\n    '], [12, 12, ' '], [13, 13, ' '],
  [16, 16, '\n    '], [21, 21, ' '], [22, 22, ' '], [24, 24, '\n    '],
  [30, 30, ' '], [42, 42, ' '], [43, 43, ' '], [45, 45, '\n'], [46, 46, '\n'],
]);
check('fn x(){let name=r##"a\n// raw\n"##\n let b = """\n  !   \n """\n}', 4, [
  [6, 6, ' '], [7, 7, '\n    '], [15, 15, ' '],
  [16, 16, ' '], [32, 34, '\n    '], [59, 59, '\n'],
]);
check('fn main(){let x=1+}', 4, null);
console.log('Blood formatter matches reference edits, selections and source offsets.');
