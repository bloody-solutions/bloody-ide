import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderer } from './bridge.js';

const ui = renderer(readFileSync(process.argv[2] || new URL('ui.wasm', import.meta.url)));
const event = (action, value, data = '') => JSON.parse(ui('packEvent', JSON.stringify({action, value, data})));
const scan = (path, text, origin = 0) => JSON.parse(ui('packHighlight', path, text, origin));
const file = 'folder/story.INK';
event('boot', 'blood dracula');
assert.equal(ui('packLanguage', file), '');
assert.deepEqual(scan(file, 'scene'), []);
event('importFile', 'moonlit-ink.json', readFileSync(new URL('../../../desktop/extensions/moonlit-ink.json', import.meta.url), 'utf8'));
assert.equal(ui('packLanguage', file), 'Ink');
assert.equal(ui('packLanguage', file, true), 'line');
// UTF-16 offsets include the start of the visible window and the line break.
assert.deepEqual(scan(file, '🌒 scene Scene ;; end\nend', 19), [
  1,22,27, 2,28,33, 6,34,40, 1,41,44,
]);
assert.deepEqual(scan(file, 'scene2 prescene scene_more "scene ;;"'), []);

event('importFile', 'script.json', JSON.stringify({
  name: 'Script',
  languages: [{
    name: 'Weave', extensions: ['weave','blood'], base: 'generic',
    keywords: ['weave'], types: ['pigment'], line_comment: ';;',
  }],
}));
assert.equal(ui('packLanguage', 'src/main.blood'), '');
assert.equal(ui('packLanguage', 'story.weave', true), 'document');
// The custom marker in a literal must not end the row. The first comment
// cannot start a block, while the actual block spans two rows.
const script = 'weave(";;");; /* pigment\npigment /* weave ;;\n;; */ weave ;; end';
const tokens = scan('story.weave', script);
const words = [];
for (let i = 0; i < tokens.length; i += 3) {
  const tone = tokens[i];
  if ([1,2,4,6].includes(tone)) words.push([tone,script.slice(tokens[i+1],tokens[i+2])]);
}
assert.deepEqual(words, [
  [1,'weave'], [4,'";;"'], [6,';; /* pigment'],
  [2,'pigment'], [6,'/* weave ;;'],
  [6,';; */'], [1,'weave'], [6,';; end'],
]);
const start = script.lastIndexOf('\n') + 1;
const visible = JSON.parse(ui('packHighlight', 'story.weave', script.slice(start), start, script.slice(0,start)));
assert.deepEqual(visible, tokens.slice(-visible.length));

// Exceed the bridge's initial output block. Retrying a scan must leave the
// registry and the scanner state intact.
const many = scan(file, 'scene Scene\n'.repeat(1200));
assert.equal(many.length, 7200);
assert.deepEqual(many.slice(-6), [1,14388,14393, 2,14394,14399]);
assert.equal(ui('packLanguage', 'story.weave'), 'Weave');
assert.deepEqual(scan(file, 'end'), [1,0,3]);
event('toggle');
assert.equal(ui('packLanguage', 'story.weave'), '');
assert.deepEqual(scan('story.weave', 'weave'), []);
assert.equal(ui('packLanguage', file), 'Ink');
event('toggle');
assert.deepEqual(scan('story.weave', 'weave'), [1,0,5]);
console.log('Language pack activation, UTF-16 decorations and multiline scanner state passed.');
