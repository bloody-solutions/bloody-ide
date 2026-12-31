// Run with two versions of document.wasm. Measure the complete frame call
// including JS transfer, without browser layout or DOM updates.
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';

const paths = process.argv.slice(2);
assert.equal(paths.length, 2, 'Pass the baseline and candidate document.wasm files');
const text = 'let hello_world = "random words, and number 42"\n'.repeat(20000);
const docs = [];
for (const path of paths) {
  globalThis.BLOOD_DOCUMENT = readFileSync(path).toString('base64');
  const {BloodDocument} = await import('./document.js?v=' + docs.length);
  docs.push(new BloodDocument(text));
}

const meta = [1,0,1,0,0,0,3], points = [], issues = [];
const height = 64, iterations = 10000;
function plan(d, folds, i) {
  const first = 1 + (i*31) % (d.lines - height + 1);
  return d.frame(first, first + height - 1, meta, points, issues, folds);
}

console.log(process.version, text.length, 'UTF-16 units,', height, 'rows,', iterations, 'frames');
for (const folds of [[], [0, text.length]]) {
  for (let i = 0; i < 200; i++) {
    assert.deepEqual(plan(docs[0], folds, i), plan(docs[1], folds, i));
  }
  const times = [[], []];
  for (let round = 0; round < 11; round++) {
    const sums = [];
    for (let j = 0; j < 2; j++) {
      const index = (round+j)%2;
      const d = docs[index];
      let sum = 0;
      const start = performance.now();
      for (let i = 0; i < iterations; i++) {
        const data = plan(d, folds, i);
        sum += data[5] + data.at(-2);
      }
      const elapsed = performance.now() - start;
      if (round >= 2) times[index].push(elapsed);
      sums.push(sum);
    }
    assert.equal(sums[0], sums[1]);
  }
  const medians = times.map(xs => xs.sort((a,b) => a-b)[4].toFixed(2));
  console.log(folds.length ? 'fully folded' : 'unfolded', medians, 'median ms');
}
for (const d of docs) d.destroy();
