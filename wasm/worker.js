// Transport for Blood's compiler ABI. The Blood UI chooses every operation,
// including which source to compile, which test to run and how to resume.
const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
let compiler, debugVM, parser;

function decode64(s) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s);
  const raw = atob(s), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function load(source) {
  let bytes;
  if (source instanceof Blob) {
    bytes = decode64(await source.text());
  } else {
    const response = await fetch(source, { credentials: 'omit', redirect: 'error' });
    if (!response.ok) throw Error('Compiler fetch failed (' + response.status + ')');
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  // Compile as the bytes inflate, without materialising a second copy of
  // the entire decompressed compiler and standard library in JavaScript.
  let mod;
  if (bytes[0] === 31 && bytes[1] === 139) {
    const body = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
    mod = await WebAssembly.compileStreaming(new Response(body, {
      headers: { 'Content-Type': 'application/wasm' }
    }));
  } else mod = await WebAssembly.compile(bytes);
  const sections = WebAssembly.Module.customSections(mod, 'bloide.std.v1');
  if (WebAssembly.Module.imports(mod).length || sections.length !== 1 || !sections[0].byteLength)
    throw Error('Expected the self-contained Bloide compiler with its sealed standard library');
  return { mod, library: new Uint8Array(sections[0]) };
}

function instance(mod) {
  const wasm = new WebAssembly.Instance(mod).exports;
  wasm.__wasm_call_ctors?.();
  return wasm;
}

// Keep no typed views across an allocation or a call that can grow memory.
function invoke(wasm, req, library) {
  const allocations = [];
  function alloc(size) {
    const ptr = wasm.blood_alloc(size, 16) >>> 0;
    if (!ptr) throw Error('Compiler buffer allocation failed');
    allocations.push([ptr, size]);
    return ptr;
  }
  function put(value) {
    const bytes = typeof value === 'string' ? encode.encode(value) : value;
    const ptr = alloc(Math.max(1, bytes.length));
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
    return [ptr, bytes.length];
  }
  const capacity = 2 * 1024 * 1024;
  try {
    const out = alloc(capacity);
    let count;
    switch (req.op) {
      case 'tests':
        count = wasm.bloide_tests(...put(req.source), out, capacity);
        break;
      case 'run':
        count = wasm.bloide_run(...put(req.source), ...put(req.entry), req.mode, out, capacity, ...put(library));
        break;
      case 'resume':
        count = wasm.bloide_resume(BigInt(req.handle), ...put(req.command), out, capacity);
        break;
      default:
        throw Error('Unknown compiler operation');
    }
    if (count <= 0 || count > capacity) throw Error('Invalid compiler reply length');
    return decode.decode(new Uint8Array(wasm.memory.buffer, out, count));
  } finally {
    for (const [ptr, size] of allocations) wasm.blood_free(ptr, size);
  }
}

onmessage = async ({ data }) => {
  try {
    if (data.init) {
      compiler = load(data.init);
      await compiler;
      return;
    }
    const req = JSON.parse(data);
    const { mod, library } = await compiler;
    let wasm;
    if (req.op === 'tests') {
      wasm = parser ??= instance(mod);
    } else if (req.op === 'resume') {
      if (!debugVM) throw Error('Debug instance unavailable');
      wasm = debugVM;
    } else {
      parser = null;
      wasm = instance(mod);
      debugVM = req.mode === 2 ? wasm : null;
    }
    postMessage(invoke(wasm, req, library));
  } catch (error) {
    postMessage({ error: error.message || String(error) });
  }
};
