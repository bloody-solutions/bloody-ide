import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { failureProblem, optionProblems } from './diagnostics.js';
import { printReply } from './compiler.js';
import { applicationSource } from './source-path.js';

function failure(reply, units = []) {
  try {
    printReply(reply, {}, units);
  } catch (error) {
    return error;
  }
  assert.fail('Expected a diagnostic for ' + reply);
}

function checkRange(reply, units, file, word) {
  const { path, line, from, to, message } = failure('error:' + reply, units);
  const pos = file.text.lastIndexOf(word);
  assert.notEqual(pos, -1);
  assert.equal(path, file.path);
  assert.equal(line, file.text.slice(0, pos).split('\n').length);
  assert.equal(from, pos);
  assert.equal(to, pos + word.length);
  if (reply.endsWith('type_mismatch')) assert.match(message, /Type mismatch in app\./);
  else assert.equal(message, 'Blood · ' + reply);
}

assert.ok(applicationSource('src/main.blood'));
for (const path of [
  'tests/demo.blood',
  'package.blood',
  'pkg/workspace.blood',
  'foo_spec.blood',
  'foo_tests.blood',
  'README.md',
])
  assert.equal(applicationSource(path), false, path);

for (const name of ['main', 'bloide.main', 'app.tools.launch_1']) {
  const error = failure('gap:entry ' + name + ' not found');
  assert.equal(error.missingEntry, name);
  assert.equal(error.message, 'Entry point ' + name + ' was not found.');
}
assert.match(failure('gap:unsupported return value').message, /^Unsupported in Blood WASM/);
assert.equal(failure('trap:overflow').message, 'Blood VM trap · overflow');
const caller = {
  path: 'src/main.blood',
  text: 'namespace app\nfn main() -> u64 { twice(11) }',
};
const helper = {
  path: 'src/math.blood',
  text: `namespace app
fn ignored() -> u64 { 2 / 0u64 }
fn twice(n: u64) -> u64
  needs { std.sys.Stdio }
  fails { std.sys.IoError }
{
  // n / 0u64
  if n > 0 { let s = "🩸" }
  n / 0u64
}
fn ignored_too() -> u64 { 1 / 0 }`,
};
const other = {
  path: 'src/other.blood',
  text: 'namespace other\nfn twice(n: u64) -> u64 { n / 0u64 }',
};
const units = [caller, helper, other];
checkRange(
  'app.twice: invalid_operator (integer division by zero (`/ 0` always traps))',
  units,
  helper,
  '/ 0u64',
);
checkRange('app.twice: type_mismatch', units, helper, 'twice');
checkRange('app.main: type_mismatch', units, caller, 'main');
const reference = {
  path: 'src/show.blood',
  text: `namespace app
fn before() { old.dictance_km }
fn show() {
  let s = "🩸 std.unknown"
  // std.unknown
  let x = std.unknown()
  planet.dictance_km
  std.sys.Stdio.writ_out("hi")
  Thing { nmae: 1 }
  "🩸 \${descrbe(planet)} \${planet.title} $missing"
}`,
};
for (const [msg, word] of [
  ['unbound_name (std.unknown)', 'std.unknown'],
  ['app.show: unknown_field (dictance_km)', 'dictance_km'],
  ['app.show: dot_call (writ_out)', 'writ_out'],
  ['app.show: extra_struct_field (nmae)', 'nmae'],
  ['unbound_name (descrbe)', 'descrbe'],
  ['unbound_name (missing)', 'missing'],
  ['app.show: unknown_field (title)', 'title'],
])
  checkRange(msg, [reference], reference, word);

// Repeated names with no unique enclosing function must stay unlinked.
assert.equal(failure('error:unbound_name (twice)', units).path, undefined);
assert.equal(failure('error:missing.twice: type_mismatch', units).path, undefined);
assert.equal(
  failure('error:app.main: type_mismatch', [caller, { ...caller, path: 'dup.blood' }]).path,
  undefined,
);
assert.equal(
  failure('error:unbound_name (banana)', [{ path: 'x.blood', text: 'fn main() { "banana" }' }])
    .path,
  undefined,
);
console.log(
  'Compiler diagnostics passed for missing entry points, scoped UTF-16 ranges and ambiguous names.',
);

const typed = {
  path: 'src/real.blood',
  text: 'namespace demo\n// 🩸\nfn value() -> u64 { false }',
};
const byteAt = Buffer.byteLength(typed.text.split('false')[0]);
const evidence = {
  expected: 'u64',
  found: 'bool',
  file: 'src/part1.blood',
  lo: byteAt,
  hi: byteAt + 5,
};
const mismatch = (extra = {}) =>
  failure('error:demo.value: type_mismatch ' + JSON.stringify({ ...evidence, ...extra }), [
    other,
    typed,
  ]);
