// The browser owns DOM events, storage, files and workers. Blood owns the
// application state and returns a stream of length-prefixed UTF-8 effects.
const byId = id => document.getElementById(id);
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function decode64(s) {
  return Uint8Array.fromBase64 ? Uint8Array.fromBase64(s) : Uint8Array.from(atob(s), c => c.charCodeAt(0));
}
function encode64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
let worker, workerURL;
function post(request) {
  if (!worker) {
    const url = byId('compiler').dataset.url;
    // Send the inline payload by Blob reference. A file: worker cannot fetch
    // an opaque-origin Blob URL, and decoding belongs off the input thread.
    const init = url ? new URL(url, document.baseURI).href : new Blob([byId('compiler').textContent]);
    workerURL ??= URL.createObjectURL(new Blob([byId('worker-source').textContent], { type: 'text/javascript' }));
    const current = worker = new Worker(workerURL);
    current.onmessage = ({ data }) => {
      if (worker === current) send(typeof data === 'string' ? 'job' : 'failure', data.error ?? data);
    };
    current.onerror = event => {
      if (worker === current) send('failure', event.message || 'Compiler worker stopped.');
    };
    current.postMessage({ init });
  }
  worker.postMessage(request);
}

let wasm, state, packs, currentTheme;
const input = { ptr: 0, cap: 0 }, output = { ptr: 0, cap: 0 };
function reserve(buf, size) {
  if (buf.cap >= size) return;
  const capacity = 2 ** Math.ceil(Math.log2(Math.max(4096, size)));
  const next = wasm.blood_alloc(capacity, 16) >>> 0;
  if (!next) throw Error('Could not allocate an editor buffer.');
  if (buf.ptr) wasm.blood_free(buf.ptr, buf.cap);
  buf.ptr = next;
  buf.cap = capacity;
}

function send(op, data = '', x = 0, y = 0, flags = 0, event) {
  reserve(input, (op.length + data.length) * 3);
  const bytes = new Uint8Array(wasm.memory.buffer, input.ptr, input.cap);
  const a = encoder.encodeInto(op, bytes).written;
  const b = encoder.encodeInto(data, bytes.subarray(a)).written;
  let size = wasm.studio_event(state, input.ptr, a, input.ptr + a, b, x, y, flags, output.ptr, output.cap) >>> 0;
  if (!size) return;
  if (size > output.cap) {
    reserve(output, size);
    size = wasm.studio_drain(state, output.ptr, output.cap) >>> 0;
  }
  // Finish decoding before callbacks can re-enter Blood or grow memory.
  const dataView = new DataView(wasm.memory.buffer, output.ptr, size);
  const fields = [];
  for (let i = 0; i < size;) {
    const length = dataView.getUint32(i, true);
    i += 4;
    fields.push(decoder.decode(new Uint8Array(dataView.buffer, output.ptr + i, length)));
    i += length;
  }
  let scroll, caret;
  for (let i = 0; i < fields.length; i += 3) {
    const kind = fields[i], target = fields[i + 1], value = fields[i + 2];
    if (kind === 'scroll') scroll = [target, Number(value)];
    else if (kind === 'reveal') caret = target;
    else effect(kind, target, value, event);
  }
  // Heights and virtual rows must be in the DOM before applying scroll.
  if (scroll) byId(scroll[0]).scrollTop = scroll[1];
  if (caret) reveal(byId(caret));
}

function reveal(caret) {
  if (!caret) return;
  const viewport = byId('viewport');
  const box = viewport.getBoundingClientRect();
  const x = caret.getBoundingClientRect().left;
  const left = box.left + (caret.closest('.line')?.querySelector('button')?.offsetWidth || 0) + 6;
  const right = box.left + viewport.clientWidth - 12;
  if (x < left) viewport.scrollLeft += x - left;
  else if (x > right) viewport.scrollLeft += x - right;
}

const timers = new Map();
function effect(kind, target, value, event) {
  switch (kind) {
    case 'html': byId(target).innerHTML = value; break;
    case 'text': byId(target).textContent = value; break;
    case 'show': byId(target).hidden = !value; break;
    case 'value': byId(target).value = value; break;
    case 'focus':
      byId(target).focus({ preventScroll: true });
      if (target === 'response' || target === 'query') byId(target).select();
      break;
    case 'expose': byId(target).querySelector(value)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); break;
    case 'height': byId(target).style.height = value + 'px'; break;
    case 'theme':
      document.documentElement.style.setProperty('--size', value + 'px');
      if (currentTheme !== target) {
        currentTheme = target;
        packs?.choose(target);
      }
      break;
    case 'extensions': packs.open(); break;
    case 'packs': packs.apply(JSON.parse(value)); break;
    case 'read': send(value, byId(target).textContent); break;
    case 'store':
      try { localStorage.setItem(target, value); }
      catch { send('error', 'Local storage unavailable. Export your work.'); break; }
      send('stored');
      break;
    case 'later':
      clearTimeout(timers.get(target));
      timers.set(target, setTimeout(() => send('later', target), Number(value)));
      break;
    case 'worker':
      try { post(value); } catch (error) { send('failure', error.message); }
      break;
    case 'terminate':
      worker?.terminate();
      worker = null;
      break;
    case 'open': byId(target).click(); break;
    case 'download':
    case 'download-zip': {
      const zip = kind === 'download-zip';
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([zip ? decode64(value) : value],
        { type: zip ? 'application/zip' : 'text/plain;charset=utf-8' }));
      link.download = target;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      break;
    }
    case 'block': event?.preventDefault(); break;
    case 'clipboard':
      event.clipboardData.setData('text/plain', value);
      event.preventDefault();
      break;
  }
}

