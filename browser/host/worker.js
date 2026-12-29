// Compilation and execution stay on this worker. Only the packaged WASM
// compiler asset is fetched. The editor can stop any job by terminating it.
import { execute, parseProject } from './offline.js';
import { debugBlood } from './wasm-debug.js';
import { runBloodTests } from './wasm-tests.js';
import { compileWasm } from './to-wasm.js';
import { loadCompiler, invokeBlood, printReply, projectSources, readsInput } from './compiler.js';
let waiting = null,
  started = false,
  written = 0,
  pending = '',
  channel = 'stdout',
  scheduled = false;
function flush() {
  if (pending) postMessage({ type: 'output', text: pending, stream: channel });
  pending = '';
  scheduled = false;
}
function request(message) {
  flush();
  return new Promise((resolve) => {
    waiting = resolve;
    postMessage(message);
  });
}
function diagnostic(e, type = 'failure') {
  postMessage({
    type,
    text: e?.message ?? String(e),
    path: e?.path,
    line: e?.line,
    from: e?.from,
    to: e?.to,
    missingEntry: e?.missingEntry,
    unbound: e?.unbound,
    mismatch: e?.mismatch,
  });
}
const host = {
  diagnostic(e) {
    diagnostic(e, 'diagnostic');
  },
  output(text, stream = 'stdout') {
    text = String(text);
    written += text.length;
    if (written > 1500000) throw new Error('Output limit reached. Stop printing or shorten the loop.');
    if (stream !== channel || pending.length > 8192) flush();
    channel = stream;
    pending += text;
    if (!scheduled) {
      scheduled = true;
      setTimeout(flush, 12);
    }
  },
  input() {
    return request({ type: 'input' });
  },
  pause(info) {
    return request({ ...info, type: 'pause' });
  },
};
function engine(name, note, state) {
  postMessage({ type: 'engine', name, note, state });
}
async function run(data) {
  const { mode, files, entry } = data;
  if (mode === 'exportWasm') {
    engine('WASM subset', 'Standalone export uses the Bloide subset compiler.', 'Exporting');
    const { bytes } = compileWasm(parseProject(files), entry);
    postMessage({ type: 'artifact', bytes }, [bytes.buffer]);
    return 0;
  }
  const input = data.compiler && mode !== 'test' ? projectSources(files, entry) : null;
  const interactive = input && mode === 'run' && readsInput(input.units);
  if (!data.compiler || mode === 'interpret' || interactive) {
    engine(
      'Interpreter',
      interactive
        ? 'Interactive input uses the Bloide interpreter.'
        : 'Bloide interpreter · Blood subset',
    );
    return execute({ ...data, mode: mode === 'interpret' ? 'run' : mode }, host);
  }
  let mod = data.module;
  if (!mod) {
    engine('Blood WASM', 'Loading the local Blood compiler…', 'Loading compiler');
    try {
      mod = await loadCompiler(data.compiler);
    } catch (e) {
      throw Error('Cannot load Blood WASM. ' + e.message + ' You can still use Run with interpreter.');
    }
    // Some file: or isolated browser contexts cannot clone a WebAssembly.Module.
    try {
      postMessage({ type: 'compiler', module: mod });
    } catch {}
  }
  // Keep the property library out of the usual edit/check loop. An inline
  // property still needs its resolver hooks when compiling the main entry.
  const library = GUEST_STD + (mode === 'test' || /\b(?:prop|Tape|Draw|Gen)\b/.test(input.source)
    ? GUEST_TAPE : '');
  if (mode === 'test') {
    engine('Blood WASM', 'Blood 0.0.26 · tests', 'Testing');
    return runBloodTests(data, host, mod, library);
  }
  engine('Blood WASM', 'Blood 0.0.26 · ' + input.entry, mode === 'check' ? 'Checking' : 'Compiling');
  if (mode === 'debug') return debugBlood(input, host, mod, library, data.breakpoints);
  const reply = invokeBlood(mod, input.source, input.entry, mode === 'check', library);
  return printReply(reply, host, input.units);
}
onmessage = async ({ data }) => {
  if (waiting) {
    const wake = waiting;
    waiting = null;
    wake(data);
    return;
  }
  if (started) return;
  started = true;
  try {
    const code = await run(data);
    flush();
    postMessage({ type: 'exit', code: code ?? 0 });
  } catch (e) {
    flush();
    diagnostic(e);
  }
};
