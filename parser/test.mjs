import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const module = new WebAssembly.Module(readFileSync(new URL('./parse.wasm', import.meta.url)))
const e = new WebAssembly.Instance(module).exports
e.__wasm_call_ctors?.()

function parse(code, mode = 'parse') {
  const b = new TextEncoder().encode(code)
  const cap = 65536
  const n = Math.max(b.length, 1)
  const i = e.blood_alloc(n, 16)
  const o = e.blood_alloc(cap, 16)
  assert(i && o)
  try {
    new Uint8Array(e.memory.buffer, i, b.length).set(b)
    const length = e[mode](i, b.length, o, cap)
    assert(length > 0 && length <= cap)
    return JSON.parse(new TextDecoder().decode(new Uint8Array(e.memory.buffer, o, length)))
  } finally {
    e.blood_free(o, cap)
    e.blood_free(i, n)
  }
}

assert.deepEqual(parse('namespace foo\npub fn main() {}\n'), [])
assert.deepEqual(parse(''), [])
assert.deepEqual(parse('Package { name: "test" }', 'parse_manifest'), [])
assert.equal(parse('Package { name: }', 'parse_manifest').length, 1)
assert.match(parse('fn f() { let mut n = 1 }')[0].message, /let mut/)
assert.match(parse('fn f() { let n = 1')[0].message, /missing/)
assert.equal(parse('const M: str = "é"; bogus Foo {}')[0].start, 21)
assert.equal(parse('fn broken() { let x = }').length, 1)
for (let i=0; i<200; i++) {
  assert.deepEqual(parse('pub fn add(a: u64, b: u64) -> u64 { a + b }'), [])
  assert.equal(parse('fn broken( {').length, 1)
}
for (const filename of process.argv.slice(2)) {
  const data = readFileSync(filename, 'utf8')
  assert.deepEqual(parse(data, /(?:^|\/)(?:package|workspace)\.blood$/i.test(filename) ? 'parse_manifest' : 'parse'), [], filename)
}
console.log('Blood parser tests passed')
