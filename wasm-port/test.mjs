import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { invokeBlood, printReply, standardLibrary, projectSources, readsInput } from '../browser/host/compiler.js';

const path = process.argv[2] || '.build/port/blood.wasm';
const bytes = fs.readFileSync(path);
const mod = await WebAssembly.compile(path.endsWith('.gz') ? gunzipSync(bytes) : bytes);
assert.deepEqual(WebAssembly.Module.imports(mod), []);
const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const lib = standardLibrary(mod);
const run = (text, check = false, entry = 'app.main') => invokeBlood(mod, text, entry, check, lib);
const app = 'namespace app\n';
const simple = app + 'fn main() -> u64 { 40u64 + 2u64 }';
assert.equal(run(simple), 'value:42');
assert.equal(run(simple, true), 'checked');
// Reject damaged sections before resolving any user code. No fallback library.
assert.match(invokeBlood(mod, simple, 'app.main', false, lib.subarray(0, 3)), /^gap:truncated/);
assert.match(invokeBlood(mod, simple, 'app.main', false, lib.subarray(0, -1)), /^gap:invalid/);
const libraryCalls = app + `fn main() -> str {
    let count = std.num.parse_u64("42") ?? 0u64
    let m = Map.new<str, u64>()
    m.insert("books", count)
    let value = m.get_cloned("books") ?? 0u64
    let bytes = std.enc.hex_str("Blood")
    std.text.join(["books", std.json.encode(value), bytes], ":")
}`;
assert.equal(run(libraryCalls, true), 'checked');
assert.equal(run(libraryCalls), 'text:books:42:426c6f6f64');
function mismatch(source, entry, owner, unit, expected, found, text, check = true) {
  const raw = run(source, check, entry);
  const prefix = 'error:' + owner + ': type_mismatch ';
  assert.ok(raw.startsWith(prefix), raw);
  const evidence = JSON.parse(raw.slice(prefix.length));
  assert.equal(evidence.file, 'src/part' + unit + '.blood');
  assert.equal(evidence.expected, expected);
  assert.equal(evidence.found, found);
  const bytes = Buffer.from(source.split('\0')[unit], 'utf8');
  assert.equal(bytes.subarray(evidence.lo, evidence.hi).toString('utf8'), text);
}
for (const check of [false, true])
  mismatch(
    app + '// 🍀\nfn main() -> u64 { false }',
    'app.main',
    'app.main',
    0,
    'u64',
    'bool',
    'false',
    check,
  );
// The VM and the background checker must point at the same expression,
// even if a generic body lives in a separate unit after non-ASCII text.
const ownership = app + '// 🩸\nfn take<T>(move x: T) -> T {\n    let saved = move x\n    x\n}';
const broken = app + 'fn main() -> i32 { take(1i32) }\0' + ownership;
for (const check of [false, true]) {
  const raw = run(broken, check);
  assert.throws(() => printReply(raw, {}, [
    { path: 'src/main.blood', text: broken.split('\0')[0] },
    { path: 'src/owner.blood', text: ownership },
  ]), (error) => {
    assert.match(error.message, /use_after_move/);
    assert.equal(error.path, 'src/owner.blood');
    assert.equal(error.line, 5);
    assert.equal(ownership.slice(error.from, error.to), 'x');
    return true;
  });
}
const split = projectSources([
  { path: 'src/main.blood', text: app + 'fn main() -> u64 { twice(11) }' },
  { path: 'src/helper.blood', text: app + 'fn twice(n: u64) -> u64 { n*2 }' },
  { path: 'tests/not-run.blood', text: 'not a program' },
  { path: 'package.blood', text: 'Package { name: "test" }' },
]);
assert.equal(split.entry, 'app.main');
assert.equal(run(split.source), 'value:22');
assert.throws(() => projectSources([{ path: 'a.blood', text: 'x\0y' }]), /NUL/);
assert.equal(
  run(app + 'fn main() -> u64 { let n = 0u64; for i in 0u64..10u64 { n += i }; n }'),
  'value:45',
);
assert.equal(run(app + 'fn main() -> u8 { 6u8 }'), 'stdout:6:');
assert.equal(run(app + 'fn main() -> i32 { -47i32 }'), 'value:-47');
assert.equal(run(app + 'fn main() -> str { "Bonjour !" }'), 'text:Bonjour !');
assert.equal(run(app + 'fn main() -> str { let n = 2u64; "Café $n" }'), 'text:Café 2');
assert.equal(run(app + 'fn main() { assert 1u64 == 1u64 }'), 'ok:');
assert.match(run(app + 'fn main() { assert 1u64 == 2u64 }'), /^trap:/);
assert.equal(readsInput([{ path: 'a.blood', text: '// std.sys.Stdio.read_in()' }]), false);
assert.equal(readsInput([{ path: 'a.blood', text: 'std.sys.Stdio.read_in(mut b)?' }]), true);
const failure = [
  { path: 'src/main.blood', text: app + 'fn main() -> u64 { twice(11) }' },
  { path: 'src/helper.blood', text: app + 'fn twice(n: u64) -> u64 {\n n / 0\n}' },
];
const bad = run(projectSources(failure).source);
assert.throws(() => printReply(bad, {}, failure), { path: 'src/helper.blood', line: 3 });
const demo = ['catalog', 'math', 'main'].map((n) => read('../example/src/' + n + '.blood')).join('\0');
const catalog = demo.split('\0')[0];
mismatch(
  demo.replace('57_900_000', '"abc"'),
  'bloide.main',
  'bloide.planets',
  0,
  'u64',
  'str',
  '"abc"',
);
mismatch(
  demo.replace('Planet; 8', 'Planet; 9'),
  'bloide.main',
  'bloide.planets',
  0,
  '[bloide.Planet; 9]',
  '[bloide.Planet; 8]',
  catalog.slice(catalog.indexOf('[\n'), catalog.lastIndexOf(']') + 1),
);
const reply = run(demo, false, 'bloide.main');
let output = '';
assert.equal(printReply(reply, { output: (t) => (output += t) }), 0);
assert.match(output, /Earth  8 min 19 s/);
assert.match(output, /Neptune  4 h 11 min 0 s/);
assert.equal(run(simple), 'value:42');
console.log(
  'Blood WASM passed. No imports, correct diagnostics, multiple units, calls, loops, return values, stdout and isolated runs.',
);
