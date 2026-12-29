import assert from 'node:assert/strict';
import { directories, planRename, remap, valid, validatePath } from './workspace-paths.js';

const main = { path: 'src/main.blood', text: 'fn main() {}', dirty: true };
const util = { path: 'src/lib/math.blood', text: '' };
const files = [main, util, { path: 'src2/main.blood' }, { path: 'README.md' }];
const folders = new Set(['src/cache/tmp', 'other/empty']);
const original = structuredClone({ files, folders });
assert.deepEqual(
  directories(files, folders),
  new Set(['src', 'src/lib', 'src/cache', 'src/cache/tmp', 'src2', 'other', 'other/empty']),
);

for (const path of [
  '',
  '/abc',
  'a/',
  'a//b',
  './a',
  '../a',
  'a/../b',
  'C:/a',
  'a\\b',
  'a\nb',
  'a:*',
  '__proto__/x',
  'a/constructor',
  'x'.repeat(251),
]) {
  assert.equal(valid(path), false, path);
  assert.ok(validatePath(path, files, folders), path);
}
for (const path of ['src', 'src/lib', 'src/main.blood', 'src/main.blood/more', 'other', 'other/empty'])
  assert.ok(validatePath(path, files, folders), path);
for (const path of ['src/new.blood', 'other/empty/π', 'folder with spaces', 'x'.repeat(250)])
  assert.equal(validatePath(path, files, folders), '', path);
assert.equal(validatePath(main.path, files, folders, main), '');
assert.ok(validatePath(util.path, files, folders, main));
assert.equal(remap('src', 'src', 'folder'), 'folder');
assert.equal(remap('src2/lib', 'src', 'folder'), 'src2/lib');

const planned = planRename('src', 'other/source', files, folders);
assert.deepEqual(
  planned.paths,
  new Map([
    [main, 'other/source/main.blood'],
    [util, 'other/source/lib/math.blood'],
  ]),
);
assert.deepEqual(planned.folders, new Set(['other/source/cache/tmp', 'other/empty']));
assert.equal(planned.paths.get(main), 'other/source/main.blood');
assert.deepEqual(
  planRename('other', 'backup', files, folders).folders,
  new Set(['src/cache/tmp', 'backup/empty']),
);
assert.equal(planRename('src', 'src', files, folders).paths.size, 0);
for (const target of [
  '',
  '../src',
  'src/inner',
  'src2',
  'other',
  'other/empty',
  'README.md/a',
  'x'.repeat(242),
]) {
  const rejected = planRename('src', target, files, folders);
  assert.ok(rejected.error, target);
  assert.equal(rejected.paths, undefined);
}
assert.ok(planRename('other', 'x'.repeat(248), files, folders).error);
assert.ok(planRename('', 'a', files, folders).error);
assert.ok(planRename('missing', 'a', files, folders).error);
assert.deepEqual({ files, folders }, original);
console.log('Folder validation, remapping, collisions and atomic rename checks passed.');
