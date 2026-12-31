import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BloodDocument, documentWasm, rankOptions } from './document.js';

const bytes = readFileSync(new URL('document.wasm', import.meta.url));
globalThis.BLOOD_DOCUMENT = bytes.toString('base64');
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)), []);

function line(text, offset) {
  const nl = text.indexOf('\n', offset);
  const from = offset ? text.lastIndexOf('\n', offset - 1) + 1 : 0;
  const to = nl === -1 ? text.length : nl;
  return {number: text.slice(0, offset).split('\n').length, from, to, length: to - from, text: text.slice(from, to)};
}

function check(doc, text, anchor, head, offset) {
  assert.equal(doc.length, text.length);
  assert.equal(doc.lines, text.split('\n').length);
  assert.equal(doc.anchor, anchor);
  assert.equal(doc.head, head);
  assert.equal(doc.toString(), text);
  const expected = line(text, offset);
  assert.deepEqual(doc.lineAt(offset), expected);
  assert.deepEqual(doc.line(expected.number), expected);
}

const blank = new BloodDocument();
assert.equal(blank.wasm, documentWasm());
check(blank, '', 0, 0, 0);
assert.throws(() => blank.line(0), RangeError);
assert.throws(() => blank.line(2), RangeError);
assert.throws(() => blank.lineAt(-1), RangeError);
assert.throws(() => blank.select(1), RangeError);
assert.throws(() => blank.replace(0, 1, 'a'), RangeError);
assert(!blank.undo() && !blank.redo());

let seed = 0xcafe;
function random(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % n;
}

const corpus = ['abc', '', '🦇', '§', '\n', '\uFEFF', '\t', '\n\n', '\ud800', '\udcff', 'É', 'z\n'.repeat(650)];
const initial = 'Hello\n'.repeat(10_000) + '👩🏿‍🚀\n';
let text = initial;
const doc = new BloodDocument(text);
const revisions = [];
for (let i = 0; i < 1250; i++) {
  const from = random(text.length + 1), to = Math.min(text.length, from + random(i % 11 ? 9 : 1800));
  const insert = corpus[random(corpus.length)] || (to === from ? 'q' : '');
  const a = random(text.length + 1), b = random(text.length + 1);
  doc.select(a, b);
  revisions.push([from, text.slice(from, to), insert, a, b]);
  doc.replace(from, to, insert);
  text = text.slice(0, from) + insert + text.slice(to);
  const head = from + insert.length;
  const offset = random(text.length + 1);
  if (i % 25 === 0) check(doc, text, head, head, offset);
  assert.deepEqual(doc.lineAt(head), line(text, head));
  assert.equal(doc.find('abc', offset), text.indexOf('abc', offset));
  assert.equal(doc.find('abc', offset, true), text.slice(0, offset).lastIndexOf('abc'));
}
const final = text;
for (let i = revisions.length - 1; i >= 0; i--) {
  const [from, deleted, inserted, anchor, head] = revisions[i];
  assert(doc.undo());
  text = text.slice(0, from) + deleted + text.slice(from + inserted.length);
  if (i % 25 === 0) check(doc, text, anchor, head, from);
}
assert.equal(doc.toString(), initial);
assert(!doc.canUndo);
for (let i = 0; i < revisions.length; i++) assert(doc.redo());
assert.equal(doc.toString(), final);
assert(!doc.canRedo);
doc.replace(0, doc.length, '');
check(doc, '', 0, 0, 0);
assert(doc.undo());
assert.equal(doc.toString(), final);
assert(doc.canRedo);
doc.replace(0, 0, 'foo');
assert(!doc.canRedo);
doc.destroy();
doc.destroy();
check(blank, '', 0, 0, 0);

for (const length of [0, 1, 1023, 1024, 1025, 2048, 10_000]) {
  const data = '\n'.repeat(length);
  const d = new BloodDocument(data);
  check(d, data, 0, 0, length);
  d.replace(0, length, 'z');
  check(d, 'z', 1, 1, 1);
  d.undo();
  check(d, data, 0, 0, length);
  d.destroy();
}

