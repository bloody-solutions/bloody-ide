import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { projectSources } from './compiler.js';
import { debugBlood } from './wasm-debug.js';

const port = new URL('../../wasm-port/', import.meta.url);
const packaged = readdirSync(port).find((p) => /^blood-.*\.wasm\.gz$/.test(p));
const file = process.argv[2] || new URL(packaged || '../.build/port/blood.wasm', port);
const data = readFileSync(file);
const mod = await WebAssembly.compile(String(file).endsWith('.gz') ? gunzipSync(data) : data);
const lib = ['core', 'std', 'host', 'rt']
  .map((name) => readFileSync(new URL('guest/' + name + '.blood', port), 'utf8'))
  .join('\0');

const main = 'src/main.blood';
const helper = 'src/helper.blood';
const generic = `namespace app
fn identity<T>(move x: T) -> T {
    let saved = move x
    saved
}`;
const program = `namespace app
fn main() -> i32 {
    let a = identity(41i32)
    let b = identity(a + 1i32)
    b
}`;

async function debug(text, points, commands, definition = generic) {
  const input = projectSources([
    { path: main, text },
    { path: helper, text: definition },
  ]);
  const stops = [];
  let output = '';
  const host = {
    output: (s) => (output += s),
    async pause(info) {
      const next = commands[stops.length];
      assert.ok(next, 'Unexpected pause at ' + info.path + ':' + info.line);
      stops.push({ ...info, output });
      return typeof next === 'string' ? { command: next } : next;
    },
  };
  assert.equal(await debugBlood(input, host, mod, lib, points), 0);
  assert.equal(stops.length, commands.length);
  return { stops, output };
}
const locations = (stops) => stops.map(({ path, line }) => [path, line]);
const local = (stop, name) => stop.frames[0].locals.find((v) => v.name === name)?.value;

// With no breakpoint the VM stops at the first executable line. Step into
// the first specialisation and over the second, without losing the caller.
const run = await debug(program, [], ['step', 'over', 'out', 'over', 'continue']);
assert.deepEqual(locations(run.stops), [
  [main, 3],
  [helper, 3],
  [helper, 4],
  [main, 4],
  [main, 5],
]);
assert.deepEqual(run.stops[1].frames.map((f) => f.name), ['identity', 'main']);
assert.deepEqual(locations(run.stops[1].frames), [[helper, 3], [main, 3]]);
assert.equal(local(run.stops[1], 'x'), '41');
assert.equal(local(run.stops[2], 'saved'), '41');
assert.equal(local(run.stops[3], 'a'), '41');
assert.equal(local(run.stops[4], 'b'), '42');
assert.equal(run.output, '42\n');

// Resume with a new breakpoint in a different file, then remove it so the
// next call to the same generic function runs through to completion.
const changed = await debug(program, [{ path: main, line: 3 }], [
  { command: 'continue', breakpoints: [{ path: helper, line: 3 }] },
  { command: 'continue', breakpoints: [] },
]);
assert.deepEqual(locations(changed.stops), [[main, 3], [helper, 3]]);
assert.equal(changed.output, '42\n');

// Output must arrive before each pause. Neither resume nor the final VM
// reply may replay output already delivered by a previous pause.
const loop = String.raw`namespace app
pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    std.sys.Stdio.write_out("début\n")?
    for n in 1u64..5u64 {
        let v = identity(n)
        std.sys.Stdio.write_out("$v\n")?
    }
    std.sys.Stdio.write_out("fin\n")?
}`;
// Destruction of a local is not a second visit to its let binding.
const declarations = await debug(loop, [{ path: main, line: 5 }], Array(4).fill('continue'));
assert.deepEqual(declarations.stops.map((s) => local(s, 'n')), ['1', '2', '3', '4']);
const repeated = await debug(loop, [{ path: main, line: 6 }], Array(4).fill('continue'));
let expected = 'début\n';
for (const [i, stop] of repeated.stops.entries()) {
  assert.equal(stop.path, main);
  assert.equal(stop.line, 6);
  assert.equal(local(stop, 'v'), String(i + 1));
  assert.equal(stop.output, expected);
  expected += String(i + 1) + '\n';
}
assert.equal(repeated.output, expected + 'fin\n');

await assert.rejects(
  debug('namespace app\nfn main() { assert false }', [], ['continue']),
  /assertion_failed/,
);
await assert.rejects(debug(program, [], [], generic.replace('move x: T', 'x: T')), {
  path: helper,
  line: 3,
  message: /moved_read_param/,
});
console.log('Blood WASM debugging, breakpoints, stepping, stack, locals, output and traps passed.');
