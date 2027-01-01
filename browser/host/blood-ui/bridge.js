// The browser owns UTF-8 transfer and the final DOM insertion.
// Layout state, templates, controls and escaping live in the Blood component.
import { unpack } from '../wasm.js';

export function renderer(bytes) {
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  wasm.__wasm_call_ctors?.();
  const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
  const input = { size: 0 }, output = { size: 0 };
  function reserve(block, min) {
    if (block.size < min) {
      if (block.ptr) wasm.blood_free(block.ptr, block.size);
      block.size = Math.max(min, block.size * 2);
      block.ptr = wasm.blood_alloc(block.size, 16) >>> 0;
      if (!block.ptr) throw new Error('Blood UI allocation failed');
    }
  }
  reserve(output, 16384);
  // web.WireIn strings, with no reinterpretation of file names or user text.
  const invoke = (name, ...args) => {
    const fields = [name, ...args].flat();
    let capacity = 4 * fields.length;
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      fields[i] = typeof field === 'boolean' ? String(+field) : String(field ?? '');
      capacity += 3 * fields[i].length;
    }
    reserve(input, capacity);
    const buffer = new Uint8Array(wasm.memory.buffer, input.ptr, input.size);
    const words = new DataView(buffer.buffer, input.ptr, input.size);
    let pos = 0;
    for (const field of fields) {
      const { written } = encoder.encodeInto(field, buffer.subarray(pos + 4));
      words.setUint32(pos, written, true);
      pos += 4 + written;
    }
    const draw = () => wasm.render(input.ptr, pos, output.ptr, output.size) >>> 0;
    let size = draw();
    if (size > output.size) {
      reserve(output, size);
      size = draw();
    }
    return decoder.decode(new Uint8Array(wasm.memory.buffer, output.ptr, size));
  };
  const registry = invoke('packCreate');
  return (name, ...args) => {
    // Mutations are applied once, even if a large panel needs a larger buffer.
    if (name === 'packEvent') {
      invoke(name, registry, ...args);
      return invoke('packResult', registry);
    }
    if (name === 'settings' || name === 'packLanguage' || name === 'packHighlight')
      return invoke(name, registry, ...args);
    return invoke(name, ...args);
  };
}

let chrome;
// Editor panels share the shell's WASM instance and ABI buffers.
export function draw(...args) {
  chrome ??= renderer(unpack(BLOIDE_UI));
  return chrome(...args);
}

export function mountChrome(shortcut) {
  document.body.insertAdjacentHTML('afterbegin', draw('shell'));
  for (const key of document.querySelectorAll('header kbd, #empty kbd')) {
    key.textContent = shortcut(key.textContent);
  }
  for (const node of document.querySelectorAll('header [title], #rail [title]')) {
    node.title = shortcut(node.title);
    if (node.hasAttribute('aria-label'))
      node.setAttribute('aria-label', shortcut(node.getAttribute('aria-label')));
  }
  const hint = document.getElementById('control-hint');
  const menu = document.getElementById('pop');
  function clearHint() { hint.hidden = true; }
  for (const button of document.querySelectorAll('[data-hint]')) {
    if (button.hasAttribute('aria-label'))
      button.setAttribute('aria-label', shortcut(button.getAttribute('aria-label')));
    function show() {
      if (!menu.hidden || button.disabled) return;
      const rect = button.getBoundingClientRect();
      const side = button.parentElement.id === 'rail';
      hint.style.setProperty('--x', (side ? rect.right + 7 : rect.left) + 'px');
      hint.style.setProperty('--y', (side ? rect.top : rect.bottom + 5) + 'px');
      hint.textContent = shortcut(button.dataset.hint);
      hint.hidden = false;
    }
    button.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch' && !event.buttons) show();
    });
    button.addEventListener('focus', () => { if (button.matches(':focus-visible')) show(); });
    for (const key of ['pointerleave', 'pointerdown', 'blur']) button.addEventListener(key, clearHint);
  }
  window.addEventListener('keydown', clearHint, true);
  window.addEventListener('resize', clearHint);
  window.addEventListener('blur', clearHint);
  return draw;
}
