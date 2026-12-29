import { execute } from './offline.js';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../../example/', import.meta.url));
const example = readdirSync(root, { recursive: true })
  .filter((p) => p.endsWith('.blood'))
  .map((p) => ({
    path: p.replaceAll('\\', '/'),
    text: readFileSync(join(root, p), 'utf8'),
  }));
const fixture = { files: example, entry: 'bloide.main' };
async function run(source, options = {}, host = {}) {
  const files = typeof source === 'string' ? [{ path: 'demo.blood', text: source }] : source.files;
  const output = { stdout: '', stderr: '' };
  const code = await execute(
    { mode: 'run', files, entry: source.entry, ...options },
    {
      output(text, stream = 'stdout') {
        output[stream] += text;
      },
      ...host,
    },
  );
  return { code, ...output };
}
const result = await run(fixture);
assert.equal(result.code, 0);
assert.match(result.stdout, /Earth  8 min 19 s/);
assert.match(result.stdout, /Neptune  4 h 11 min 0 s/);
const tests = await run(fixture, { mode: 'test' });
assert.equal(tests.code, 0);
assert.match(tests.stdout, /3 passed, 0 failed/);
const failures = await run('test "oops" { assert 1 == 2 }', { mode: 'test' });
assert.equal(failures.code, 1);
assert.match(failures.stderr, /demo.blood:1/);
assert.equal((await run('fn main() {}', { mode: 'test' })).code, 2);
assert.equal(
  (
    await run(
      String.raw`namespace hello
pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    std.sys.Stdio.write_out("Hello, Blood!\n")?
}`,
      { entry: 'hello.main' },
    )
  ).stdout,
  'Hello, Blood!\n',
);

const stops = [];
const commands = ['step', 'over', 'out', 'continue', 'continue'];
const breakpoint = { path: 'src/main.blood', line: 14 };
const second = { path: 'src/main.blood', line: 26 };
const runtime = await run(
  fixture,
  { mode: 'debug', breakpoints: [breakpoint] },
  {
    async pause(info) {
      stops.push(info);
      assert.ok(stops.length <= 5);
      return { command: commands.shift(), breakpoints: stops.length === 4 ? [second] : [] };
    },
  },
);
assert.equal(runtime.stdout, result.stdout);
assert.deepEqual(
  stops.map((p) => p.frames[0].name),
  ['travel_time', 'nearest_second', 'nearest_second', 'travel_time', 'describe'],
);
assert.deepEqual(
  stops[0].frames.map((x) => x.name),
  ['travel_time', 'describe', 'main'],
);
const main = example.find((f) => f.path === 'src/main.blood').text;
assert.deepEqual(stops[0].frames[0].locals.at(-1), {
  name: 'light_speed',
  value: '299792',
  line: 13,
  from: main.indexOf('light_speed'),
});
const planets = stops[0].frames.map((frame) => frame.locals.find((x) => x.name === 'planet'));
assert.deepEqual(
  planets.map((x) => x.line),
  [12, 24, 38],
);
assert.equal(new Set(planets.map((x) => x.from)).size, 3);
for (const local of planets) assert.equal(main.slice(local.from, local.from + 6), 'planet');
assert.equal(stops[1].path, 'src/math.blood');
assert.equal(stops[3].line, 16);
assert.equal(stops[4].line, 26);

// Hover over the same binding on successive iterations. Earlier snapshots
// must not change when the loop progresses to another planet.
const snapshots = [];
await run(
  fixture,
  { mode: 'debug', breakpoints: [{ path: 'src/main.blood', line: 39 }] },
  {
    pause: async ({ frames }) => {
      snapshots.push(frames[0].locals[0]);
      return { command: 'continue' };
    },
  },
);
assert.equal(snapshots.length, 8);
assert.equal(snapshots[0].children[0].value, '"Mercury"');
assert.deepEqual(snapshots[2], {
  name: 'planet',
  value: 'Planet { name: "Earth", distance_km: 149600000 }',
  line: 38,
  from: main.indexOf('planet in planets()'),
  children: [
    { name: 'name', value: '"Earth"' },
    { name: 'distance_km', value: '149600000' },
  ],
});

const nested = `fn main() {
  let title = "🌍"
  let a = 0
  if true {
    let a = [[0, 9007199254740993u64]]
    assert true
  }
  assert a == 0
}`;
const shadowed = [];
await run(
  nested,
  { mode: 'debug', breakpoints: [6, 8].map((line) => ({ path: 'demo.blood', line })) },
  {
    pause: async ({ frames }) => {
      shadowed.push(frames[0].locals.find((x) => x.name === 'a'));
      return { command: 'continue' };
    },
  },
);
assert.equal(shadowed[0].from, nested.indexOf('a = [['));
assert.deepEqual(shadowed[0].children[0].children, [
  { name: '0', value: '0' },
  { name: '1', value: '9007199254740993' },
]);
assert.equal(shadowed[1].from, nested.indexOf('a = 0'));
assert.equal(shadowed[1].value, '0');

await run(
  `fn main() {
  let values = []
  for i in 0..64 { values.push(values) }
  assert true
}`,
  { mode: 'debug', breakpoints: [{ path: 'demo.blood', line: 4 }] },
  {
    pause: async ({ frames }) => {
      const root = frames[0].locals[0];
      assert.ok(root.value.length <= 800);
      assert.ok(root.value.includes('…'));
      assert.ok(JSON.stringify(frames).length < 200000);
      return { command: 'continue' };
    },
  },
);
let paused = 0;
await run(
  'pub fn main() { let n = 1 }',
  { mode: 'debug' },
  {
    pause: async () => {
      paused++;
      return { command: 'continue' };
    },
  },
);
assert.equal(paused, 1);

