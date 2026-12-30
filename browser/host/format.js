import { parse, records } from './wasm.js';

let formatter;
function engine() {
  if (!formatter) {
    const binary = Uint8Array.from(atob(BLOOD_FORMAT), c => c.charCodeAt(0));
    formatter = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports;
    formatter.__wasm_call_ctors?.();
  }
  return formatter;
}

// A call owns its scratch buffers until it returns, including across nested
// parser/lexer calls. Any allocation or WASM call can invalidate a typed view.
function scratch(wasm, fn) {
  const buffers = [];
  function alloc(size) {
    size = Math.max(4, size);
    const ptr = wasm.blood_alloc(size, 16) >>> 0;
    if (!ptr) throw new RangeError('Format buffer unavailable');
    buffers.push([ptr, size]);
    return ptr;
  }
  function source(text) {
    const spans = records(text);
    const a = alloc(text.length * 2), b = alloc(spans.byteLength);
    const out = new Uint16Array(wasm.memory.buffer, a, text.length);
    for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
    new Uint32Array(wasm.memory.buffer, b, spans.length).set(spans);
    return [a, text.length, b, spans.length];
  }
  try {
    return fn(alloc, source);
  } finally {
    for (const [ptr, size] of buffers) wasm.blood_free(ptr, size);
  }
}

function apply(src, edits) {
  let out = '', pos = 0;
  for (const { from, to, insert } of edits) {
    out += src.slice(pos, from) + insert;
    pos = to;
  }
  return out + src.slice(pos);
}

// Blood returns whitespace edits in original UTF-16 coordinates. The host
// reuses the IDE's exact parser and lexer before and after the edit.
export function formatEdits(src, indent = 4, manifest = false, ranges = null) {
  if (!src.trim()) return [];
  if (src.length > 1500000 || src.includes('\r')) return null;
  try {
    if (parse(src, manifest)?.length !== 0) return null;
    if (ranges && !ranges.length) return [];
    const wasm = engine();
    return scratch(wasm, (alloc, source) => {
      const input = source(src);
      const len = (ranges?.length || 0) * 2, ptr = alloc(len * 4);
      const selection = new Uint32Array(wasm.memory.buffer, ptr, len);
      for (let i = 0; i < len; i += 2) {
        selection[i] = ranges[i / 2].from;
        selection[i + 1] = ranges[i / 2].to;
      }
      const width = Number.isInteger(indent) && indent >= 1 && indent <= 16 ? indent : 4;
      let capacity = Math.max(128, input[3]), output, count;
      do {
        if (count > capacity) capacity = count;
        output = alloc(capacity * 4);
        count = wasm.fmt_layout(...input, width, +manifest, ptr, len, output, capacity) - 1;
        if (count < 0 || count > (src.length + 1) * 4 || count % 4) return null;
      } while (count > capacity);
      const data = new Uint32Array(wasm.memory.buffer, output, count);
      const edits = [];
      let size = src.length;
      for (let i = 0; i < count; i += 4) {
        const from = data[i], to = data[i + 1], lines = data[i + 2], spaces = data[i + 3];
        size += lines + spaces - (to - from);
        if (size > 3000000) return null;
        edits.push({ from, to, insert: '\n'.repeat(lines) + ' '.repeat(spaces) });
      }
      if (!edits.length) return edits;
      const formatted = apply(src, edits);
      if (parse(formatted, manifest)?.length !== 0) return null;
      return wasm.fmt_verify(...input, ...source(formatted)) ? edits : null;
    });
  } catch {
    formatter = undefined;
    return null;
  }
}

export function formatBlood(src, indent = 4, manifest = false) {
  return apply(src, formatEdits(src, indent, manifest) || []);
}
