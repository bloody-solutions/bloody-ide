import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { runBloodTests } from './wasm-tests.js';

const port = new URL('../../wasm-port/', import.meta.url);
const packaged = readdirSync(port).find((p) => /^blood-.*\.wasm\.gz$/.test(p));
const file = process.argv[2] || new URL(packaged || '../.build/port/blood.wasm', port);
const data = readFileSync(file);
const mod = await WebAssembly.compile(String(file).endsWith('.gz') ? gunzipSync(data) : data);
const lib = ['core', 'std', 'host', 'rt', 'tape']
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
assert.match(params.log, /seed: u64/);

// Same source, seeds and replay tokens as Blood 0.0.26 test --engine vm.
// The first non-zero draw is 3. Blood's own shrinker reduces it to 1.
const inputs = `namespace checks
test "ring" (seed: u64) { assert seed < 8u64 }
test "inputs" (seed: u64, x: i32, b: bool, bytes: [u8; 3], mut t: std.Tape) {
    assert seed < 8u64
    assert t.pick(7u64) < 7u64
}
@seed(42)
@trials(12)
prop "small" (x: u8, b: bool) where x > 0u8 { assert x != 0u8 }
@skip("later")
prop "skip" (x: i32) { assert false }
test "ring failure" (seed: u64) { assert seed != 5u64 }
@seed(42)
@trials(12)
prop "counterexample" (x: u8) { assert x == 0u8 }
@trials(3)
prop "reject" (x: u8) where x != x { assert false }
prop "default" { assert Gen.below(4) < 4 }
test "still runs" { assert true }`;
const checks = await suite({ 'tests/inputs.blood': inputs }, 1);
assert.match(checks.log, /pass  ring · 8 cases/);
assert.match(checks.log, /pass  inputs · 8 cases/);
assert.match(checks.log, /pass  small · 12 trials/);
assert.match(checks.log, /skip  skip/);
assert.match(checks.log, /6 cases · seed 5/);
assert.match(checks.log, /2 trials · seed 42/);
assert.match(checks.log, /Original  bt1_21_checks.counterexample_42_3/);
assert.match(checks.log, /Reduced   bt1_21_checks.counterexample_42_1/);
assert.match(checks.log, /all 100 trial.*rejected/);
assert.match(checks.log, /pass  default · 100 trials/);
assert.match(checks.log, /5 passed, 3 failed, 1 skipped/);
assert.deepEqual(checks.diagnostics.map(e => inputs.slice(e.from, e.to)),
  ['"ring failure"', '"counterexample"', '"reject"']);
// Check that we neither round a seed to 53 bits nor lose a real failure
// after a reject. The generator should honour nested container bounds too.
const extended = await suite({ 'tests/nested.blood': `namespace checks
@seed(18446744073709551615)
@trials(12)
prop "big" (x: u64) { assert x == 0u64 }
@trials(4)
prop "reject then fail" (x: bool) { Gen.reject(); assert false }
@trials(8)
prop "nested" (xs: Vec<Option<u8>>, s: str) { assert xs.len() <= 16; assert s.len() <= 128 }
struct Check { n: u64 }
impl std.Draw for Check {
    fn draw(mut t: std.Tape) -> Self { Check { n: t.pick(8) } }
}
impl std.Show for Check {
    fn show(x: Check, mut out: str) { std.text.push_u64(mut out, x.n) }
}
@trials(10)
prop "custom" (x: Check) { assert x.n <= 7u64 }` }, 1);
assert.match(extended.log, /seed 18446744073709551615/);
assert.match(extended.log, /fail  reject then fail/);
assert.match(extended.log, /pass  nested · 8 trials/);
assert.match(extended.log, /pass  custom · 10 trials/);
assert.equal(extended.diagnostics.length, 2);

await assert.rejects(suite({ 'tests/syntax.blood': '\ntest "oops" { ' }, 1), {
  path: 'tests/syntax.blood',
  line: 2,
});

console.log('Blood WASM test discovery, isolation, generics, moves, seeded cases, properties and shrinking passed.');
