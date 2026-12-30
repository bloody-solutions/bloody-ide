import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRuntime, mountIsland } from './blood-web/blood-core.min.js';
import { parseProject } from './offline.js';
import { compileWebWasm } from './to-wasm.js';

const source = readFileSync(new URL('./web-template/main.blood', import.meta.url), 'utf8');
const bindings = [
  {parent: 0, index: 1, tag: 'div'},
  {parent: 1, index: 0, tag: 'button', action: '1'},
  {parent: 1, index: 1, tag: 'output', output: true},
  {parent: 0, index: 2, tag: 'span', output: true},
];
function compile(text, nodes = bindings) {
  return compileWebWasm(parseProject([{path: 'src/main.blood', text}]), nodes).bytes;
}
function runtime(bytes) {
  const mod = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(mod), []);
  return createRuntime(new WebAssembly.Instance(mod).exports);
}

// Tiny DOM fixture for the unmodified upstream runtime, including a leading
// whitespace node and a nested button. Real page tests exercise the template.
const button = {nodeType: 1, tagName: 'BUTTON'};
const value = {nodeType: 1, tagName: 'OUTPUT'};
const mirror = {nodeType: 1, tagName: 'SPAN'};
const root = {
  childNodes: [{nodeType: 3}, {nodeType: 1, tagName: 'DIV', childNodes: [button, value]}, mirror],
  setAttribute(name, val) { this[name] = val; },
  removeAttribute(name) { delete this[name]; },
  addEventListener(name, fn) { this[name] = fn; },
  removeEventListener(name) { delete this[name]; },
};
const click = () => root.click({target: button});
const mount = (text, props, nodes) => mountIsland(root, runtime(compile(text, nodes)), 1, 'app', props);
const app = mount(source);
assert.equal(value.textContent, '0');
click();
assert.equal(root['data-bw-state'], '1');
assert.equal(mirror.textContent, '1');

// Use the runtime's actual SNAPSHOT -> RESTORE -> COMMIT swap, with no server.
globalThis.window = {scrollTo() {}};
globalThis.document = {};
const changed = source.replace('count + 1', 'count + 2').replace('"$count"', '"🩸 $count café"');
const url = 'data:application/wasm;base64,' + Buffer.from(compile(changed)).toString('base64');
const result = await app.swap(url);
assert.equal(result.status, 0);
assert.equal(value.textContent, '🩸 1 café');
click();
assert.equal(value.textContent, '🩸 3 café');
assert.equal(mirror.textContent, value.textContent);
// A draw trap in the new module must not discard the old handlers or model.
const broken = source.replace('"$count"', '"${count / 0}"');
const bad = 'data:application/wasm;base64,' + Buffer.from(compile(broken)).toString('base64');
await assert.rejects(app.swap(bad), /division_by_zero/);
click();
assert.equal(mirror.textContent, '🩸 5 café');
app.unmount();

// A new HTML document receives the saved signed model as props. Long text
// crosses the 16 KiB boundary and forces blood-core to issue READ.
const props = new Uint8Array(8);
new DataView(props.buffer).setBigInt64(0, -9223372036854775808n, true);
const long = '☘️'.repeat(12000);
const large = mount(source.replace('"$count"', '"' + long + '$count"'), props);
assert.equal(root['data-bw-state'], '-9223372036854775808');
assert.equal(mirror.textContent, long + '-9223372036854775808');
click();
assert.equal(mirror.textContent, long + '-9223372036854775807');
large.unmount();
const signed = mount(source.replace('action == 1', 'action == -5'), undefined,
  bindings.map((b) => b.action ? {...b, action: '-5'} : b));
click();
assert.equal(value.textContent, '1');
signed.unmount();
assert.throws(() => compile(source, [{...bindings[0], action: '9223372036854775808'}]), /signed 64-bit/);
assert.throws(() => compile(source.replace('action: i64', 'action: str')), /update\(i64, i64\)/);
console.log('Blood web island, delegation, hot swap, Unicode, props and oversized replies passed.');
