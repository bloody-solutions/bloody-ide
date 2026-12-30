import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { encounters } from './encounters.js';
import { renderer } from './blood-ui/bridge.js';

const ui = renderer(readFileSync(new URL('./blood-ui/ui.wasm', import.meta.url)));
const story = encounters(ui);
const clips = new Set(readdirSync(new URL('./countess/', import.meta.url)));
const mouth = JSON.parse(readFileSync(new URL('./wrath/lips.json', import.meta.url)));
const seen = new Set();
const curses = new Set();
const take = () => {
  const { film, portrait, rage } = story('summon');
  if (!rage || !seen.has(film.id)) {
    assert(clips.delete(film.id + '.rgba.mp4'), 'Missing or repeated clip ' + film.id);
    seen.add(film.id);
  }
  if (film.id !== 'laugh') assert(film.text.length > 0);
  if (rage) {
    assert.deepEqual(portrait, film);
    assert.match(mouth[film.id], /^[MOEA-]{40}$/);
    assert(readFileSync(new URL('./wrath/' + film.id + '.mp3', import.meta.url)).length > 1000);
  }
  return film.id;
};
story('bat');
assert.equal(take(), 'laugh');
assert.equal(take(), 'bats');
assert.equal(take(), 'visitor');
for (let i = 0; i < 12; i++) { story('bat'); take(); }
for (let i = 0; i < 37; i++) take();
assert.equal(story('summon').film.id, 'visitor');
story('bat');
assert.equal(story('summon').film.id, 'bats');

// A bat hit during an interruption chain waits for the next calm visit.
for (let i = 1; i <= 19; i++) {
  const { rage, curse, shots } = story('interrupt');
  assert.deepEqual(shots, []);
  assert.equal(rage, i);
  assert(curse.trim());
  curses.add(curse);
  if (i === 3) story('bat');
  take();
}
const { rage, shots } = story('interrupt');
assert.equal(rage, 20);
assert.equal(shots.length, 20);
assert.equal(shots.at(-1).until, 36000);
assert.equal(shots[0].scene, 'black');
assert.equal(shots.at(-1).scene, 'black');
assert(shots.every(({ until }, i) => until > (shots[i - 1]?.until || 0)));
for (const event of ['finish', 'interrupt', 'summon', 'heart', 'bat']) {
  assert.equal(story(event).rage, 20);
}
assert.equal(story('credits').rage, 0);
// The twentieth interruption now cuts straight to black.
assert.deepEqual([...clips], ['wrath-silence.rgba.mp4']);
assert.equal(curses.size, 19);
assert.equal(story('summon').film.id, 'little-shit');
assert.equal(story('summon').film.id, 'code');
assert.equal(encounters(ui)('summon').film.id, 'laugh');
story('interrupt');
story('interrupt');
assert.equal(story('finish').rage, 1);
assert.equal(story('finish').rage, 0);
assert.equal(Object.keys(mouth).length, 20);
console.log('Countess encounters, escalation, recovery and offline cue coverage passed.');
