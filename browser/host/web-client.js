// Runs in the opaque preview or the exported page. The v4 runtime handles
// adoption, delegated input, reconciliation, commands and snapshots.
import { createRuntime, hexToBytes, mountIsland, preloadFeatures, loadWasmInstance } from './blood-web/blood-core.min.js';
import './blood-web/blood-tap.min.js';
import 'bw:canvas2d';
import 'bw:gpu';
import 'bw:audio';
import { scheduleBoot } from 'bw:schedule';

let active, version, chain = Promise.resolve();
const reply = (type, message) => parent.postMessage({ type, version, message }, '*');
function fail(error) {
  const message = error?.message || String(error);
  if (WEB_PREVIEW) reply('web-error', message);
  else {
    const output = document.createElement('p');
    output.setAttribute('role', 'alert');
    output.textContent = message;
    document.body.prepend(output);
  }
}

async function runtime(data, path) {
  if (!data) return loadWasmInstance('./' + path.split('/').map(encodeURIComponent).join('/'));
  if (!data.has(path)) throw Error('Missing module ' + path);
  const bytes = data.get(path);
  const {instance} = await WebAssembly.instantiate(bytes, {});
  instance.exports.__wasm_call_ctors?.();
  return createRuntime(instance.exports, bytes.length);
}

function teardown(session, retain = new Set()) {
  if (!session) return;
  session.closed = true;
  for (const handle of session.handles.values()) if (!retain.has(handle)) handle.unmount();
  for (const clean of session.cleanup) clean();
}

// Keep the mounted DOM and handlers through unrelated HTML edits. Match
// repeated instances by a stable id or by their position, name and props.
async function prepare(doc, modules, old) {
  const session = { modules, handles: new Map(), pending: new Map(), specs: new Map(), cleanup: [] };
  const keep = new Map(), retained = new Set();
  const roots = [...doc.querySelectorAll('[data-bw-island]')];
  const simple = !roots.length && doc.querySelector('#app') &&
    doc.querySelector('[data-bw-action], [data-bw-value]:not([data-bw-tap])');
  if (simple) roots.push(doc.querySelector('#app'));

  async function mount(root) {
    const spec = session.specs.get(root);
    if (session.closed || !spec) return;
    if (session.handles.has(root)) return session.handles.get(root);
    if (session.pending.has(root)) return session.pending.get(root);
    const task = (async () => {
      const [rt] = await Promise.all([
        runtime(session.modules, spec.path), preloadFeatures(root.dataset.bwFeat || ''),
      ]);
      if (session.closed) return;
      const handle = mountIsland(root, rt, spec.id, spec.name, spec.props);
      session.handles.set(root, handle);
      return handle;
    })();
    session.pending.set(root, task);
    try { return await task; }
    finally { session.pending.delete(root); }
  }
  const start = (root) => mount(root).catch(fail);
  try {
    for (const [index, root] of roots.entries()) {
      const name = simple ? 'app' : root.dataset.bwIsland;
      const path = simple ? 'app.wasm' : root.dataset.bwSrc;
      const key = JSON.stringify([root.id || index, name, path, root.dataset.bwProps, root.dataset.bwBoot, root.dataset.bwFeat]);
      const prev = old && [...old.handles.values()].find((h) =>
        !retained.has(h) && old.specs.get(h.root).key === key);
      if (prev && !simple && old.specs.get(prev.root).markup === root.outerHTML &&
          old.modules.get(path) === modules.get(path)) {
        retained.add(prev);
        keep.set(root, prev.root);
        session.handles.set(prev.root, prev);
        session.specs.set(prev.root, old.specs.get(prev.root));
        continue;
      }
      let props = hexToBytes(root.dataset.bwProps || '');
      if (simple && prev) {
        props = new Uint8Array(8);
        new DataView(props.buffer).setBigInt64(0, BigInt(prev.root.dataset.bwState), true);
      }
      session.specs.set(root, {name, path, key, props, id: index + 1, markup: root.outerHTML});
      if (simple || !['idle','manual','interact','visible'].includes(root.dataset.bwBoot))
        await mount(root);
    }
  } catch (error) {
    teardown(session, retained);
    throw error;
  }
  teardown(active, retained);
  for (const [root, previous] of keep) root.replaceWith(previous);
  active = session;
  window.__bwBoot = start;
  Object.defineProperty(window, '__bwIslands', {configurable: true, get: () => [...active.handles.values()]});
  return () => {
    for (const root of session.specs.keys()) {
      if (session.handles.has(root)) continue;
      // Release a pending visibility observer when a new page replaces the old one.
      if (root.dataset.bwBoot === 'visible' && typeof IntersectionObserver === 'function') {
        const observer = new IntersectionObserver((entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            observer.disconnect();
            start(root);
          }
        });
        observer.observe(root);
        session.cleanup.push(() => observer.disconnect());
      } else scheduleBoot(root, start);
    }
  };
}

if (WEB_PREVIEW) {
  window.addEventListener('error', (event) => fail(event.error || event.message));
  window.addEventListener('unhandledrejection', (event) => fail(event.reason));
  document.addEventListener('submit', (event) => event.preventDefault());
  document.addEventListener('click', (event) => {
    if (event.target.closest('a, area')) event.preventDefault();
  });
  const putStyles = (root, styles) => {
    root.querySelectorAll('style[data-bloide-sheet]').forEach((style, i) => {
      style.textContent = styles[i];
    });
  };
  async function update(data) {
    version = data.version;
    if (data.html != null) {
      const doc = new DOMParser().parseFromString(data.html, 'text/html');
      const schedule = await prepare(doc, data.modules || active.modules, data.reset ? null : active);
      putStyles(doc, data.styles);
      const html = document.documentElement;
      for (const attr of [...html.attributes]) html.removeAttribute(attr.name);
      for (const attr of doc.documentElement.attributes) html.setAttribute(attr.name, attr.value);
      for (const node of [...document.head.childNodes])
        if (node.localName !== 'meta') node.remove();
      while (doc.head.firstChild) document.head.append(doc.head.firstChild);
      document.body.replaceWith(doc.body);
      schedule();
    } else {
      if (data.modules) {
        await Promise.all(active.pending.values());
        for (const [root, handle] of active.handles) {
          const bytes = data.modules.get(active.specs.get(root).path);
          const url = URL.createObjectURL(new Blob([bytes], {type:'application/wasm'}));
          try { await handle.swap(url); }
          finally { URL.revokeObjectURL(url); }
        }
        active.modules = data.modules;
      }
      putStyles(document, data.styles);
    }
    reply('web-applied');
  }
  window.addEventListener('message', ({ source, data }) => {
    if (source !== parent || data?.type !== 'web-update') return;
    chain = chain.then(() => update(data)).catch(fail);
  });
  reply('web-ready');
} else {
  const modules = location.protocol === 'file:' ? new Map(BLOIDE_MODULES.map(([path, data]) =>
    [path, Uint8Array.from(atob(data), (c) => c.charCodeAt(0))])) : null;
  prepare(document, modules, null).then((schedule) => schedule()).catch(fail);
}
