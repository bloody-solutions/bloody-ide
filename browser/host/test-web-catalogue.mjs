import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { webCatalogue, webSources } from './web-catalogue.mjs';
import { unpack } from './wasm.js';
import { context } from './symbols.js';

const pack = (file) => gzipSync(readFileSync(new URL(file, import.meta.url))).toString('base64');
globalThis.BLOOD_WASM = pack('../bloide.wasm');
globalThis.STD_INDEX = pack('../catalogue/std.json');
globalThis.WEB_CATALOGUE = webCatalogue();
const sources = webSources();
const decode = (s) => new TextDecoder().decode(unpack(s));
const rows = JSON.parse(decode(WEB_CATALOGUE));
assert(rows.length > 1000);
for (const item of rows) {
  assert(sources[item.path], item.path);
  assert(!item.name.startsWith('web.internal.'));
  assert(!item.args?.includes(null), item.name);
}

function model(tail) {
  const src = 'namespace example\nfn draw(mut v: web.View<Msg>, mut cmd: web.Cmds<Msg>, w: web.worker.Response) {\n' +
    '    let b = web.slots.Template.Builder.new(7u32)\n' +
    '    let site = web.build.Site.new("target")\n    ' + tail + '\n}';
  const file = { text: src, path: 'example.blood' };
  const pos = src.length - 2;
  const ctx = context(file, [file], src, null, pos);
  return {
    at: (word) => ctx.at(src.lastIndexOf(word) + 1)?.item,
    complete: (prefix = '') => new Map(ctx.suggest(pos - prefix.length, prefix, true).map((i) => [i.name, i])),
  };
}

for (const name of ['App', 'View', 'Cmds', 'slots', 'build', 'dev', 'http', 'sync', 'worker', 'host'])
  assert(model('web.').complete().has(name), name);
const button = model('v.button').at('button');
assert.equal(button.qualified, 'web.View.button');
assert(button.web && button.instance);
assert.match(button.description, /button/);
assert.match(decode(sources[button.path]).split('\n')[button.line - 1], /pub fn View.button/);
assert.deepEqual(button.args, ['v', 'key', 'text', 'msg']);
assert.equal(model('v.div(cl').complete('cl').get('class').insertName, 'class: ');
assert.equal(model('v.button("x", "X", .X, disabled: true)').at('disabled').qualified, 'web.ButtonOptions.disabled');
assert.equal(model('web.Head { ti').complete('ti').get('title').qualified, 'web.Head.title');
assert.equal(model('web.App.from').at('from').returns, 'App<S, M, P>');
assert.equal(model('web.host.dispatch').at('dispatch').qualified, 'web.host.dispatch');
assert.equal(model('web.Tap.Copy').at('Copy').kind, 'variant');
assert.equal(model('web.Boot.Visible').at('Visible').kind, 'variant');
assert.equal(model('cmd.').complete().get('fetch').returns, 'RequestId');
assert.equal(model('b.').complete().get('open').qualified, 'web.slots.Template.Builder.open');
assert.equal(model('site.').complete().get('build').qualified, 'web.build.Site.build');
assert(!model('site.').complete().has('new'));
assert(!model('w.').complete().has('header'));
assert(model('w.').complete().has('encode'));
assert(model('std.').complete().has('sys'));
assert(!model('// web.').complete().size);
console.log('Blood web API completion, source lookup, named options, hover and nested types passed.');
