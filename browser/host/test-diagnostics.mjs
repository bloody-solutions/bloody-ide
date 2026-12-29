import assert from 'node:assert/strict';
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
  failure('error:unbound_name (banana)', [{ path: 'x.blood', text: 'fn main() { "banana" }' }]).path,
  undefined,
);
console.log(
  'Compiler diagnostics passed for missing entry points, scoped UTF-16 ranges and ambiguous names.',
);

const typed = { path: 'src/real.blood', text: 'namespace demo\n// 🩸\nfn value() -> u64 { false }' };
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
