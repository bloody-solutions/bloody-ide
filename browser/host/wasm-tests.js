import { instantiateCompiler, invokeBlood, printReply, projectSources } from './compiler.js';

const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// The compiler parses each original file, including its scope changes, quotes
// and attributes. Don't translate test bodies to functions or guess their
// names from source text. The VM links one named test directly as its entry.
function declarations(wasm, bytes) {
  const size = Math.max(bytes.length, 1);
  const input = wasm.blood_alloc(size, 16) >>> 0;
  if (!input) throw Error('Blood WASM could not allocate a source buffer.');
  try {
    new Uint8Array(wasm.memory.buffer, input, bytes.length).set(bytes);
    let needed = 4096;
    for (let attempt = 0; attempt < 2; attempt++) {
      const capacity = needed;
      const out = wasm.blood_alloc(capacity, 16) >>> 0;
      if (!out) throw Error('Blood WASM could not allocate a test list.');
      try {
        needed = wasm.bloide_tests(input, bytes.length, out, capacity) >>> 0;
        if (needed && needed <= capacity)
          return JSON.parse(decode.decode(new Uint8Array(wasm.memory.buffer, out, needed)));
      } finally {
        wasm.blood_free(out, capacity);
      }
    }
    throw Error('Blood WASM could not read test declarations.');
  } finally {
    wasm.blood_free(input, size);
  }
}

function discover(mod, units) {
  const wasm = instantiateCompiler(mod).exports;
  const cases = [];
  for (const { path, text } of units) {
    const bytes = encode.encode(text);
    // Blood reports ordered UTF-8 byte ranges. Walk the file just once to
    // convert to CodeMirror's UTF-16 indices, including for non-BMP names.
    let cursor = 0,
      line = 1,
      offset = 0;
    function advance(end) {
      const chunk = decode.decode(bytes.subarray(cursor, end));
      cursor = end;
      offset += chunk.length;
      line += chunk.split('\n').length - 1;
      return offset;
    }
    for (const item of declarations(wasm, bytes)) {
      const at = { path, from: advance(item.lo), line, to: advance(item.hi) };
      if (item.issue) throw Object.assign(Error(item.issue), at);
      const entry = item.ns ? item.ns + '.' + item.name : item.name;
      cases.push({ ...item, entry, at });
    }
  }
  return cases;
}

function runCase(test, host, mod, lib, source, units) {
  if (test.parameterised)
    throw Error('Property and parameterised tests require the native Blood test runner.');
  // A fresh instance isolates each test's heap, step budget and simulated disk.
  const reply = invokeBlood(mod, source, test.entry, false, lib);
  // A quoted test name can contain punctuation (even ": "). Remove only
  // that exact owner, so printReply can still read structured type evidence
  // or identify the actual helper that failed in another source unit.
  const owner = 'error:' + test.entry + ': ';
  const raw = reply.startsWith(owner) ? 'error:' + reply.slice(owner.length) : reply;
  const status = printReply(raw, host, units);
  if (status !== 0) throw Error('Test exited with code ' + status);
}

export async function runBloodTests({ files }, host, mod, lib) {
  const { source, units } = projectSources(files, undefined, true);
  const cases = discover(mod, units);
  let passed = 0,
    failed = 0,
    skipped = 0;
  for (const test of cases) {
    const name = test.name.replace(/[\n\r]/g, ' ');
    if (test.skip) {
      host.output('skip  ' + name + '\n');
      skipped++;
      continue;
    }
    try {
      runCase(test, host, mod, lib, source, units);
      host.output('pass  ' + name + '\n');
      passed++;
    } catch (e) {
      failed++;
      if (!e.path) Object.assign(e, test.at);
      host.output('fail  ' + name + '\n  ' + e.path + ':' + e.line + '  ' + e.message + '\n', 'stderr');
      host.diagnostic?.(e);
    }
    // Let the worker flush progress even when a suite takes several seconds.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  host.output(passed + ' passed, ' + failed + ' failed, ' + skipped + ' skipped\n');
  return failed ? 1 : passed ? 0 : 2;
}
