import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { runBloodTests } from './wasm-tests.js';

const port = new URL('../../wasm-port/', import.meta.url);
const packaged = readdirSync(port).find((p) => /^blood-.*\.wasm\.gz$/.test(p));
const file = process.argv[2] || new URL(packaged || '../.build/port/blood.wasm', port);
const data = readFileSync(file);
const mod = await WebAssembly.compile(String(file).endsWith('.gz') ? gunzipSync(data) : data);
const lib = ['core', 'std', 'host', 'rt']
  .map((name) => readFileSync(new URL('guest/' + name + '.blood', port), 'utf8'))
  .join('\0');

async function suite(files, expected) {
  const diagnostics = [];
  let log = '';
  const host = {
    output: (s) => (log += s),
    diagnostic: (e) => diagnostics.push(e),
  };
  const job = {
    files: Object.entries(files).map(([path, text]) => ({ path, text })),
    entry: 'ignored.main',
  };
  const result = await runBloodTests(job, host, mod, lib);
  assert.equal(result, expected, log);
  return { log, diagnostics };
}

// The two cases have the same decoded name but different namespaces. Neither
// a broken application entry nor text that looks like a test is a test root.
const fixtures = {
  'package.blood': 'Package { name: "spec", entry: "ignored.main" }',
  'src/box.blood': `namespace ratings
trait Rating { fn rate(x: Self) -> i32 }
impl Rating for i32 { fn rate(x: i32) -> i32 { x + 1i32 } }
fn score<T: Rating>(x: T) -> i32 { Rating.rate(x) }
enum Box<T> { Item(T) }
fn unbox<T>(move item: Box<T>) -> T { match item { .Item(y) => y } }
fn identity<T>(move x: T) -> T { x }
test "boxed.rating" { assert score(41i32) == 42i32 }`,
  'tests/box.blood': `namespace ratings
// test "comment" { assert false }
test "🩸 cross-file" { assert score(unbox(Box.Item(identity(41i32)))) == 42i32 }
@skip("later")
test "not yet" { assert false }
namespace more
test "boxed.rating" { assert true }`,
  'src/main.blood': 'namespace ignored\nfn main() { assert false }',
};
const ok = await suite(fixtures, 0);
assert.match(ok.log, /pass  🩸 cross-file/);
assert.equal(ok.log.match(/pass  boxed\.rating/g).length, 2);
assert.match(ok.log, /skip  not yet/);
assert.match(ok.log, /3 passed, 0 failed, 1 skipped/);
assert.deepEqual(ok.diagnostics, []);

// Failure must neither abort the remaining suite nor move diagnostics onto main.
const bad = `namespace ratings
test "bad trait" { assert score(true) == 42i32 }
test "moved value" { assert identity(1i32) == 1i32 }
test "still runs" { assert true }`;
const failures = await suite(
  {
    'src/box.blood': fixtures['src/box.blood'].split('test "')[0].replace('move x: T', 'x: T'),
    'tests/box.blood': bad,
  },
  1,
);
assert.match(failures.log, /tests\/box.blood:2 .*trait_impl/);
assert.match(failures.log, /src\/box.blood:7 .*moved_read_param/);
assert.match(failures.log, /pass  still runs/);
assert.match(failures.log, /1 passed, 2 failed/);
assert.equal(failures.diagnostics.length, 2);
const moved = await suite(
  {
    'src/lib.blood': 'fn f<T>(move x: T) -> T { let y = move x; x }',
    'tests/only.blood': 'test "bad move" { assert f(true) }',
  },
  1,
);
assert.match(moved.log, /use_after_move/);

const spec = `// 🩸
test "é: wrong type" { assert 1i32 == "2" }
test "failure" { assert false }
test "later" { assert true }`;
const only = await suite({ 'tests/only.blood': spec }, 1);
assert.match(only.log, /Type mismatch/);
assert.match(only.log, /Blood VM trap/);
assert.match(only.log, /1 passed, 2 failed/);
const [mismatch, trap] = only.diagnostics;
assert.equal(mismatch.line, 2);
assert.equal(mismatch.mismatch.expected, 'i32');
assert.equal(mismatch.mismatch.found, 'str');
assert.equal(trap.line, 3);
assert.equal(spec.slice(trap.from, trap.to), '"failure"');
const empty = await suite({ 'src/main.blood': 'fn main() { assert false }' }, 2);
assert.match(empty.log, /0 passed, 0 failed, 0 skipped/);
// Force discovery to grow its response buffer. All cases remain skipped.
const skipped = Array.from(
  { length: 64 },
  (_, i) => '@skip("later") test "number ' + i + '" { assert false }',
).join('\n');
const pending = await suite({ 'many_spec.blood': skipped }, 2);
assert.match(pending.log, /0 passed, 0 failed, 64 skipped/);
const params = await suite({ 'params_tests.blood': 'test "each"(n: i32) { assert n == n }' }, 1);
assert.match(params.log, /parameterised tests require the native Blood test runner/);
await assert.rejects(suite({ 'tests/syntax.blood': '\ntest "oops" { ' }, 1), {
  path: 'tests/syntax.blood',
  line: 2,
});

console.log('Blood WASM test discovery, isolation, diagnostics, generic enums, traits and moves passed.');
