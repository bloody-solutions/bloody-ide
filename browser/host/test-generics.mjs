import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { colourBindings } from './bindings.js';
import { planSymbolRename } from './rename.js';
import { context } from './symbols.js';
import { records } from './wasm.js';

const pack = (path) => gzipSync(readFileSync(new URL(path, import.meta.url))).toString('base64');
globalThis.BLOOD_WASM = pack('../bloide.wasm');
globalThis.STD_INDEX = pack('../catalogue/std.json');
globalThis.PARSE_WASM = pack('../../parser/parse.wasm');

const src = `namespace bloide
fn proot<T>(tata: T) -> i32 {
    match Option.Some(tata) {
        .Some(x) => x
        .None => 0
    }
}
fn id<T: Clone>(move value: T) -> T { value }
fn main() {
    let a = id<Vec<Option<i32>>>(list)
    let b = id(42i32)
    let c = Option.Some(1u64)
    let d = Option<Vec<u64>>.None
    let pair: Pair<i32, Vec<str>> = make_pair()
    let result = pair.second
    let maybe = Some(b)
    if a < b { return }
}`;
const file = { text: src, path: 'src/math.blood' };
const files = [
  file,
  { path: 'src/pair.blood', text: 'namespace bloide\nstruct Pair<T, U> { first: T, second: U }' },
];
const data = records(src);
colourBindings(src, data);
function query(anchor) {
  const pos = src.indexOf(anchor);
  assert.notEqual(pos, -1, anchor);
  const model = context(file, files, src, data, pos);
  return {
    item: model.at(pos)?.item,
    suggestion: (name) => model.suggest(pos, '', true).find((s) => s.name === name),
  };
}
const param = query('T) -> i32').item;
assert.equal(param.pos, src.indexOf('T>'));
assert.equal(param.description, 'Type parameter of proot.');
assert.equal(query('tata)').item.type, 'T');
assert.equal(query('T { value').item.signature, 'T: Clone');
assert.equal(query('T) -> i32').suggestion('T').pos, param.pos);
assert.equal(query('a =').suggestion('T'), undefined);
const edits = planSymbolRename(files, param).prepare('Element');
assert.deepEqual([...edits.keys()], [file]);
assert.deepEqual(
  edits.get(file).map((e) => e.from),
  [param.pos, src.indexOf('T) -> i32')],
);

assert.equal(query('a =').item.type, 'Vec<Option<i32>>');
assert.equal(query('b =').item.type, 'i32');
assert.equal(query('c =').item.type, 'Option<u64>');
assert.equal(query('d =').item.type, 'Option<Vec<u64>>');
assert.equal(query('second').item.type, 'Vec<str>');
assert.equal(query('Some(b)').suggestion('Some').insertName, 'Option.Some');
assert.equal(query('Some(x)').item.qualified, 'std.Option.Some');
assert.equal(query('Some(tata)').suggestion('Some').qualified, 'std.Option.Some');
assert.equal(query('None\n').suggestion('None').qualified, 'std.Option.None');
assert.equal(query('None\n').suggestion('None').insertName, undefined);
for (const [anchor, tag] of [
  ['id<Vec', 3],
  ['T>(', 2],
  ['a < b', 14],
]) {
  const at = src.indexOf(anchor);
  assert.ok(
    data.some((value, i) => i % 3 === 0 && value === tag && data[i + 1] === at),
    anchor,
  );
}
console.log(
  'Scoped type parameters, generic calls, specialised fields and Option completions passed.',
);
