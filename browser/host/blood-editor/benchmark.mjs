// Optional development benchmark. CodeMirror is installed outside the project,
// never in the browser build. See README.md for the baseline versions.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { BloodDocument } from './document.js';

globalThis.BLOOD_DOCUMENT = readFileSync(new URL('document.wasm', import.meta.url)).toString('base64');
const baseline = createRequire(resolve(process.argv[2] || '..', 'package.json'));
const { EditorState, Text } = baseline('@codemirror/state');
const { history } = baseline('@codemirror/commands');

const initial = 'let hello_world = "random words, and number 42"\n'.repeat(20_000);
const n = 12_000;
const warmups = 2, rounds = 9;
let seed = 59;
function random(size) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % size;
}
const middle = initial.length >>> 1;
const cases = {
  overwrite: Array.from({length: n}, (_, i) => {
    const from = random(initial.length);
    return { from, to: from + 1, insert: i % 14 ? 'X' : '\n' };
  }),
  typing: Array.from({length: n}, (_, i) => ({
    from: middle + i, to: middle + i, insert: i % 63 ? 'x' : '\n',
  })),
  insert: Array.from({length: n}, (_, i) => {
    const from = random(initial.length + i);
    return { from, to: from, insert: i % 14 ? 'z' : '\n' };
  }),
};
const variants = [
  {
    name: 'Blood document with history',
    create: () => new BloodDocument(initial),
    change(d, e) { d.replace(e.from, e.to, e.insert); return d; },
  },
  {
    name: 'CodeMirror Text only',
    create: () => Text.of(initial.split('\n')),
    change: (d,e) => d.replace(e.from, e.to, e.fragment),
  },
  {
    name: 'CodeMirror EditorState with history',
    create: () => EditorState.create({doc: initial, extensions: [history()]}),
    change: (d,e) => d.update({changes: e, selection: {anchor: e.from + 1}}).state,
  },
];

function median(samples) {
  return Number(samples.sort((a,b) => a-b)[Math.floor(samples.length / 2)].toFixed(2));
}

console.log(process.version, process.platform, process.arch);
console.log(initial.length, 'UTF-16 units,', n, 'edits or line reads. Median ms across', rounds, 'rounds.');
for (const [mode, edits] of Object.entries(cases)) {
  const values = new Map([...new Set(edits.map(e => e.insert))].map(s => [s, Text.of(s.split('\n'))]));
  for (const e of edits) e.fragment = values.get(e.insert);
  const samples = variants.map(() => ({edits: [], reads: []}));
  let expected, checksum;
  for (let round = 0; round < rounds + warmups; round++) {
    for (let j = 0; j < variants.length; j++) {
      const index = (round+j)%variants.length;
      const v = variants[index];
      let state = v.create();
      const start = performance.now();
      for (let i = 0; i < edits.length; i++) state = v.change(state, edits[i]);
      const editTime = performance.now() - start;
      const doc = state.doc || state;
      const source = doc.toString();
      if (expected === undefined) expected = source;
      assert(source === expected, 'Mismatched final text in ' + v.name);
      let sum = 0;
      const readStart = performance.now();
      for (let i = 0; i < edits.length; i++) {
        const line = doc.lineAt(edits[i].from, source);
        sum += line.number + line.from + line.to + (line.text.charCodeAt(0) || 0);
      }
      const readTime = performance.now() - readStart;
      if (checksum === undefined) checksum = sum;
      assert.equal(sum, checksum);
      state.destroy?.();
      if (round >= warmups) {
        samples[index].edits.push(editTime);
        samples[index].reads.push(readTime);
      }
    }
  }
  for (let j = 0; j < variants.length; j++)
    console.log(mode, variants[j].name, 'edits', median(samples[j].edits), 'reads', median(samples[j].reads));
}
