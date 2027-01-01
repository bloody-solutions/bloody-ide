import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderer } from './bridge.js';

const bytes = readFileSync(process.argv[2] || new URL('ui.wasm', import.meta.url));
const mod = new WebAssembly.Module(bytes);
assert.deepEqual(WebAssembly.Module.imports(mod), []);
const ui = renderer(bytes);

// Keep completion and hover coverage in sync with both web templates.
const catalogue = JSON.parse(ui('svgCatalogue'));
const svgTags = new Map(catalogue.tags.map(tag => [tag.name, tag.attributes]));
const svgAttributes = new Set(catalogue.attributes.map(attr => attr.name));
const presentation = new Set(catalogue.presentation.map(attr => attr.name));
assert.equal(svgTags.size, catalogue.tags.length);
for (const item of [...catalogue.tags, ...catalogue.attributes, ...catalogue.presentation])
  assert.ok(item.description?.trim(), item.name);
for (const [name, attrs] of svgTags)
  for (const attr of attrs) assert.ok(svgAttributes.has(attr), name + ' ' + attr);
for (const file of ['index.html', 'islands.html']) {
  const template = readFileSync(new URL('../web-template/' + file, import.meta.url), 'utf8');
  for (const [art] of template.matchAll(/<svg\b[^]*?<\/svg>/g)) {
    for (const [, name, attrs] of art.matchAll(/<(\w+)([^>]*)>/g)) {
      assert.ok(svgTags.has(name), name);
      for (const [, key] of attrs.matchAll(/\s([\w-]+)=/g)) {
        if (/^(class|id|aria-.*)$/.test(key)) continue; // Global HTML attributes.
        assert.ok(presentation.has(key) || svgTags.get(name).includes(key), name + ' ' + key);
      }
    }
  }
}

