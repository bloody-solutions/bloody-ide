import { tokens } from './offline.js';
import { applicationSource, isSource } from './source-path.js';

// One WebAssembly.Module may be shared between Runs. Each job instantiates
// a fresh VM with private memory, a simulated disk and a step budget.
const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true });

// Read exactly the immutable, build-time library for this compiler. Never
// accept standard-library definitions or package metadata from the project.
export function standardLibrary(mod) {
  const sections = WebAssembly.Module.customSections(mod, 'bloide.std.v1');
  if (sections.length !== 1 || !sections[0].byteLength)
    throw Error('Blood WASM is missing its matching standard library.');
  return new Uint8Array(sections[0]);
}

export function instantiateCompiler(mod) {
  const instance = new WebAssembly.Instance(mod, {});
  instance.exports.__wasm_call_ctors?.();
  return instance;
}

export function invokeBlood(mod, text, entry, check = false, library = standardLibrary(mod)) {
  return compilerSession(mod).start(text, entry, check ? 1 : 0, library);
}

export function compilerSession(mod) {
  const wasm = instantiateCompiler(mod).exports;
  function put(value) {
    const bytes = value instanceof Uint8Array ? value : encode.encode(value);
    const ptr = wasm.blood_alloc(Math.max(bytes.length, 1), 16) >>> 0;
    if (!ptr) throw Error('Blood WASM ran out of memory.');
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
    return [ptr, bytes.length];
  }
  const limit = 2 * 1024 * 1024;
  const output = wasm.blood_alloc(limit, 16) >>> 0;
  if (!output) throw Error('Blood WASM output buffer unavailable.');
  function read(written) {
    if (!written || written > limit)
      throw Error('Blood WASM returned no result or exceeded its output limit.');
    return decode.decode(new Uint8Array(wasm.memory.buffer, output, written));
  }
  return {
    start(text, entry, mode, library) {
      return read(wasm.bloide_run(...put(text), ...put(entry), mode, output, limit, ...put(library)));
    },
    resume(handle, command) {
      const [ptr, len] = put(JSON.stringify(command));
      try {
        return read(wasm.bloide_resume(handle, ptr, len, output, limit));
      } finally {
        wasm.blood_free(ptr, len);
      }
    },
  };
}