assert.equal(
  (
    await run(`fn fib(n:u64) -> u64 {
  if n <= 1 { return n }
  fib(n-1) + fib(n-2)
}
pub fn main() -> u8 {
  let total = 0
  for i in 0..=6 { total += fib(i) }
  while total < 25 { total += 1 }
  total.to_u8()
}`)
  ).code,
  25,
);
const input = await run(
  `pub fn main() {
  let buf = std.bytes.Bytes.new()
  let n = std.sys.Stdio.read_in(mut buf)?
  let message = buf.to_str()?
  std.sys.Stdio.eprintln("read $n")
  std.sys.Stdio.write_out(message)?
}`,
  {},
  { input: async () => 'âmber\n' },
);
assert.deepEqual(input, { code: 0, stdout: 'âmber\n', stderr: 'read 7\n' });
assert.equal(
  (
    await run(`const N:u64 = 18446744073709551615u64
fn main() {
  let values: Vec<u64> = []
  values.push(N)
  assert values[0] == N
  let a = ""
  a.push("ok")
  std.sys.Stdio.write_out(a)?
}`)
  ).stdout,
  'ok',
);
await assert.rejects(
  run('fn main() {\n let x = 3 / 0\n}'),
  (e) => e.path === 'demo.blood' && e.line === 2 && /zero/.test(e.message),
);
await assert.rejects(run('fn main() { std.sys.Fs.read("file")? }'), /native Blood compiler/);
await assert.rejects(run('fn main() { let n: u8 = 256 }'), /u8 range/);
await assert.rejects(run('fn main() { let a = [1]\n let b = a[1] }'), /Index outside/);

const generic = `fn proot<T>(move tata: Option<T>, move fallback: T) -> T {
  match tata {
    .Some(x) => x
    .None => fallback
  }
}`;
const optionTests = await run(
  `${generic}
struct Pair<A, B> { first: A, second: B }
fn first_value<A,B>(move p: Pair<A,B>) -> A { p.first }
fn pair<A,B>(move first: A, move second: B) -> Pair<A,B> {
  Pair<A,B> { first, second }
}
fn identity<A>(move x: A) -> A { x }
fn forward<T>(move x: T) -> T { identity<T>(x) }
fn first<A, B>(move x: A, y: B) -> A { x }
test "infer independently" {
  assert proot(Option.Some(42i32), 0i32) == 42
  assert proot(Option.None, "missing") == "missing"
  assert first<i32, str>(forward(6i32), "y") == 6
  assert proot<i32>(Option.None, 7i32) == 7
}
test "nested options" {
  let a = identity<Option<i32>>(Option.Some(12))
  let b: Option<Option<i32>> = Option.Some(a)
  let c = proot(b, Option<i32>.None)
  assert proot(c, 0i32) == 12
  assert proot(.Some(4i32), 0i32) == 4
}
test "generic structs" {
  let a = Pair<i32, str> { first: 12, second: "ok" }
  assert a.second == "ok" && first_value(a) == 12
  let b = Pair { first: "hello", second: false }
  assert first_value<str, bool>(b) == "hello"
  let c: Option<i32>=first_value(pair(Option.Some(7i32), "y"))
  assert proot(c, 0i32) == 7
}
test "guard, wildcard and shadowing" {
  let v = 1
  let n = match std.Option.Some(11) {
    .Some(v) if v < 5 => 0
    Option.Some { value: v } => { v + 1 }
    _ => 99
  }
  assert n == 12 && v == 1
  assert 1<2 && 8 >> 2 == 2
}`,
  { mode: 'test' },
);
assert.equal(optionTests.code, 0, optionTests.stderr);
assert.match(optionTests.stdout, /4 passed, 0 failed/);
const matched = [];
await run(
  generic + '\nfn main() { assert proot(Option.Some(42i32), 0i32) == 42 }',
  { mode: 'debug', breakpoints: [{ path: 'demo.blood', line: 3 }] },
  {
    pause: async ({ frames }) => {
      matched.push(frames[0].locals.at(-1));
      return { command: 'continue' };
    },
  },
);
assert.deepEqual(matched, [{ name: 'x', value: '42', line: 3, from: generic.indexOf('x)') }]);
const original = `fn proot<T>(tata: T) -> i32 {
  match Some(tata) {
    .Some(x) => x
    .None => 0
  }
}
fn main() { proot(42i32) }`;
await assert.rejects(
  run(original),
  (e) => e.line === 2 && original.slice(e.from, e.to) === 'Some' && /Option\.Some/.test(e.message),
);
await assert.rejects(
  run(original.replace('match Some', 'match Option.Some')),
  /Expected i32, found type parameter T/,
);
await run({
  files: [
    { path: 'src/math.blood', text: 'namespace app\nfn Some(x: i32) -> i32 { x }' },
    { path: 'src/main.blood', text: 'namespace app\nfn main() { assert Some(9i32) == 9 }' },
  ],
});
await assert.rejects(
  run(generic + '\nfn main() { proot(Option.Some(1i32), "x") }'),
  /Expected i32 for T, found str/,
);
await assert.rejects(run(generic + '\nfn main() { proot<u8>(Option.None, 256) }'), /u8 range/);
await assert.rejects(
  run(generic + '\nfn main() { proot<i32, i32>(.None, 42) }'),
  /Expected 1 type argument/,
);
await assert.rejects(run('fn main() { match Option.None { .Some(x) => x } }'), /must cover/);
await assert.rejects(
  run('struct Holder<T> { value: T }\nfn main() { Holder<i32> { value: "bad" } }'),
  /Expected i32 for T/,
);
console.log(
  'Offline execution, generic functions, Option matches, stepping, stack, input and error checks passed',
);
