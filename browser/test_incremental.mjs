// Run from the repository root with Node after npm ci --prefix browser/host.
// node browser/test_incremental.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const host = new URL('./host/', import.meta.url);
const { build } = createRequire(new URL('package.json', host))('esbuild');
const read = (path) => readFileSync(new URL(path, host));
const pack = (path) => JSON.stringify(gzipSync(read(path), { level: 1 }).toString('base64'));
// Use the production lexer and Blood document without launching a browser.
const bundle = await build({
  stdin: {
    contents: "export * from './editing.js'; export { context } from './symbols.js';",
    resolveDir: fileURLToPath(host),
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  define: {
    BLOOD_DOCUMENT: JSON.stringify(read('blood-editor/document.wasm').toString('base64')),
    BLOOD_WASM: pack('../bloide.wasm'),
    STD_INDEX: pack('../catalogue/std.json'),
    PARSE_WASM: '""',
  },
});
const encoded = Buffer.from(bundle.outputFiles[0].contents).toString('base64');
// A stack trace for this data URL can be tens of megabytes. Keep the error
// and line numbers readable in the Actions log if module setup fails.
const { analysis, check, context, createState } = await import(
  'data:text/javascript;base64,' + encoded
).catch((error) => {
  if (error.stack) error.stack = error.stack.replace(/data:text\/javascript;base64,[A-Za-z0-9+/=]+/g, 'editor-bundle.js');
  throw error;
});
const path = 'src/main.blood';
const make = (text) => createState({ path, text }, { indent: 4 }, () => {}, {});
function snapshot(state) {
  const { src, data, marks, outline, pairs, errors, folds } = state.field(analysis);
  const ranges = [];
  marks.between(0, src.length, (from, to, value) => {
    ranges.push([from, to, value.spec.class]);
  });
  return { src, data, outline, pairs, errors, folds, ranges: ranges.sort() };
}

let seed = 45434;
const random = (n) => (seed = (seed * 1664525 + 1013904223) >>> 0) % n;
const fragments = [
  '',
  'abc',
  ' ',
  '    ',
  '\n',
  '//',
  '\n    ',
  '"""',
  '\t',
  '\n\tfoo()\n',
  'r#"',
  '"',
  '[]',
  '}',
  '// hi',
  '☘️🎃🌜',
  '/*',
  '*/',
  '"#',
  '}',
  '#@',
  '$$',
  '\r',
];
const cases = [
  read('../../example/src/main.blood').toString(),
  'namespace x\n/* /* nested */ */ // foo\n\nfn thing(x: str) {\n  let msg="""one\n  two\n\n// third\n""" \n r###"raw\n\n @foo\n "###\n  x\n}\n',
  'fn p() {\n  if foo {\n x[1]\n        }\n}\n fn z() {\n   // 🌹\n}\n',
  'fn one() {x}\n\t\nfn two() {\n  if (y] {\n let note = "x"\n}\n',
];
let edits = 0;
for (const text of cases) {
  const base = make(text);
  let state = base;
  for (let j = 0; j < 125; j++) {
    if (j % 8 === 0) state = base;
    const from = random(state.doc.length + 1);
    const to = Math.min(state.doc.length, from + random(7));
    const edit = { from, to, insert: fragments[random(fragments.length)] };
    const changes = from > 4 && j % 10 === 1 ? [{ from: 2, insert: 'hi \n' }, edit] : edit;
    state = state.update({ changes }).state;
    edits++;
    assert.deepEqual(snapshot(state), snapshot(make(state.doc.toString())), 'Edit ' + edits);
  }
}

// Fast paths expose a shifted outline and fold index to the visible editor.
// Check those *before* forcing the contiguous diagnostic/minimap snapshot.
const dense = 'namespace sample\n' + Array.from({length: 65}, (_, n) =>
  `pub fn sample_${n}(x: u64) -> u64 {\n    let label = "🌒 $x"\n    x + ${n}u64\n}\n`
).join('');
function verifyRegion(state) {
  const full = make(state.doc.source), quick = state.field(analysis);
  const expected = full.analysis.outline.filter(item => item.kind !== 'namespace');
  assert.deepEqual(Array.from({length: quick.symbols.length}, (_, i) => quick.symbols.at(i)), expected);
  const {folds, pairs} = state.structure;
  assert.deepEqual([...folds.keys()], [...full.structure.folds.keys()]);
  for (const [pos, fold] of full.structure.folds) assert.deepEqual(folds.get(pos), fold);
  for (let i = 0; i < state.doc.length; i++) {
    assert.equal(pairs.has(i), full.structure.pairs.has(i));
    assert.equal(pairs.get(i), full.structure.pairs.get(i));
  }
  assert.deepEqual(snapshot(state), snapshot(full));
}
let current = make(dense);
const header = dense.indexOf('\n');
current = current.update({ changes: { from: header, insert: '_renamed\n' } }).state;
verifyRegion(current);
const retained = current;
const mid = current.doc.source.indexOf('sample_29(');
for (let i = 0; i < 50; i++) {
  current = current.update({ changes: { from: mid + i, insert: 'y' } }).state;
}
verifyRegion(current);
const use = current.doc.source.indexOf('x: u64', mid);
current = current.update({ changes: { from: use, to: use + 1, insert: 'amount' } }).state;
verifyRegion(current);
current = current.update({ replay: 'undo' }).state;
verifyRegion(current);
current = current.update({ replay: 'redo' }).state;
verifyRegion(current);
const body = current.doc.source.lastIndexOf('x + ');
current = current.update({ changes: { from: body, insert: 'let more = 25\n    ' } }).state;
verifyRegion(current);
verifyRegion(retained);
const broken = current.update({ changes: { from: body, insert: '(' } }).state;
assert.ok(broken.analysis.errors.length);
assert.deepEqual(snapshot(broken), snapshot(make(broken.doc.source)));

// The lexer, rather than a source regex, decides whether each fn starts
// a clean section. A fn in a string or a nested scope must never be a cut.
const mixed = [
  'namespace x',
  'pub fn first(n: str) {',
  '    let s = """',
  'fn fake() {}',
  '    """',
  '    fn nested() {}',
  '    "$n"',
  '}',
  'priv fn second() { r#"🩸"# }',
  'fn third() {}',
].join('\n');
const sections = make(mixed);
assert.deepEqual([...sections.analysis.cuts],
  ['pub fn first', 'priv fn second', 'fn third'].map(text => mixed.indexOf(text)));
const inString = mixed.indexOf('fake');
const changedLiteral = sections.update({changes:{from:inString, insert:'other_'}}).state;
verifyRegion(changedLiteral);
assert.deepEqual([...changedLiteral.analysis.materialise().cuts],
  [...make(changedLiteral.doc.source).analysis.cuts]);
const closing = mixed.lastIndexOf('"""');
const opened = sections.update({changes:{from:closing, to:closing + 3}}).state;
assert.deepEqual(snapshot(opened), snapshot(make(opened.doc.source)));
assert.equal(opened.analysis.materialise, undefined);

// Editing a signature refreshes uses in its own body, including contracts.
// Field labels and accesses must never adopt the colour of a parameter.
const annotated = `fn example(value : u64)
    needs { std.sys.Stdio }
    requires value > 0
{
    let amount: u64 = value
    let pair = Pair { value: amount }
    let field = pair.value
    if true {
        let value = 2
        let inner = value
    }
    value
}
fn after() {
    let value = 5
    value
}`;
function roles(state, name) {
  const { data, src } = state.field(analysis);
  const result = [];
  for (let i = 0; i < data.length; i += 3)
    if (src.slice(data[i + 1], data[i + 2]) === name) result.push(data[i]);
  return result;
}
const original = make(annotated);
assert.deepEqual(roles(original, 'value'), [8, 8, 8, 15, 7, 14, 14, 8, 14, 14]);
assert.deepEqual(roles(original, 'amount'), [14, 14]);
const parameterAt = annotated.indexOf('value');
const renamed = original.update({
  changes: { from: parameterAt, to: parameterAt + 5, insert: 'argument' },
}).state;
assert.deepEqual(roles(renamed, 'value'), [14, 14, 15, 7, 14, 14, 14, 14, 14]);
assert.deepEqual(snapshot(renamed), snapshot(make(renamed.doc.toString())));
assert.ok(renamed.field(analysis).changed.end < annotated.indexOf('fn after') + 3);

// Keep interpolation spans intact for symbol lookup. Recolour the inner
// expressions after an edit in the signature, including parameter shadowing.
const embedded = `fn render(x: u64)
{
    let text = "🩸 $x \${show(x + 1)} $$x"
    if true {
        let x = 1
        let note = "$x"
    }
    let raw = r#"$x"#
    "$x"
}
fn after() {}`;
const initialString = make(embedded);
assert.deepEqual(roles(initialString, '$x'), [13, 13, 13]);
function coloursOfX(state) {
  const { src, marks } = state.field(analysis);
  const tags = [];
  marks.between(0, src.length, (from, to, value) => {
    if (src.slice(from, to) === 'x') tags.push([from, value.spec.class]);
  });
  return tags.sort(([a], [b]) => a - b).map(([, tag]) => tag);
}
assert.deepEqual(coloursOfX(initialString), ['tok8', 'tok8', 'tok8', 'tok14', 'tok14', 'tok8']);
const arg = embedded.indexOf('x');
const changedString = initialString.update({
  changes: { from: arg, to: arg + 1, insert: 'other' },
}).state;
assert.deepEqual(coloursOfX(changedString), Array(5).fill('tok14'));
assert.ok(changedString.field(analysis).changed.end < embedded.indexOf('fn after') + 4);
assert.deepEqual(snapshot(changedString), snapshot(make(changedString.doc.toString())));

// A state saved before the error dispatch must still receive its diagnostics.
const initial = make('fn main() {');
let count = 0;
const view = {
  state: initial,
  dispatch(tr) {
    this.state = this.state.update(tr).state;
    count++;
  },
};
const issue = check(view, path);
assert.equal(issue.list.length, 1);
assert.equal(check(view, path), issue);
assert.equal(count, 1);
view.state = initial;
assert.equal(check(view, path), issue);
assert.equal(count, 2);
view.state = view.state.update({ changes: { from: view.state.doc.length, insert: '}' } }).state;
assert.equal(check(view, path).list.length, 0);
assert.equal(count, 3);

// A retained view must follow edits, rename, replacement and removal of peers.
const main = { path, text: 'namespace demo\nfn main() {\n  greet()\n}' };
const files = [main, { path: 'lib.blood', text: 'namespace demo\nfn greet() {}' }];
const { src, data } = make(main.text).field(analysis);
const pos = src.indexOf('greet');
const find = () => context(main, files, src, data, pos, analysis).at(pos)?.item;
assert.equal(find().path, 'lib.blood');
files[1].path = 'other.blood';
assert.equal(find().path, 'other.blood');
files[1].text = 'namespace demo\nfn farewell() {}';
assert.equal(find(), undefined);
files[1] = { path: 'import.blood', text: 'namespace demo\nfn greet() {}' };
assert.equal(find().file, files[1]);
files.pop();
assert.equal(find(), undefined);
console.log(
  edits + ' incremental edits match full scans. Diagnostics and symbol cache checks passed.',
);