const movement = new BloodDocument('    long name\na\n    long name\n');
movement.move('Home');
assert.equal(movement.head, 4);
movement.move('Home');
assert.equal(movement.head, 0);
movement.move('ArrowRight', true, true);
assert.equal(movement.head, 8);
assert.equal(movement.anchor, 0);
movement.move('ArrowDown');
assert.equal(movement.head, 15);
movement.move('ArrowDown');
assert.equal(movement.head, 24);
movement.move('End', true, true);
assert.equal(movement.anchor, 24);
assert.equal(movement.head, movement.length);
movement.move('ArrowLeft');
assert.equal(movement.anchor, 24);
movement.move('PageUp', false, false, 2);
assert.equal(movement.head, 8);
movement.destroy();

for (const cluster of ['🦇','e\u0301','👩🏿‍🚀','🇬🇪','\r\n']) {
  const s = 'x'.repeat(1023) + cluster + 'z';
  const d = new BloodDocument(s);
  assert.equal(d.boundary(1023, 1), 1023 + cluster.length);
  assert.equal(d.boundary(1023 + cluster.length, -1), 1023);
  assert.equal(d.find(cluster), 1023);
  assert.equal(d.find(cluster, s.length, true), 1023);
  d.destroy();
}

const words = new BloodDocument('Été été_ été été2');
assert.equal(words.find('été', 0, false, true, true), 0);
assert.equal(words.find('été', 0, false, false, true), 9);
assert.equal(words.find('ÉTÉ', words.length, true, true, true), 9);
assert.equal(words.find('été', 9, true, false, true), -1);
assert.equal(words.find(''), -1);
words.destroy();

for (let i = 0; i < 100; i++) blank.replace(i, i, 'x', i+1, i+1, 7);
assert(blank.undo());
check(blank, '', 0, 0, 0);
assert(blank.redo());
check(blank, 'x'.repeat(100), 100, 100, 0);
blank.destroy();
console.log('Blood document passed UTF-16, line index, 1250 edits and replays, navigation, grouping, and search.');
const commandDoc = new BloodDocument('    foo\n    bar\n    foo');
const spans = [{from: 0, to: 23}];
assert.deepEqual([...commandDoc.command(1, spans, 4)], [0,4,0,0,0,8,12,0,0,0,16,20,0,0,0]);
assert.deepEqual([...commandDoc.command(2, spans, 4)], [4,4,1,0,0,12,12,1,0,0,20,20,1,0,0]);
assert.deepEqual([...commandDoc.command(8, [{from:5,to:5}], 4)], [4,7,0,0,0]);
assert.deepEqual([...commandDoc.command(8, [{from:4,to:7}], 4)], [20,23,0,0,0]);
assert.deepEqual([...commandDoc.command(4, [{from:5,to:5}, {from:6,to:6}, {from:13,to:13}], 4)],
  [4,6,0,0,4,12,13,0,0,10]);
assert.deepEqual(commandDoc.snippet('fn ${name}() {\n\t${1}\n}', 4, 4), {
  inserted:'fn name() {\n        \n    }', stops:[{anchor:7,head:11},{anchor:24,head:24}]
});
const long = commandDoc.snippet('x'.repeat(500)+'${value}'.repeat(128),0,4);
assert.equal(long.inserted,'x'.repeat(500)+'value'.repeat(128));
assert.equal(long.stops.length,128);
assert.equal(commandDoc.wasm.doc_pair_action(40,0,0,false),41);
assert.equal(commandDoc.wasm.doc_pair_action(41,40,41,false),-1);
assert.equal(commandDoc.wasm.doc_pair_action(34,92,0,false),0);
commandDoc.destroy();