export async function loadCompiler(url) {
  const response = await fetch(url, { credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw Error('Could not load the Blood compiler (' + response.status + ').');
  const bytes = new Uint8Array(await response.arrayBuffer());
  let wasm;
  if (bytes[0] === 31 && bytes[1] === 139) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    wasm = await WebAssembly.compile(await new Response(stream).arrayBuffer());
  } else wasm = await WebAssembly.compile(bytes);
  if (WebAssembly.Module.imports(wasm).length)
    throw Error('This compiler requires external services.');
  return wasm;
}

// Select local source units. Only the trusted build, never a project file,
// supplies the sealed image for the compiler's separate .Std package.
export function projectSources(files, entry, includeTests = false) {
  const accept = includeTests ? isSource : applicationSource;
  const units = files.filter(({ path }) => accept(path));
  let size = 0;
  for (const { text } of units) {
    if (text.includes('\0')) throw Error('NUL bytes are not allowed in Blood source files.');
    size += text.length;
  }
  if (!units.length) throw Error('This project has no application sources.');
  if (size > 1500000 || units.length > 256)
    throw Error('Blood WASM supports up to 256 source files and 1.5 million characters per run.');
  if (!entry) {
    const main = units.find(({ text }) => /^\s*(?:(?:pub|priv)\s+)?fn\s+main\s*\(/m.test(text));
    const ns = main?.text.match(/^\s*namespace\s+([\w.]+)/m)?.[1];
    entry = ns ? ns + '.main' : 'main';
  }
  return { source: units.map((u) => u.text).join('\0'), entry, units };
}

// Avoid changing engine because of a comment, string, or unused test fixture.
export function readsInput(units) {
  return units.some(({ path, text }) => {
    if (!text.includes('read_in')) return false;
    try {
      const ts = tokens(text, path);
      return ts.some(
        (t, i) => t.value === 'read_in' && ts[i - 1]?.value === '.' && ts[i - 2]?.value === 'Stdio',
      );
    } catch {
      return false;
    }
  });
}

// The worker lexer records UTF-16 offsets, matching Blood editor positions.
function span(first, last = first) {
  return {
    path: first.path,
    line: first.line,
    from: first.from,
    to: last.from + last.value.length,
  };
}
function qualified(ts, start) {
  let end = start;
  while (ts[end + 1]?.value === '.') end += 2;
  return {
    name: ts
      .slice(start, end + 1)
      .map((t) => t.value)
      .join(''),
    end,
  };
}
// Skip the signature's effect clauses before looking for the final body brace.
function functionEnd(ts, start) {
  let depth = 0,
    body = false;
  for (let i = start; i < ts.length; i++) {
    const v = ts[i].value;
    if (!depth && v === 'fn') return i;
    if (v === '{' && depth++ === 0)
      body = !['needs', 'fails', 'ensures', 'requires', 'where'].includes(ts[i - 1].value);
    if (v === '}' && --depth === 0 && body) return i;
  }
  return ts.length;
}

// K2 reports a code, sometimes an owning function and an offending expression.
// Only use a unique match inside that function, never an unrelated occurrence.
function locateError(msg, units) {
  const owner = msg.match(/^([\w.]+): /)?.[1];
  const detail = owner ? msg.slice(owner.length + 2) : msg;
  const named = detail.match(
    /^(unbound_name|dot_call|unknown_field|extra_struct_field) \(([\w.]+)\)$/,
  );
  const literal = detail.match(/^invalid_operator .*?\x60([^\x60\n]{1,70})\x60/)?.[1];
  if (!owner && !named && !literal) return {};
  try {
    const pattern = tokens(named?.[2] || literal || '', '')
      .slice(0, -1)
      .map((t) => t.value);
    const hits = [];
    const member = named?.[1] === 'dot_call' || named?.[1] === 'unknown_field';
    let declaration;
    // Interpolations are parsed expressions inside an otherwise opaque string.
    // Walk only their nodes, leaving all literal text untouched.
    function interpolation(node, text) {
      if (!node || typeof node !== 'object' || hits.length > 1) return;
      const word = named[2];
      if (node.kind === 'name' && named[1] === 'unbound_name' && node.value === word)
        hits.push(span(node));
      if (
        node.kind === 'field' &&
        member &&
        node.key === word &&
        text.startsWith(word, node.from + 1)
      )
        hits.push(span({ ...node, from: node.from + 1, value: word }));
      for (const child of Object.values(node)) interpolation(child, text);
    }
    function search(ts, start, end, text) {
      if (!pattern.length || pattern.includes('<text>')) return;
      for (let i = start; i + pattern.length <= end && hits.length < 2; i++) {
        if (named && ts[i].parts) interpolation(ts[i].parts, text);
        if (ts[i].value !== pattern[0]) continue;
        if (named?.[1] === 'unbound_name' && ts[i - 1]?.value === '.') continue;
        if (member && ts[i - 1]?.value !== '.') continue;
        if (named?.[1] === 'extra_struct_field' && ts[i + 1]?.value !== ':') continue;
        // Blood reports division by zero as `/ 0` even for a typed zero.
        if (
          pattern.every(
            (v, n) =>
              ts[i + n].value === v || (v === '0' && /^0[iu](?:8|16|32|64)$/.test(ts[i + n].value)),
          )
        )
          hits.push(span(ts[i], ts[i + pattern.length - 1]));
      }
    }
    for (const { path, text } of units) {
      const ts = tokens(text, path);
      if (!owner) {
        search(ts, 0, ts.length - 1, text);
        if (hits.length > 1) return {};
        continue;
      }
      let ns = '';
      for (let i = 0; i < ts.length - 1; i++) {
        if (ts[i].value === 'namespace') ns = qualified(ts, i + 1).name;
        if (ts[i].value !== 'fn') continue;
        const { name, end } = qualified(ts, i + 1);
        if (owner !== (ns && owner.includes('.') ? ns + '.' + name : name)) continue;
        if (declaration) return {};
        declaration = span(ts[end]);
        if (pattern.length) search(ts, end + 1, functionEnd(ts, end + 1), text);
      }
    }
    return hits.length === 1 ? hits[0] : declaration || {};
  } catch {
    /* Diagnostics still work for syntax outside the interpreter's lexer. */
  }
  return {};
}
// The compiler uses in-memory source unit numbers and UTF-8 byte offsets.
// Reject stale, partial or non-character ranges rather than marking nearby code.
function evidenceRange({ file, lo, hi }, units) {
  const part = /^(?:\.\/)?src\/part(\d+)\.blood$/.exec(file);
  const unit = part && units[Number(part[1])];
  if (!unit || !Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi <= lo) return;
  const bytes = encode.encode(unit.text);
  if (hi > bytes.length) return;
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  try {
    const prefix = utf8.decode(bytes.subarray(0, lo));
    const expression = utf8.decode(bytes.subarray(lo, hi));
    return {
      path: unit.path,
      line: prefix.split('\n').length,
      from: prefix.length,
      to: prefix.length + expression.length,
    };
  } catch {
    return;
  }
}

// Some Blood array diagnostics span every record in a multiline literal.
// When a function directly returns that fixed array, mark the length in its
// annotation instead. Only offer the edit for the proven element/count pair.
function arrayLengthTarget(expected, found, text, at) {
  const shape = /^\[([\w.]+);\s*(\d+)\]$/;
  const want = shape.exec(expected),
    got = shape.exec(found);
  if (!at || !text || !want || !got || want[1] !== got[1] || want[2] === got[2]) return;
  const prefix = text.slice(0, at.from);
  const annotation = /->\s*\[\s*([\w.]+)\s*;\s*(\d+)\s*\]\s*\{\s*(?:return\s+)?$/.exec(prefix);
  if (
    !annotation ||
    (annotation[1] !== want[1] && !want[1].endsWith('.' + annotation[1])) ||
    annotation[2] !== want[2] ||
    text[at.from] !== '[' ||
    !/^\s*;?\s*\}/.test(text.slice(at.to))
  )
    return;
  const from = annotation.index + annotation[0].lastIndexOf(want[2]);
  return {
    path: at.path,
    line: text.slice(0, from).split('\n').length,
    from,
    to: from + want[2].length,
    correction: { before: want[2], after: got[2] },
  };
}

function mismatchHint(expected, found, text, at) {
  const fixed = /^\[(.+);\s*(\d+)\]$/;
  const want = fixed.exec(expected),
    got = fixed.exec(found);
  if (want && got && want[1] === got[1] && want[2] !== got[2]) {
    const delta = Number(want[2]) - Number(got[2]);
    if (Number.isSafeInteger(delta) && delta)
      return (
        (delta > 0 ? 'Add ' : 'Remove ') +
        Math.abs(delta) +
        (Math.abs(delta) === 1 ? ' item' : ' items') +
        ' or change the declared array length to ' +
        got[2] +
        '.'
      );
  }
  if (!at || !text || !expected || !found || expected === found) return '';
  const expression = text.slice(at.from, at.to);
  if (found === 'str' && /^u(?:8|16|32|64)$/.test(expected) && /^"[0-9][0-9_]*"$/.test(expression))
    return 'Remove the quotes to use a number here.';
  const before = text.slice(Math.max(0, at.from - 500), at.from);
  const field = before.match(/\b([A-Za-z_]\w*)\s*:\s*$/)?.[1];
  const record = before.match(/\b([A-Z]\w*)\s*\{[^{}]*$/)?.[1];
  if (field && record && /[{,]\s*\w+\s*:\s*$/.test(before))
    return (
      'Check the declared type of ' +
      record +
      '.' +
      field +
      ' or give it a value of type ' +
      expected +
      '.'
    );
  if (/^"[^"\n]*"$/.test(expression) && found === 'str' && /^[iu]\d+$/.test(expected))
    return 'Use an integer here. Quoted text has type str.';
  const result = before.match(/->\s*([^{}\n]+?)\s*\{\s*(?:return\s+)?$/)?.[1];
  if (result === expected && /^\s*\}/.test(text.slice(at.to, at.to + 80)))
    return (
      'Return a value of type ' + expected + ' or change the declared return type to ' + found + '.'
    );
  return '';
}

function mismatchError(msg, units) {
  const match = /^(?:([\w.]+): )?type_mismatch(?: ([\s\S]+))?$/.exec(msg);
  if (!match) return;
  const [, owner, raw = ''] = match;
  let evidence = {};
  if (raw.startsWith('{')) {
    try {
      evidence = JSON.parse(raw) || {};
    } catch {
      /* Older builds may only supply the code. */
    }
  } else if (raw) evidence.detail = raw.replace(/^\((.*)\)$/, '$1');
  const clean = (x) => (typeof x === 'string' ? x.trim() : '');
  const expected = clean(evidence.expected),
    found = clean(evidence.found);
  const at = evidenceRange(evidence, units);
  const location = at || locateError(msg, units);
  const text = units.find((u) => u.path === location.path)?.text;
  const hint =
    clean(evidence.detail) ||
    mismatchHint(expected, found, text, at) ||
    (!at
      ? location.path
        ? 'Check the return value, arguments and assignments in this function.'
        : 'The compiler did not report the exact expression.'
      : '') ||
    (!expected && !found ? 'Check the highlighted expression against its declared type.' : '');
  const title = 'Type mismatch' + (owner ? ' in ' + owner : '');
  const comparison =
    expected && found
      ? 'Expected ' + expected + ', found ' + found + '.'
      : expected
        ? 'Expected ' + expected + '.'
        : found
          ? 'Found ' + found + '.'
          : '';
  const message = [title + '.', comparison, hint, '(type_mismatch)'].filter(Boolean).join(' ');
  const target = arrayLengthTarget(expected, found, text, at);
  return Object.assign(Error(message), target || location, {
    mismatch: { owner, expected, found, hint, correction: target?.correction },
  });
}

// Keep the compiler code searchable, with an explanation and its original
// source span even when the error comes from a test or a generic instance.
function genericError(msg, units) {
  const match = /^(?:([\w.]+): )?(trait_impl|non_exhaustive_match|use_after_move|moved_read_param)(?: (.*))?$/.exec(msg);
  if (!match) return;
  const [, owner, code, raw] = match;
  let evidence = {};
  if (raw?.startsWith('{')) {
    try {
      evidence = JSON.parse(raw);
    } catch {
      return;
    }
  } else if (raw) evidence.detail = raw.replace(/^\((.*)\)$/, '$1');
  const trait = evidence.detail || 'the required trait';
  const missing = /^no arm matches (.+?)(?:;|$)/.exec(evidence.detail || '');
  const hints = {
    trait_impl: (evidence.found || 'This type') + ' does not implement ' + trait +
      '. Check the type argument or provide an implementation.',
    non_exhaustive_match: missing
      ? 'No match arm handles ' + missing[1] + '. Add the missing variants or a catch-all arm.'
      : 'This match leaves cases uncovered. Add the missing variants or a catch-all arm.',
    use_after_move: 'This value was already moved. Use it before transferring ownership or clone it first if its type allows it.',
    moved_read_param: evidence.detail === 'capture'
      ? 'This closure borrows the captured value. It cannot move it out.'
      : 'This parameter is borrowed. Declare it with move if the function should take ownership.',
  };
  const where = owner ? ' in ' + owner : '';
  return Object.assign(Error(hints[code] + ' (' + code + where + ')'), evidenceRange(evidence, units) || locateError(msg, units));
}

export function printReply(raw, host, units = []) {
  if (raw === 'checked') {
    host.output('Blood checked the entry point and its dependencies.\n');
    return 0;
  }
  if (raw === 'ok:') return 0;
  if (raw.startsWith('error:')) {
    const msg = raw.slice(6);
    const unbound = msg.match(/^(?:[\w.]+: )?unbound_name \((\w+)\)$/)?.[1];
    throw (
      mismatchError(msg, units) ||
      genericError(msg, units) ||
      Object.assign(Error('Blood · ' + msg), locateError(msg, units), { unbound })
    );
  }
  if (raw.startsWith('trap:')) throw Error('Blood VM trap · ' + raw.slice(5));
  const missingEntry = raw.match(/^gap:entry ([\w.]+) not found$/)?.[1];
  if (missingEntry)
    throw Object.assign(Error('Entry point ' + missingEntry + ' was not found.'), { missingEntry });
  if (raw.startsWith('gap:')) throw Error('Unsupported in Blood WASM · ' + raw.slice(4));
  if (raw.startsWith('stdout:')) {
    const parts = raw.match(/^stdout:(\d+):/);
    if (!parts) throw Error('Invalid console response.');
    host.output(raw.slice(parts[0].length));
    return Number(parts[1]);
  }
  if (raw.startsWith('value:') || raw.startsWith('text:')) {
    host.output(raw.slice(raw.indexOf(':') + 1) + '\n');
    return 0;
  }
  if (raw.startsWith('float:')) {
    const [, size, bits] = raw.split(':');
    const buf = new DataView(new ArrayBuffer(8));
    buf.setBigUint64(0, BigInt(bits), true);
    const read = buf['getFloat' + size];
    if (!read) throw Error('This browser cannot display f' + size + ' values.');
    host.output(String(read.call(buf, 0, true)) + '\n');
    return 0;
  }
  throw Error('Invalid reply from Blood WASM.');
}