const modifiers = e => (e.ctrlKey || e.metaKey ? 1 : 0) | (e.shiftKey ? 2 : 0) | (e.altKey ? 4 : 0);
function listen() {
  const viewport = byId('viewport'), entry = byId('entry'), modal = byId('modal');
  packs = extensionHost(modal, raw => send('packs', raw), reply => {
    if (reply.colour) {
      currentTheme = reply.colour;
      document.documentElement.dataset.theme = reply.base === 'blood dracula' ? 'dracula' : reply.base;
    }
  }, () => entry.focus({ preventScroll: true }));
  packs.start(currentTheme);
  const update = () => {
    if (!viewport.hidden) send('viewport', '', Math.max(0, viewport.scrollTop), viewport.clientHeight);
  };
  new ResizeObserver(update).observe(viewport);
  viewport.addEventListener('scroll', update, { passive: true });
  viewport.addEventListener('wheel', e => {
    if ((e.ctrlKey || e.metaKey) && e.deltaY) send('wheel', '', Number(e.deltaY > 0), 0, modifiers(e), e);
  }, { passive: false });
  document.addEventListener('click', e => {
    if (modal.contains(e.target)) return;
    const item = e.target.closest('[data-act]');
    if (item) send('act', item.dataset.act, Number(item.dataset.n) || 0, Number(item.dataset.y) || 0, modifiers(e), e);
    else if (!e.target.closest('code[data-row], #menu, #dialog, #popup') &&
             ['menu', 'dialog', 'popup'].some(id => !byId(id).hidden)) send('act', 'cancel');
  });
  document.addEventListener('keydown', e => {
    if (!modal.open && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229)
      send('key', e.key, 0, 0, modifiers(e) | (e.target === entry ? 8 : 0), e);
  });
  for (const name of ['copy', 'cut']) entry.addEventListener(name, e => send(name, '', 0, 0, 0, e));
  entry.addEventListener('paste', e => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (text) send('text', text);
  });
  function commit() {
    const text = entry.value;
    entry.value = '';
    if (text) send('text', text);
  }
  // Avoid allocating a second DOM edit history for committed text.
  // Leave native composition alone until the IME has finished.
  entry.addEventListener('beforeinput', e => {
    if (e.cancelable && !e.isComposing && e.inputType === 'insertText' && e.data) {
      e.preventDefault();
      send('text', e.data);
    }
  });
  entry.addEventListener('input', e => { if (!e.isComposing) commit(); });
  entry.addEventListener('compositionend', () => queueMicrotask(commit));
  byId('prompt').addEventListener('submit', e => {
    e.preventDefault();
    send('answer', byId('response').value);
  });
  byId('response').addEventListener('input', e => send('filter', e.target.value));
  for (const id of ['query', 'replacement']) byId(id).addEventListener('input', e => send(id, e.target.value));
  for (const id of ['source', 'zip']) byId(id).addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > Number(e.target.dataset.max)) throw Error('File is too large to open.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (id === 'zip') send('zip', encode64(bytes));
      else {
        const text = decoder.decode(bytes);
        send('file', file.name);
        send('source', text);
      }
    } catch (error) { send('error', error.message); }
  });

  // DOM Range measures offsets in the same UTF-16 units as the Blood buffer.
  function locate(e, flags) {
    const code = e.target.closest('code[data-row]');
    if (!code) return false;
    const pos = document.caretPositionFromPoint?.(e.clientX, e.clientY);
    const fallback = !pos && document.caretRangeFromPoint?.(e.clientX, e.clientY);
    const node = pos?.offsetNode ?? fallback?.startContainer;
    let col = code.textContent.length;
    if (node && code.contains(node)) {
      const range = document.createRange();
      range.selectNodeContents(code);
      range.setEnd(node, pos?.offset ?? fallback.startOffset);
      col = range.toString().length;
    }
    send('locate', '', Number(code.dataset.row), col, flags, e);
    return true;
  }
  let drag = false;
  viewport.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    drag = locate(e, modifiers(e) | (e.detail === 2 ? 8 : 0));
    if (drag) e.preventDefault();
  });
  viewport.addEventListener('mousemove', e => { if (drag && (e.buttons & 1)) locate(e, 2); });
  document.addEventListener('mouseup', () => { drag = false; });
  window.addEventListener('pagehide', () => send('save'));
  update();
}

async function start() {
  const bytes = decode64(byId('studio').textContent);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const { instance } = await WebAssembly.instantiate(await new Response(stream).arrayBuffer(), {});
  wasm = instance.exports;
  wasm.__wasm_call_ctors?.();
  state = wasm.studio_create();
  reserve(output, 65536);
  let snapshot = '';
  try { snapshot = localStorage.getItem(byId('app').dataset.key) || ''; } catch {}
  send('boot', snapshot);
  listen();
}
start().catch(error => { byId('app').textContent = 'Cannot open Bloide. ' + error.message; });