const comments = new BloodDocument('   // abc\n\t//def\n\n');
assert.deepEqual([...comments.command(2,[{from:0,to:comments.length}],4)], [3,6,0,0,0,11,13,0,0,0]);
comments.destroy();
const pairs = new BloodDocument('    {}\n{}');
assert.deepEqual([...pairs.command(3,[{from:5,to:5},{from:8,to:8}],4)], [5,5,8,5,14,8,8,4,1,27]);
assert.deepEqual([...pairs.command(4,[{from:5,to:5}],4)], [4,6,0,0,4]);
pairs.destroy();
const labels = [{label:'Home'}, {label:'MyHome',boost:12}, {label:'HOME',apply:'x'}, {label:'Homes',boost:-3}];
assert.deepEqual(rankOptions(labels,'home',false), [labels[2],labels[3],labels[1]]);
assert.deepEqual(rankOptions(labels,'Home',true), [labels[0],labels[2],labels[3],labels[1]]);
const unicode = '中'.repeat(1020) + '🇮🇪👩🏿‍🚀a' + '\u0301'.repeat(100) + '🌚';
const clusters = new BloodDocument(unicode);
for (const {index, segment} of new Intl.Segmenter('fr', {granularity:'grapheme'}).segment(unicode)) {
  assert.equal(clusters.boundary(index, 1), index + segment.length);
  assert.equal(clusters.boundary(index + segment.length, -1), index);
}
clusters.destroy();
console.log('Blood commands passed comments, multi-cursor editing, pairing, completion ranking, snippets and long graphemes.');

// Headless rendering uses the same WASM frame and style plan as the DOM.
const picture = new BloodDocument('  foofoo \nbar\nbaz\nend', 2, 5);
const style = n => 1 << n;
const runs = (marks, highlight = false) => [...picture.paint(0,9,marks,highlight)];
assert.deepEqual(runs([2,5,3],true),
  [2,style(17),5,style(3),8,style(24),9,style(18)]);
assert.deepEqual(runs([2,5,22,3,7,19,4,8,19,8,8,21]),
  [2,style(17),3,style(23),4,style(19)|style(23),5,style(19)|style(23),
   7,style(19),8,style(19),9,style(18)|style(20)]);
assert.deepEqual([...picture.paint(10,13,[7,16,19],false)], [3,style(19)]);
assert.deepEqual([...picture.paint(10,10,[],false)], []);
const plan = picture.frame(1,4,[0,3,0,0,0,0,0],[1,3],[{from:11},{from:12}],[10,16]);
assert.deepEqual([...plan], [1,4,1,1,0,
  0,9,5,0, 10,13,8,1, 14,17,22,0, 18,21,0,0]);
picture.select(11);
const dirty = picture.frame(1,4,[1,0,1,0,15,10,13],[],[],[]);
assert.deepEqual([dirty[7],dirty[11],dirty[15],dirty[19]], [0,1,0,32]);
picture.select(21,0);
assert.equal(picture.frame(2,3,[0,0,0,0,0,0,0],[],[],[])[3],3);
picture.destroy();

// Include a break on a page boundary, consecutive breaks, long lines
// without page-local breaks and a trailing empty row. Repeat after a split.
const rows = new BloodDocument('x'.repeat(1023) + '\n\n' + 'y'.repeat(4096) + '\nz\n'.repeat(500));
function checkFrames() {
  const source = rows.toString();
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') starts.push(i+1);
  for (const first of [1, 2, 3, 127, 500, rows.lines - 1, rows.lines]) {
    const end = Math.min(first + 65, rows.lines);
    const frame = rows.frame(first, end, [0,0,0,0,0,0,0], [], [],
      [starts[1], starts[4], starts[130], starts[700]]);
    for (let row = first; row <= end; row++) {
      const at = 5 + 4*(row-first);
      assert.equal(frame[at], starts[row-1]);
      assert.equal(frame[at+1], row === rows.lines ? source.length : starts[row]-1);
      const hidden = (row > 2 && row <= 5) || (row > 131 && row <= 701);
      assert.equal(frame[at+2] & 24, row === 2 || row === 131 ? 8 : hidden ? 16 : 0);
    }
  }
}
checkFrames();
rows.replace(1022, 1026, 'ab\n'.repeat(800));
checkFrames();
rows.destroy();

const many = new BloodDocument('ab '.repeat(512),0,2);
assert.equal(many.paint(0,many.length,[],true).length,2046);
assert.equal(many.wasm.doc_window(5000,0,32,0,4800,true), (4772n << 32n) | 4828n);
assert.equal(many.wasm.doc_window(5000,0,32,1,4800,true),5000n);
many.destroy();
console.log('Blood frame, clipping, folded rows, style layers and selection overlays passed.');