const shell = ui('shell');
const ids = [...shell.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
assert.equal(ids.length, new Set(ids).size);
for (const id of ['menubar', 'editor', 'rail', 'tabs', 'outline', 'console-stream',
                  'stdin', 'inspector', 'modal', 'heartbeat', 'empty', 'web-preview']) {
  assert(ids.includes(id), id);
}
assert.equal(shell.match(/class="bat"/g).length, 3);
assert.equal(shell.match(/class="sigil"/g).length, 10);
assert.match(shell, /data-act="extensions"[^>]*><svg [^>]*data-glyph="Box"/);
assert.match(shell, /class="sigil"[^>]*data-glyph="Settings"/);
assert.match(shell, /blood run bloide\.launcher\.main -- --trust-projects/);
assert.match(shell, /data-act="stepOver"/);
assert.match(ui('side', 'files'), /id="tree"/);
assert.match(ui('side', 'snips', ['fn', 'Function', 'fn foo<T>() {}']), /foo&lt;T&gt;/);
assert.match(ui('side', 'search', '" autofocus="', ''), /value="&quot; autofocus=&quot;"/);
assert.match(ui('status', true, 0, 'Syntax', true), /Checking\.\.\./);
assert.match(ui('status', true, 1, 'Syntax', true), /1 issue</);
assert.match(ui('status', true, 4, 'Syntax', false), /4 issues</);
assert.doesNotMatch(ui('toolbar', false, false), /data-act="preview"/);
assert.match(ui('toolbar', true, true), /Leave focus mode/);
assert.match(ui('project'), /data-template="islands"/);
assert.match(ui('consoleTools', true), /data-act="stop"/);
assert.doesNotMatch(ui('consoleTools', false), /data-act="stop"/);
assert.match(ui('inspector', 0, ['start', 'src/main.blood', 6], '', ['x', '<b>']),
  /class="frame selected".*main.blood:6.*&lt;b&gt;/);
assert.match(ui('settings', 'light', 19, 8, true), /value="19" selected/);
assert.match(ui('dialogTitle', 'Editor settings'), /data-act="extensions"/);
assert.doesNotMatch(ui('dialogTitle', 'New project'), /data-act="extensions"/);
assert.match(ui('menu', 'View', false), /data-act="extensions".*Ctrl Shift X/s);
assert.match(ui('menu', 'File', true), /data-act="exportSite"/);
assert.doesNotMatch(ui('menu', 'File', false), /data-act="exportSite"/);
assert.match(ui('menu', 'editor', false, false, true, false, '', true, true, true, true, true, false, '', false, true),
  /data-act="ctxRename".*Rename symbol.*F2/s);

const browserRun = ui('menu', 'runMenu', false, false, false, false, true);
assert.match(browserRun, /Check with Blood WASM/);
assert.doesNotMatch(browserRun, /Run Web App/);
const localRun = ui('menu', 'runMenu', true, true, true, true, false);
assert.match(localRun, /Run Web App.*Stop web preview.*Check web workspace/s);
assert.doesNotMatch(localRun, /Run in terminal|Export \.wasm|Download Web Tools/);
assert.match(ui('menu', 'runMenu', true, false, false, false, true),
  /Run in terminal.*Download Web Tools/s);
assert.match(ui('chooseTemplate', 'console', 'islands', 'hello', false), /Web Tools\.\nnight_shift$/);
assert.equal(ui('chooseTemplate', 'web', 'site', 'ours', true), '\nours');
assert.equal(ui('chooseTemplate', 'site', 'web', 'landing', false), '\nruby');

const find = ui('findPanel', false);
assert.match(find, /title="Regular expression" name="regex" aria-pressed="false">\.\*/);
assert.equal(find.match(/aria-pressed="false"/g).length, 3);
assert.match(find, /role="status"/);
assert.match(find, /name="replaceAll"/);
assert.doesNotMatch(ui('findPanel', true), /name="replace/);
assert.match(ui('completionPanel'), /role="listbox".*cm-completionInfo/);
const rows = ui('completionRows', ['function', 'foo<T>', 'Foo', 'variable', 'bar', '']);
assert.match(rows, /cm-completionIcon-function">ƒ.*foo&lt;T&gt;.*Foo.*𝑥.*bar/);
assert.equal(rows.match(/role="option"/g).length, 2);
assert.equal(rows.match(/cm-completionDetail/g).length, 1);
assert.doesNotMatch(ui('hoverPanel', false), /cm-tooltip-lint/);
assert.match(ui('hoverPanel', true, 'bad <i>', 'Blood', ['Fix <i>']),
  /role="tooltip".*bad &lt;i&gt;.*Blood.*cm-diagnosticAction">Fix &lt;i&gt;/);

function key(name, { code = '', ctrl, shift, alt, repeat, modal, editor, outline, paused,
  menu, focus, issues, mobile } = {}) {
  return ui('shortcut', name, code, ctrl, shift, alt, repeat, modal, editor, outline, paused,
    menu, focus, issues, mobile);
}
assert.equal(key('s', { ctrl: true }), 'save');
assert.equal(key('s', { ctrl: true, modal: true }), 'handled');
assert.equal(key('x', { ctrl: true, shift: true, editor: true }), 'extensions');
assert.equal(key('x', { ctrl: true, shift: true, repeat: true }), 'handled');
assert.equal(key('x', { ctrl: true, shift: true, modal: true }), '');
assert.equal(key('x', { ctrl: true }), '');
assert.equal(key('f2'), ''); // let the text editor handle it
assert.equal(key('f2', { outline: true }), 'renameOutline');
assert.equal(key('f5'), 'debug');
assert.equal(key('f5', { ctrl: true }), 'run');
assert.equal(key('f5', { shift: true }), 'stop');
assert.equal(key('f5', { repeat: true }), 'handled');
assert.equal(key('f5', { modal: true }), '');
assert.equal(key('f11'), '');
assert.equal(key('f11', { shift: true, paused: true }), 'stepOut');
assert.equal(key('f', { code: 'KeyF', alt: true, ctrl: true, editor: true }), 'formatSelection');
assert.equal(key('f', { code: 'KeyF', alt: true, shift: true, editor: true }), 'format');
assert.equal(key('escape', { menu: true, focus: true }), 'dismissMenu');
assert.equal(key('escape', { issues: true, mobile: true }), 'issues');
assert.equal(key('escape', { mobile: true }), 'sidebar');

// Sidebar semantics are shared by the toolbar and the keyboard.
let layout = [];
function message(type, force = false) {
  const [side, ...flags] = ui('layout', type, force, layout).split('|');
  layout = [side, ...flags.map((s) => s === 'true')];
  return layout;
}
assert.deepEqual(message('init'), ['files', true, false, false, false, false]);
assert.equal(message('files')[1], false);
assert.equal(message('search')[1], true);
assert.equal(message('search', true)[1], true);
assert.equal(message('zen')[2], true);
assert.deepEqual(message('files'), ['files', true, false, false, false, false]);
assert.equal(message('outline')[3], true);
assert.equal(message('usages')[4], true);
assert.equal(message('case')[4], false);
assert.equal(message('issues')[5], true);
assert.equal(message('terminal')[5], false);

// Large enough to force both ABI buffers to grow. Include non-ASCII, control
// characters, quotes and hostile text in several different rendering contexts.
const name = 'src/😈 & "coeur" <img>.blood';
const list = Array.from({ length: 300 }, (_, i) => [name, i]).flat();
const tabs = ui('tabs', list);
assert.equal(tabs.match(/class="tab"/g).length, 300);
assert.match(tabs, /data-close="299"/);
assert.match(tabs, /😈 &amp; &quot;coeur&quot; &lt;img&gt;/);
assert.match(tabs, /data-pack-file="src\/😈 &amp; &quot;coeur&quot; &lt;img&gt;\.blood"/);
assert.match(ui('tabs', ['book.ink', 0]), /data-pack-file="book\.ink"/);
assert.doesNotMatch(tabs, /<img>/);
assert.match(ui('tree', 'Project', name, [0, name]), /class="node file active"/);
assert.match(ui('crumbs', 'Bloide', name, 'function', 'read<T>'), /read&lt;T&gt;/);
assert.match(ui('matches', true, true, 1, '', 2, [name, 12, 'let ', 'a', ' = 0']), /1 usage.*<mark>a<\/mark>/s);
assert.match(ui('problems', 'Syntax', 1, [name, 3, 'bad\n<token>']), /bad\n&lt;token&gt;/);
const keyAction = (key, {code, ctrl, shift, alt, locked, menu, tip, pending, search, docs, stops, selected, multi} = {}) =>
  ui('editorKey', key, code, ctrl, shift, alt, locked, menu, tip, pending, search, docs, stops, selected, multi);
assert.equal(keyAction('tab', {menu:true, stops:true}), 'accept');
assert.equal(keyAction('tab', {stops:true}), 'stop');
assert.equal(keyAction('tab', {selected:true}), 'indent');
assert.equal(keyAction('delete', {locked:true}), '');
assert.equal(keyAction('d', {ctrl:true, locked:true}), '');
assert.equal(keyAction('escape', {tip:true, search:true}), 'dismiss');
assert.equal(keyAction('f2', {docs:true}), 'docs');
assert.equal(keyAction('z', {ctrl:true, shift:true}), 'redo');
assert.equal(keyAction('arrowdown', {menu:true}), 'next');
assert.equal(keyAction('arrowdown', {locked:true}), 'move');
assert.equal(keyAction('[', {code:'BracketLeft', ctrl:true, alt:true}), 'foldAll');
const tree = ui('tree', 'Demo', 'src/main.blood', ['closed','tests','dir','src/a','dir','src/aa',
  0,'src/a/z.blood',1,'src/abc.blood',2,'tests/x.blood',3,'src/main.blood',4,'a.txt']);
assert.match(tree, /data-dir="src".*data-dir="src\/a".*data-file="0".*data-dir="src\/aa".*data-file="3".*data-file="1".*data-dir="tests".*data-file="4"/s);
assert.doesNotMatch(tree, /data-file="2"/);
assert.doesNotMatch(ui('tree','Hidden','','closed','',0,'src/main.blood'), /data-file/);
assert.match(ui('choices',false,'ÉTÉ',['a.txt','été/a.html']), /data-choice="1"/);
assert.match(ui('choices',true,'line 5',['function','zero',2,'function','add',5]), /data-choice="1".*add/s);
assert.match(ui('choices',false,'miss',['src/main.blood']), /No matches/);
assert.match(ui('symbolCard', 'parameter', 'arg', false, false, 'a', 2, 'usages', false,
  'function', 'Parameter of ', [8,'arg',''], ['owner','a<b>','']),
  /Parameter of <code><span class="tok3">a&lt;b&gt;<\/span><\/code>.*Find usages/s);
assert.match(ui('debugValue',true,false,'','',['0','<a>',true,'1','-17',false]),
  /data-field="0".*\[0\].*&lt;a&gt;.*tok5.*-17/s);
assert.match(ui('menu','workspace',false,'folder',false,false,false,true), /data-act="newFile"|New file/);
assert.match(ui('menu','spaces',false,8),/indent8/);
assert.match(shell,/id="control-hint"/);
if (!process.argv[2]) await import('./test-web.mjs');
assert.equal(ui('shell'), shell);
console.log('Blood UI views, controls, layout transitions, escaping and WASM buffer growth passed.');
