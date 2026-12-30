import { lexer } from './wasm.js';

export const colourCount = 16;

export function drawColour(data, i, embedded, add) {
  const parts = data[i] === 13 && embedded?.get(i);
  if (!parts) return add(data[i], data[i + 1], data[i + 2]);
  for (let j = 0; j < parts.length; j += 3) add(parts[j], parts[j + 1], parts[j + 2]);
}

// Keep the entire enclosing function for lexical scope, but don't copy
// unrelated text and tokens over the WASM boundary on each keystroke.
export function colourBindings(src, data, patch) {
  if (!data.length) return;
  const first = patch?.first ?? 0, last = patch?.last ?? data.length;
  let start = first, stop = last;
  while (start && data[start] !== 20) start -= 3;
  while (stop < data.length && data[stop] !== 20) stop += 3;
  if (start === stop) return;
  const origin = start ? data[start + 1] : 0;
  const end = stop < data.length ? data[stop + 1] : src.length;
  const units = end - origin, words = stop - start;
  const lib = lexer();
  let capacity = 128;
  for (;;) {
    const size = 16 + 4 * (words + capacity) + 2 * units;
    const ptr = lib.blood_alloc(size, 16) >>> 0;
    if (!ptr) throw new RangeError('Cannot allocate Blood binding buffer');
    try {
      const tokens = ptr + 16, spans = tokens + 4 * words, code = spans + 4 * capacity;
      const view = new Uint16Array(lib.memory.buffer, code, units);
      for (let i = 0; i < units; i++) view[i] = src.charCodeAt(origin + i);
      new Uint32Array(lib.memory.buffer, tokens, words).set(data.subarray(start, stop));
      new Uint32Array(lib.memory.buffer, ptr, 4).set([
        first - start, patch?.from ?? 0, last - start, patch?.end ?? src.length,
      ]);
      const n = lib.bloide_roles(code, units, origin, tokens, words, first - start,
        last - start, ptr, 4, spans, capacity) >>> 0;
      if (n > capacity) {
        capacity = n;
        continue;
      }
      data.set(new Uint32Array(lib.memory.buffer, tokens, words), start);
      if (patch) {
        const bounds = new Uint32Array(lib.memory.buffer, ptr, 4);
        patch.first = start + bounds[0];
        patch.from = bounds[1];
        patch.last = start + bounds[2];
        patch.end = bounds[3];
      }
      if (!n) return;
      const entries = new Uint32Array(lib.memory.buffer, spans, n).slice();
      const embedded = new Map();
      for (let at = 0; at < n;) {
        const index = start + entries[at++], length = entries[at++];
        embedded.set(index, entries.subarray(at, at + length));
        at += length;
      }
      return embedded;
    } finally { lib.blood_free(ptr, size); }
  }
}
