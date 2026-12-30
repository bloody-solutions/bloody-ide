import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { encounters } from './encounters.js';

const next = encounters();
const clips = new Set(readdirSync(new URL('./countess/', import.meta.url)));
function take(angry) {
  const [id, caption] = next(angry);
  assert(clips.delete(id + '.rgba.mp4'), 'Missing or repeated clip ' + id);
  if (id !== 'laugh') assert(caption.length > 0);
  return id;
}
assert.equal(take(true), 'laugh');
assert.equal(take(true), 'bats');
assert.equal(take(false), 'visitor');
for (let i = 0; i < 12; i++) take(true);
for (let i = 0; i < 37; i++) take(false);
assert.equal(clips.size, 0);
assert.equal(next(false)[0], 'visitor');
assert.equal(next(true)[0], 'bats');
assert.equal(encounters()(false)[0], 'laugh');
