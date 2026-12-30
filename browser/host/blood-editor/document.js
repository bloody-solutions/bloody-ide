// DOM/JS offsets and the Blood editor use the same UTF-16 code units.
// A single, synchronous WASM instance serves all tabs. The scratch buffer is
// used within a single call, never as the durable state of a document.
let wasm, header, ptr = 0, bytes = 0;
const HEADER = 32;

export function documentWasm() {
  if (!wasm) {
    const binary = Uint8Array.from(atob(BLOOD_DOCUMENT), c => c.charCodeAt(0));
    const module = new WebAssembly.Module(binary);
    wasm = new WebAssembly.Instance(module).exports;
    wasm.__wasm_call_ctors?.();
  }
  return wasm;
}

function reserve(units) {
  const size = HEADER + units * 2;
  if (size <= bytes) return;
  const capacity = Math.max(4096, 2 ** Math.ceil(Math.log2(size)));
  const next = wasm.blood_alloc(capacity, 16) >>> 0;
  if (!next) throw new RangeError('Editor buffer allocation failed');
  if (ptr) wasm.blood_free(ptr, bytes);
  ptr = next;
  bytes = capacity;
  header = null;
}

// Blood and the browser allocator can both grow WASM memory.
function metadata() {
  if (!header?.byteLength) header = new Uint32Array(wasm.memory.buffer, ptr, 6);
  return header;
}

function encode(text) {
  reserve(text.length);
  const out = new Uint16Array(wasm.memory.buffer, ptr + HEADER, text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
}

function decode(view) {
  // Preserve lone surrogates and U+FEFF exactly.
  if (view.length <= 8192) return String.fromCharCode.apply(null, view);
  const chunks = [];
  for (let i = 0; i < view.length; i += 8192) chunks.push(String.fromCharCode.apply(null, view.subarray(i, i + 8192)));
  return chunks.join('');
}

function check(offset, length, min = 0) {
  if (!Number.isInteger(offset) || offset < min || offset > length)
    throw new RangeError('Position ' + offset + ' outside ' + min + '..' + length);
}

const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];
const cleanup = typeof FinalizationRegistry === 'undefined' ? null :
  new FinalizationRegistry(handle => wasm.doc_destroy(handle));

export class BloodDocument {
  #handle;
  #lastLine;
  #state = new Uint32Array(6);

