import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { context } from './symbols.js';
import { planSymbolRename } from './rename.js';

const pack = (path) => gzipSync(readFileSync(new URL(path, import.meta.url))).toString('base64');
globalThis.BLOOD_WASM = pack('../bloide.wasm');
globalThis.STD_INDEX = pack('../catalogue/std.json');
globalThis.PARSE_WASM = pack('../../parser/parse.wasm');

function project(...sources) {
  const files = sources.map((text, i) => ({ path: 'src/' + i + '.blood', text }));
  function plan(i, anchor) {
    const file = files[i],
      pos = file.text.indexOf(anchor);
    assert.ok(pos >= 0, anchor);
    const hit = context(file, files, file.text, null, pos).at(pos);
    return planSymbolRename(files, hit?.item);
  }
  function edit(i, anchor, name) {
    const changes = plan(i, anchor).prepare(name);
    return files.map((f) =>
      (changes.get(f) || []).reduceRight(
        (s, edit) => s.slice(0, edit.from) + edit.insert + s.slice(edit.to),
        f.text,
      ),
    );
  }
  return { files, plan, edit };
}

// Identical words in a sibling namespace, a quoted literal and a comment
// are independent. Qualified calls in other namespaces are references.
const units = project(
  'namespace dawn\npub fn rise() {}',
  'namespace dusk\nfn rise() { dawn.rise() }',
  'namespace dawn\nfn act() { rise() } // rise\nfn rising() { "rise" }',
);
assert.deepEqual(units.edit(1, 'rise() }', 'lift'), [
  'namespace dawn\npub fn lift() {}',
  'namespace dusk\nfn rise() { dawn.lift() }',
  'namespace dawn\nfn act() { lift() } // rise\nfn rising() { "rise" }',
]);
const many = project('fn run() {}', 'fn more() {\n' + 'run()\n'.repeat(650) + '}');
assert.equal(many.plan(0, 'run').prepare('launch').get(many.files[1]).length, 650);

const shadow = project(
  [
    'fn show(x: u64) {',
    '  if true {',
    '    let x = x + 1',
    '    let y = "$x"',
    '  }',
    '  "🩸 x $$x $x ${f(x)}"',
    '}',
  ].join('\n'),
);
assert.equal(
  shadow.edit(0, 'x:', 'outer')[0],
  shadow.files[0].text
    .replace('x:', 'outer:')
    .replace('= x +', '= outer +')
    .replace('$x ${f(x)}', '$outer ${f(outer)}'),
);
assert.equal(
  shadow.edit(0, 'x =', 'inner')[0],
  shadow.files[0].text.replace('let x', 'let inner').replace('"$x"', '"$inner"'),
);

const fields = project(
  'struct Pair { x: u64 }\nstruct Other { x: u64 }',
  'fn example(x: u64) -> Pair { Pair { x } }',
  'fn other(p: Other) { p.x }',
);
assert.deepEqual(fields.edit(0, 'x:', 'left'), [
  'struct Pair { left: u64 }\nstruct Other { x: u64 }',
  'fn example(x: u64) -> Pair { Pair { left: x } }',
  fields.files[2].text,
]);
assert.equal(fields.edit(1, 'x:', 'n')[1], 'fn example(n: u64) -> Pair { Pair { x: n } }');

const variant = project(
  'enum Colour { Red, Blue }',
  'fn colour() -> Colour { .Red }',
  'fn sample() { Colour.Red }',
);
assert.deepEqual(variant.edit(0, 'Red', 'Ruby'), [
  'enum Colour { Ruby, Blue }',
  'fn colour() -> Colour { .Ruby }',
  'fn sample() { Colour.Ruby }',
]);

const guard = project('fn call() {}\nfn demo(value: u64) { call() }');
const plan = guard.plan(0, 'call');
for (const name of ['demo', 'value', 'let', 'fn', '9', '_', 'two words', 'a'.repeat(129)])
  assert.throws(() => plan.prepare(name), undefined, name);
assert.throws(() => guard.plan(0, 'value').prepare('call'));
assert.throws(() => guard.plan(0, 'fn '));
assert.equal(plan.prepare('call'), undefined);
guard.files[0].text += '\n';
assert.throws(() => plan.prepare('other'), /changed/);

const entry = project('namespace app\npub fn main() {}');
entry.files.push({ path: 'package.blood', text: 'Package { name: "main", entry: "app.main" }' });
assert.deepEqual(entry.edit(0, 'main', 'start'), [
  'namespace app\npub fn start() {}',
  'Package { name: "main", entry: "app.start" }',
]);
entry.files[0].text = 'namespace app\npub fn main() needs { std.sys.Stdio } {}';
assert.match(entry.plan(0, 'main').warning, /must|requires/);
console.log(
  'Cross-file rename, scope, capture, shorthand, interpolation and package entry checks passed.',
);
