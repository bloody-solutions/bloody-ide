import { gunzipSync } from 'fflate';

export function unpack(data) {
  if (Uint8Array.fromBase64) return gunzipSync(Uint8Array.fromBase64(data));
  const binary = atob(data),
    bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return gunzipSync(bytes);
}

function instantiate(data) {
  const wasm = unpack(data);
  const e = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
  e.__wasm_call_ctors?.();
  return e;
}

const encoder = new TextEncoder(),
  decoder = new TextDecoder();
let engine, parser;
// No host imports. Recreate memory views after each call that can grow memory.
function withBuffers(lib, bytes, capacity, fn) {
  const n = Math.max(bytes.byteLength, 1);
  const a = lib.blood_alloc(n, 16) >>> 0;
  if (!a) throw Error('Input buffer unavailable');
  let b;
  try {
    b = lib.blood_alloc(capacity, 16) >>> 0;
    if (!b) throw Error('Output buffer unavailable');
    new Uint8Array(lib.memory.buffer, a, bytes.length).set(bytes);
    return fn(a, b);
  } finally {
    if (b) lib.blood_free(b, capacity);
    lib.blood_free(a, n);
  }
}
export function lexer() {
  return engine ??= instantiate(BLOOD_WASM);
}
function tokenise(bytes, words) {
  const e = lexer();
  return withBuffers(e, bytes, words * 4, (a, b) => {
    const count = e.bloide_analyse(a, bytes.length, b, words) >>> 0;
    if (count > words) return tokenise(bytes, count);
    return new Uint32Array(e.memory.buffer, b, count).slice();
  });
}

export function records(source) {
  try {
    const bytes = encoder.encode(source);
    return tokenise(bytes, Math.max(512, Math.ceil(bytes.length * 1.6)));
  } catch (e) {
    engine = null;
    throw e;
  }
}

// Only specialise a parser rejection at a likely function declaration.
// The parser's token range is already the precise replacement range.
function explainItem(source, issue) {
  const { from, to } = issue;
  const spelling = source.slice(from, to);
  if (!/^(?:[fln]|nf|[a-z]fn|f[a-z]n|fn[a-z])$/i.test(spelling)) return;
  const prefix = source.slice(source.lastIndexOf('\n', from - 1) + 1, from);
  if (!/^[ \t]*(?:(?:pub|priv)[ \t]+)?$/.test(prefix)) return;
  const name = /^[ \t]+((?:r#)?[a-z_]\w*(?:\.\w+)*)[ \t]*\(/i.exec(source.slice(to, to + 300))?.[1];
  if (!name) return;
  issue.message = 'Expected `fn` before `' + name + '`, found `' + spelling + '`.';
  issue.replacement = 'fn';
}

export function parse(source, manifest) {
  return readRanges(source, manifest, '');
}

export function namedCalls(source, name) {
  return readRanges(source, false, name);
}

function readRanges(source, manifest, name) {
  if (!PARSE_WASM) return null;
  try {
    // Pack the two read-only strings into one allocation. Blood receives
    // separate slices, so all source offsets still start at zero.
    const p = (parser ??= instantiate(PARSE_WASM)),
      bytes = encoder.encode(source + name),
      nameLength = name ? encoder.encode(name).length : 0,
      size = bytes.length - nameLength;
    return withBuffers(p, bytes, 65536, (a, b) => {
      const n = name
        ? p.parse_calls(a, size, a + size, nameLength, b, 65536) >>> 0
        : (manifest ? p.parse_manifest : p.parse)(a, size, b, 65536) >>> 0;
      if (name && !n) return [];
      if (!n || n > 65536) throw Error('Parser returned no result');
      const list = JSON.parse(decoder.decode(new Uint8Array(p.memory.buffer, b, n)));
      // Offsets already match for ASCII. For UTF-8 decode each span at
      // most once, even with many diagnostics near the end of the file.
      const offsets = new Map();
      if (source.length !== size && list.length) {
        let start = 0,
          chars = 0;
        for (const end of list.flatMap((d) => [d.start, d.end]).sort((a, b) => a - b)) {
          chars += decoder.decode(bytes.subarray(start, end)).length;
          offsets.set(end, chars);
          start = end;
        }
      }
      const byteToChar = (n) => offsets.get(n) ?? Math.min(n, source.length);
      return list.map(({ start, end, message }) => {
        const from = byteToChar(start),
          to = byteToChar(end);
        if (name) return { from, to };
        const issue = { from, to, message, severity: 'error' };
        if (!manifest && message === 'unsupported item') explainItem(source, issue);
        return issue;
      });
    });
  } catch (e) {
    parser = null;
    throw e;
  }
}