  constructor(text = '', anchor = 0, head = anchor) {
    documentWasm();
    check(anchor, text.length);
    check(head, text.length);
    encode(text);
    this.#handle = wasm.doc_create(ptr + HEADER, text.length, anchor, head, ptr, 6);
    if (!this.#handle) throw new Error('Cannot create Blood document');
    this.#sync();
    cleanup?.register(this, this.#handle, this);
  }

  #sync() {
    this.#state.set(metadata());
  }

  get wasm() { return wasm; }
  get length() { return this.#state[0]; }
  get lines() { return this.#state[1]; }
  get anchor() { return this.#state[2]; }
  get head() { return this.#state[3]; }
  get canUndo() { return this.#state[4] > 0; }
  get canRedo() { return this.#state[5] > 0; }

  get undoDepth() { return this.#state[4]; }
  get redoDepth() { return this.#state[5]; }

  #line(index, byLine, source) {
    // Rendering, status and selection regularly inspect the same row. The
    // immutable snapshot is valid across cursor moves, never across edits.
    const recent = this.#lastLine;
    if (recent && (byLine ? recent.number === index + 1 : index >= recent.from && index <= recent.to))
      return recent;
    if (!wasm.doc_line(this.#handle, index, byLine, ptr, 3)) throw new Error('Invalid document');
    const info = metadata();
    const number = info[0], from = info[1], to = info[2];
    // The session already holds an immutable string for the compiler.
    const text = source === undefined ? this.sliceString(from, to) : source.slice(from, to);
    return this.#lastLine = Object.freeze({number, from, to, length: to - from, text});
  }

  line(number, source) {
    check(number, this.lines, 1);
    return this.#line(number - 1, 1, source);
  }

  lineAt(offset, source) {
    check(offset, this.length);
    return this.#line(offset, 0, source);
  }

  sliceString(from = 0, to = this.length) {
    check(from, this.length);
    check(to, this.length, from);
    const n = to - from;
    if (!n) return '';
    reserve(n);
    if (!wasm.doc_read(this.#handle, from, ptr + HEADER, n)) throw new Error('Invalid document');
    return decode(new Uint16Array(wasm.memory.buffer, ptr + HEADER, n));
  }

  toString() { return this.sliceString(); }

  select(anchor, head = anchor) {
    check(anchor, this.length);
    check(head, this.length);
    wasm.doc_select(this.#handle, anchor, head, ptr, 6);
    this.#sync();
  }

  replace(from, to, insert, anchor = from + insert.length, head = anchor, group = 0) {
    check(from, this.length);
    check(to, this.length, from);
    const size = this.length - (to - from) + insert.length;
    check(anchor, size);
    check(head, size);
    encode(insert);
    const ok = wasm.doc_replace(this.#handle, from, to, ptr + HEADER, insert.length,
      anchor, head, group, ptr, 6);
    if (!ok) throw new Error('Cannot edit Blood document');
    this.#lastLine = null;
    this.#sync();
    return true;
  }

  #replay(forward) {
    const changed = !!wasm.doc_replay(this.#handle, forward, ptr, 6);
    this.#lastLine = null;
    this.#sync();
    return changed;
  }

  undo() { return this.#replay(0); }
  redo() { return this.#replay(1); }

  // Plan the visible rows in one call. Copy the result because painting
  // a row may grow memory or reuse the shared transfer buffer for search.
  frame(first, end, meta, points, issues, folds) {
    const n = meta.length + points.length + issues.length + folds.length;
    const size = 5 + 4*(end-first+1);
    reserve((n+size)*2);
    const input = ptr + HEADER, output = input + 4*n;
    const data = new Uint32Array(wasm.memory.buffer,input,n);
    data.set(meta);
    data.set(points,meta.length);
    let at = meta.length + points.length;
    for (const issue of issues) data[at++] = issue.from;
    data.set(folds,at);
    wasm.doc_frame(this.#handle,first,end,input,meta.length,
      input+4*meta.length,points.length,input+4*(meta.length+points.length),issues.length,
      input+4*at,folds.length,output,size);
    return new Uint32Array(wasm.memory.buffer,output,size).slice();
  }

  paint(from, to, marks, highlight) {
    const n = marks.length;
    let size = n + 12;
    for (;;) {
      reserve((n + size) * 2);
      const input = ptr + HEADER, output = input + 4*n;
      new Uint32Array(wasm.memory.buffer,input,n).set(marks);
      const count = wasm.doc_paint(this.#handle,from,to,input,n,highlight,output,size) >>> 0;
      if (count <= size) return new Uint32Array(wasm.memory.buffer,output,count).slice();
      size = count;
    }
  }

  snippet(template, from, indent) {
    check(from, this.length);
    let units = 256, count = 32;
    for (;;) {
      reserve(count*2 + units + template.length);
      const positions = ptr + HEADER, output = positions + count*4, input = output + units*2;
      const text = new Uint16Array(wasm.memory.buffer, input, template.length);
      for (let i = 0; i < template.length; ++i) text[i] = template.charCodeAt(i);
      const sizes = wasm.doc_snippet(this.#handle, from, indent, input, template.length,
        output, units, positions, count);
      const size = Number(sizes >> 32n), n = Number(sizes & 0xffffffffn);
      if (size > units || n > count) {
        units = size;
        count = n;
        continue;
      }
      const offsets = new Uint32Array(wasm.memory.buffer, positions, n);
      const stops = [];
      for (let i = 0; i < n; i += 2) stops.push({anchor: offsets[i], head: offsets[i+1]});
      const inserted = decode(new Uint16Array(wasm.memory.buffer, output, size));
      return {inserted, stops};
    }
  }

  command(op, ranges, indent) {
    const n = ranges.length * 2;
    let capacity = Math.max(100, ranges.length * 5);
    for (;;) {
      reserve((n + capacity) * 2);
      const input = ptr + HEADER, output = input + n * 4;
      const spans = new Uint32Array(wasm.memory.buffer, input, n);
      for (let i = 0; i < ranges.length; ++i) {
        const {from, to} = ranges[i];
        check(from, this.length);
        check(to, this.length, from);
        spans[2*i] = from;
        spans[2*i+1] = to;
      }
      const count = wasm.doc_command(this.#handle, op, indent, input, n, output, capacity) >>> 0;
      if (count <= capacity) return new Uint32Array(wasm.memory.buffer, output, count).slice();
      capacity = count;
    }
  }

  find(query, from = 0, backwards = false, ignoreCase = false, wholeWord = false) {
    check(from, this.length);
    if (!query.length || query.length > this.length) return -1;
    encode(query);
    return wasm.doc_find(this.#handle, ptr + HEADER, query.length, from, backwards, ignoreCase, wholeWord);
  }

  boundary(offset, direction, byWord = false) {
    check(offset, this.length);
    return wasm.doc_boundary(this.#handle, offset, direction > 0, byWord) >>> 0;
  }

  move(key, extend = false, byWord = false, pageLines = 20) {
    const code = keys.indexOf(key);
    if (code < 0) return false;
    wasm.doc_move(this.#handle, code, extend, byWord, Math.max(1, pageLines), ptr, 6);
    this.#sync();
    return true;
  }

  destroy() {
    if (!this.#handle) return;
    cleanup?.unregister(this);
    wasm.doc_destroy(this.#handle);
    this.#handle = 0n;
    this.#lastLine = null;
  }
}

// Encode one batch, then use the returned indices to keep the provider's
// original actions and documentation callbacks attached to their labels.
export function rankOptions(items, word, explicit) {
  documentWasm();
  const labels = items.map(item => item.label).join('');
  const n = items.length, size = labels.length + word.length;
  reserve(size + 6*n + 1);
  const input = ptr + HEADER;
  const meta = input + (size + size%2)*2;
  const out = meta + 8*n;
  const chars = new Uint16Array(wasm.memory.buffer, input, size);
  const index = new Int32Array(wasm.memory.buffer, meta, 2*n);
  for (let i = 0; i < labels.length; ++i) chars[i] = labels.charCodeAt(i);
  for (let i = 0; i < word.length; ++i) chars[labels.length + i] = word.charCodeAt(i);
  let stop = 0;
  for (let i = 0; i < n; ++i) {
    const item = items[i];
    stop += item.label.length;
    index[2*i] = stop;
    index[2*i+1] = (item.boost << 1) | Number(!!item.apply);
  }
  const count = wasm.doc_rank(input, labels.length, input + labels.length*2, word.length,
    meta, 2*n, explicit, out, n) >>> 0;
  return Array.from(new Uint32Array(wasm.memory.buffer, out, count), index => items[index]);
}
