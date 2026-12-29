// Run with node browser/host/test-export.mjs, no browser or compiler needed.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseProject, execute } from './offline.js';
import { compileWasm, wasmTraps } from './to-wasm.js';

function build(src, entry) {
  const files = typeof src === 'string' ? [{ path: 'example.blood', text: src }] : src;
  const { bytes } = compileWasm(parseProject(files), entry);
  assert.ok(bytes instanceof Uint8Array);
  const mod = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(mod), []);
  return new WebAssembly.Instance(mod).exports;
}
function run(x) {
  const code = x.main();
  const output = new TextDecoder('utf-8', { fatal: true }).decode(
    new Uint8Array(x.memory.buffer, x.stdout.value, x.stdout_len.value),
  );
  return { code, output };
}
function exits(body, code) {
  assert.deepEqual(run(build('fn main() -> u8 { ' + body + ' }')), { code, output: '' }, body);
}
function traps(body, reason) {
  const x = build('fn main() { ' + body + ' }');
  assert.throws(() => x.main(), WebAssembly.RuntimeError, body);
  assert.match(wasmTraps[x.trap.value], reason, body);
}

const root = new URL('../../example/src/', import.meta.url);
const files = readdirSync(root).filter((name) => name.endsWith('.blood')).map((name) => ({
  path: 'src/' + name,
  text: readFileSync(new URL(name, root), 'utf8'),
}));
const entry = 'bloide.main';
let output = '';
const code = await execute({ files, entry }, { output: (s) => (output += s) });
assert.match(output, /Neptune  4 h 11 min 0 s/);
const demo = build(files, entry);
assert.deepEqual(run(demo), { code, output });
assert.deepEqual(run(demo), { code, output }); // stdout and heap reset

const fib = build(`
fn fib(n: u64) -> u64 {
  if n <= 1 { return n }
  fib(n - 1) + fib(n - 2)
}
pub fn main() -> u8 {
  let total = 0u64
  for i in 0u64..=6 { total += fib(i) }
  while total < 25 { total += 1 }
  total.to_u8()
}`);
assert.equal(fib.main(), 25);
exits('return 254u8', 254);
exits('let x = 4u8; { let x = 3u8; x += 8 }; x', 4);
exits('let x = 0u8; ' + 'x += 1;'.repeat(200) + ' x', 200);
exits('if true { return 3 } else { return 4 }', 3);
exits('let x = 0u8; for i in 250u8..=255 { x += 1 }; x', 6);
exits('let x = 0u8; for i in -3i8..=0 { x += 1 }; x', 4);
exits(`
  let n = 0u8
  for i in 0u64..5 {
    if i == 0 { continue }
    for j in 0u64..5 { if j == 3 { break }; if j == 2 { continue }; n += 1 }
  }
  n`, 8);
exits('let n = 0u8; loop { n += 1; if n < 4 { continue }; break }; n', 4);
exits('let a = [5u8, 2u8, 1u8]; a[1] + a[0]', 7);
exits('if false && (1u8 / 0 > 0) || true { 1 } else { 2 }', 1);
exits('(-1i64).to_u8()', 255);
exits('(4u64 >> 1u32).to_u8()', 2);
exits('~1u8', 254);
exits('129u8 << 1', 2);
exits('(-128i8 >> 1).to_u8()', 192);
const limits = build(`
const MAX: u64 = 18446744073709551615u64
fn main() {
  let n = -9223372036854775808i64
  let flag = true
  std.sys.Stdio.write_out("🚀 $MAX $n $flag! 阿")?
}`);
assert.equal(run(limits).output, '🚀 18446744073709551615 -9223372036854775808 true! 阿');

traps('let x = 1u8 / 0', /zero/);
traps('assert false', /Assertion/);
traps('let x = 1u8 << 8', /Shift/);
traps('let x = [1u8, 2u8]; let y = x[2]', /Index/);
traps('while true {}', /step/);
traps('loop { std.sys.Stdio.write_out("1234567890")? }', /output/);
traps('loop { let x = "abcdefghijklmnopqrstuvwxy${true}" }', /memory/);
for (const expr of [
  '1u8 - 2', '255u8 + 1', '-128i8 % -1', '-128i8 - 1', '127i8 + 1', '-128i8 / -1', '65535u16 * 2',
  '4294967295u32 * 4294967295', '18446744073709551615u64 + 1', '9223372036854775807i64 + 1',
  '-9223372036854775808i64 % -1', '-9223372036854775808i64 - 1', '-9223372036854775808i64 / -1', '-9223372036854775808i64 * -1',
  '-1i64 * -9223372036854775808i64', '18446744073709551615u64 * 2', '9223372036854775807i64 * 2',
]) traps('let x = ' + expr, /overflow/);

for (const [source, expected] of [
  ['fn main() -> u8 { 256 }', /range/],
  ['fn main() -> u8 { return }', /return/],
  ['fn main() { let x: u8 = 2u64 }', /u8/],
  ['fn main() { let x = 3.14 }', /floating/],
  ['fn main() { std.sys.Fs.read("file")? }', /Fs/],
  ['fn main() { break }', /outside/],
  ['fn main() { loop { break 1u64 } }', /break/],
  ['fn main() { let a = 1u8 + 1i8 }', /u8/],
  ['fn main() { let x = missing }', /Unknown/],
  ['fn main() { let a = [1u8]; a[0] = 2 }', /assignment/],
  ['fn main() { ' + 'let _ = 1u64;'.repeat(10500) + ' }', /too large/],
  ['fn main() -> u8 { ' + '1 + '.repeat(5000) + '1u8 }', /nesting/],
]) {
  assert.throws(() => build(source), (e) =>
    e.path === 'example.blood' && e.line === 1 && expected.test(e.message));
}
// Exercise the encoder's byte bound without feeding megabytes into the lexer.
const large = parseProject([{ path: 'large.blood', text: 'fn main() { let s = "x" }' }]);
large.fns.get('main').body.statements[0].expr.parts[0] = 'a'.repeat(2 ** 21 + 1);
assert.throws(() => compileWasm(large), /2 MiB/);
console.log('Standalone Wasm demo, arithmetic, control flow, output, limits and refusals passed.');
