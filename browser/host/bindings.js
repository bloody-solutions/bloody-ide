import { lexer } from './wasm.js';

export const colourCount = 16;

export function drawColour(data, i, embedded, add) {
  const parts = data[i] === 13 && embedded?.get(data[i + 1]);
  if (!parts) return add(data[i], data[i + 1], data[i + 2]);
  for (let j = 0; j < parts.length; j += 3) add(parts[j], parts[j + 1], parts[j + 2]);
}

// Retain the scratch allocation across synchronous calls, but never a view
// into the compiler heap. Scanning and interpolation can grow WASM memory.
let module, capacity = 0, address = 0;
export function editorRecords(src, mode = 0) {
  const lib = lexer();
  let words = Math.max(256, Math.ceil(src.length * 1.8));
  for (;;) {
    const size = words * 4 + 2 * src.length;
    if (module !== lib || capacity < size) {
      if (module === lib && address) lib.blood_free(address, capacity);
      module = lib;
      capacity = 2 ** Math.ceil(Math.log2(size));
      address = lib.blood_alloc(capacity, 16) >>> 0;
      if (!address) {
        capacity = 0;
        throw new RangeError('Cannot allocate Blood editor buffer');
      }
    }
    const input = address + 4 * words;
    const code = new Uint16Array(lib.memory.buffer, input, src.length);
    for (let i = 0; i < code.length; i++) code[i] = src.charCodeAt(i);
    const count = lib.bloide_editor(input, src.length, mode, address, words) >>> 0;
    if (!count) return;
    if (count > words) {
      words = count;
      continue;
    }
    const records = new Uint32Array(lib.memory.buffer, address, count).slice();
    const [cut, extra, lines] = records;
    const data = records.subarray(4, cut), cuts = records.subarray(cut, extra);
    const nested = new Map();
    for (let at = extra; at < count;) {
      const index = records[at++], length = records[at++];
      nested.set(data[index + 1], records.subarray(at, at + length));
      at += length;
    }
    return { data, cuts, lines, nested };
  }
}

// Adapt callers with preallocated, uncoloured records.
export function colourBindings(src, data) {
  if (!data.length) return;
  const result = editorRecords(src);
  data.set(result.data);
  return result.nested;
}
