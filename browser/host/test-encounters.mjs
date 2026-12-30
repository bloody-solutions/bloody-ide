import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { encounters } from './encounters.js';
import { renderer } from './blood-ui/bridge.js';

const ui = renderer(readFileSync(new URL('./blood-ui/ui.wasm', import.meta.url)));
const story = encounters(ui);
const clips = new Set(readdirSync(new URL('./countess/', import.meta.url)));
const mouth = JSON.parse(readFileSync(new URL('./wrath/lips.json', import.meta.url)));
const take = () => {
  const { film, portrait, rage } = story('summon');
  assert(clips.delete(film.id + '.rgba.mp4'), 'Missing or repeated clip ' + film.id);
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
// Each level cycles its own replies without advancing the ordinary dialogue.
for (const [i, id] of ['manners','dress','finger','curse','silence','inside-out','hearse','last-word'].entries()) {
  assert.equal(story('interrupt').rage, Math.min(i + 1, 5));
  if (i === 2) story('bat');
  assert.equal(take(), 'wrath-' + id);
}
assert.equal(story('interrupt').rage, 5);
assert.equal(story('summon').film.id, 'wrath-silence');
for (const [i, id] of ['grave','teeth','carpet','knock'].entries()) {
  assert.equal(story('finish').rage, 4 - i);
  assert.equal(take(), 'wrath-' + id);
}
assert.equal(story('finish').rage, 0);
assert.equal(story('summon').film.id, 'little-shit');
assert.equal(story('summon').film.id, 'code');
assert.equal(encounters(ui)('summon').film.id, 'laugh');
assert.equal(clips.size, 0);
assert.equal(Object.keys(mouth).length, 12);
console.log('64 Countess encounters, escalation, recovery and offline cue coverage passed.');
