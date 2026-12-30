import { compilerSession, instantiateCompiler, printReply, projectSources } from './compiler.js';

const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// The compiler parses each original file, including its scope changes, quotes
// and attributes. Don't translate test bodies to functions or guess their
// names from source text. Blood links one named test at a time.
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
    // convert to the editor's UTF-16 indices, including for non-BMP names.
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

function campaign(result) {
  const noun = result.property ? 'trial' : 'case';
  const count = result.ran + ' ' + noun + (result.ran === 1 ? '' : 's');
  if (result.status === 'pass' && result.ran > 0) return { suffix: ' · ' + count };
  if (result.status === 'skip') return { skip: true, suffix: ' · ' + result.detail };
  const seed = result.seed === '' ? '' : ' · seed ' + result.seed;
  const message = (result.detail || 'No verdict from Blood') + ' · ' + count + seed;
  const evidence = [];
  if (result.original) evidence.push('Original  ' + result.original);
  if (result.reduced) evidence.push('Reduced   ' + result.reduced + ' (' + result.probes + ' probes)');
  throw Object.assign(Error(message), { evidence });
}

function runCase(test, host, mod, lib, source, units) {
  // Mode 3 selects Blood's runner. It compiles once, generates inputs and
  // runs all cases in the VM, keeping u64 seeds and replay tokens lossless.
  const reply = compilerSession(mod).start(source, test.entry, test.parameterised ? 3 : 0, lib);
  if (reply.startsWith('cases:')) return campaign(JSON.parse(reply.slice(6)));
  // A quoted test name can contain punctuation (even ": "). Remove only
  // that exact owner, so printReply can still read structured type evidence
  // or identify the actual helper that failed in another source unit.
  const owner = 'error:' + test.entry + ': ';
  const raw = reply.startsWith(owner) ? 'error:' + reply.slice(owner.length) : reply;
  const status = printReply(raw, host, units);
  if (test.parameterised) throw Error('Blood WASM returned no test results.');
  if (status !== 0) throw Error('Test exited with code ' + status);
  return { suffix: '' };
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
      const { skip, suffix } = runCase(test, host, mod, lib, source, units);
      host.output((skip ? 'skip  ' : 'pass  ') + name + suffix + '\n');
      if (skip) skipped++;
      else passed++;
    } catch (e) {
      failed++;
      if (!e.path) Object.assign(e, test.at);
      host.output('fail  ' + name + '\n  ' + e.path + ':' + e.line + '  ' + e.message + '\n', 'stderr');
      for (const row of e.evidence ?? []) host.output('  ' + row + '\n', 'stderr');
      host.diagnostic?.(e);
    }
    // Let the worker flush progress even when a suite takes several seconds.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  host.output(passed + ' passed, ' + failed + ' failed, ' + skipped + ' skipped\n');
  return failed ? 1 : passed ? 0 : 2;
}