const wrong = mismatch();
assert.match(wrong.message, /Expected u64, found bool/);
assert.match(wrong.message, /return type/);
assert.equal(wrong.line, 3);
assert.equal(wrong.path, typed.path);
assert.equal(typed.text.slice(wrong.from, wrong.to), 'false');
assert.equal(mismatch({ file: 'src/part100.blood' }).from, typed.text.indexOf('value'));
assert.equal(mismatch({ lo: byteAt + 5, hi: byteAt }).from, typed.text.indexOf('value'));
assert.equal(mismatch({ hi: 99999 }).from, typed.text.indexOf('value'));
assert.equal(
  mismatch({ lo: Buffer.byteLength(typed.text.split('🩸')[0]) + 1 }).from,
  typed.text.indexOf('value'),
);
assert.match(
  mismatch({ expected: '[Planet; 8]', found: '[Planet; 7]' }).message,
  /Add 1 item or change the declared array length to 7/,
);
assert.match(mismatch({ expected: '[Planet; 7]', found: '[Planet; 9]' }).message, /Remove 2 items/);
assert.match(mismatch({ detail: 'Specific compiler hint' }).message, /Specific compiler hint/);
assert.doesNotMatch(mismatch({ expected: '[u64; 8]', found: '[Planet; 7]' }).message, /Add 1 item/);
console.log('Blood type evidence, Unicode and invalid byte ranges passed.');
const planets = {
  path: 'src/catalog.blood',
  text: 'namespace bloide\nfn planets() -> [Planet; 1] { [Planet {}, Planet {}] }',
};
const extent = {
  expected: '[Planet; 1]',
  found: '[Planet; 2]',
  file: 'src/part0.blood',
  lo: planets.text.indexOf('[Planet {'),
  hi: planets.text.lastIndexOf(']') + 1,
};
const array = failure('error:bloide.planets: type_mismatch ' + JSON.stringify(extent), [planets]);
assert.equal(planets.text.slice(array.from, array.to), '1');
assert.deepEqual(array.mismatch.correction, { before: '1', after: '2' });

// Option calls are resolved independently of the entry point, including in
// tests. Reuse Blood's parser for the distinction between calls and patterns.
const pack = (path) => gzipSync(readFileSync(new URL(path, import.meta.url))).toString('base64');
globalThis.BLOOD_WASM = pack('../bloide.wasm');
globalThis.PARSE_WASM = pack('../../parser/parse.wasm');
const sample = {
  path: 'src/math.blood',
  text: `namespace app
// 🩸 Some(tata)
fn proot<T>(tata: T) -> i32 {
  match Some(tata) {
    .Some(x) => x
    .None => 0
  }
}`,
};
const [issue, ...rest] = optionProblems(sample, [caller, sample]);
assert.equal(rest.length, 0);
assert.equal(issue.line, 4);
assert.equal(issue.from, sample.text.indexOf('Some(tata) {'));
assert.equal(sample.text.slice(issue.from, issue.to), 'Some');
assert.match(issue.actions[0].name, /Option\.Some/);
const err = failure('error:unbound_name (Some)', [caller, sample]);
assert.equal(err.from, issue.from);
assert.equal(err.unbound, 'Some');
const reported = failureProblem({ unbound: err.unbound }, [caller, sample]);
assert.equal(reported.path, sample.path);
assert.equal(reported.from, issue.from);
assert.equal(reported.actions[0].name, issue.actions[0].name);
issue.actions[0].apply(
  {
    state: { doc: sample.text + ' ' },
    dispatch: () => assert.fail('A stale fix must not edit the document'),
  },
  issue.from,
  issue.to,
);

function checkOptions(text) {
  const file = { path: 'tests/examples.blood', text };
  return optionProblems(file, [file]);
}
for (const source of [
  'fn f(x: Option<i32>) -> i32 { match x { Some(y) => y, None => 0 } }',
  'fn f() { let x: Option<i32> = .Some(1) }',
  'fn f() { let x = std.Option<i32>.Some(1) }',
  'fn f() { other.Some(1) }',
  'fn f() { let s = "Some(1)" } // Some(2)',
  'fn f(Some: fn(i32) -> i32) { Some(2) }',
  'fn f() { let Some = make(); Some(2) }',
  'fn f() { let f = |Some| Some(2) }',
  'fn Some(x: i32) -> i32 { x } fn main() { Some(1) }',
  'fn f() { Some(',
])
  assert.deepEqual(checkOptions(source), [], source);

const nested = checkOptions('test "repeated" { Some(Some(1))\n"🩸 ${Some(2)}" }');
assert.deepEqual(
  nested.map((d) => d.line),
  [1, 1, 2],
);
assert.ok(nested[0].from < nested[1].from);
const custom = { path: 'src/own.blood', text: 'namespace app\nfn Some(x: i32) -> i32 { x }' };
assert.deepEqual(optionProblems(sample, [custom, sample]), []);
custom.text = custom.text.replace('namespace app', 'namespace elsewhere');
assert.equal(optionProblems(sample, [custom, sample]).length, 1);
sample.text = sample.text.replace('match Some', 'match Option.Some');
assert.deepEqual(optionProblems(sample, [custom, sample]), []);
console.log('Scoped Option fixes, patterns, interpolation, UTF-16 and stale revisions passed.');
