// Runs inside the opaque preview frame or in the exported static site.
// blood-web owns DOM adoption, event delegation, snapshots and WASM swaps.
import { createRuntime, mountIsland } from './blood-web/blood-core.min.js';
import './blood-web/blood-tap.min.js';

async function mount(root, bytes, previous) {
  const { instance } = await WebAssembly.instantiate(bytes);
  const props = new Uint8Array(previous == null ? 0 : 8);
  if (props.length) new DataView(props.buffer).setBigInt64(0, BigInt(previous), true);
  return mountIsland(root, createRuntime(instance.exports, bytes.length), 1, 'app', props);
}

if (WEB_PREVIEW) {
  let island, version, chain = Promise.resolve();
  const reply = (type, message) => parent.postMessage({ type, version, message }, '*');
  const fail = (error) => reply('web-error', error?.message || String(error));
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
      // Stage the new markup off screen. A failed draw leaves the old app usable.
      const doc = new DOMParser().parseFromString(data.html, 'text/html');
      const root = doc.getElementById('app');
      const prev = data.reset ? null : island?.root.getAttribute('data-bw-state');
      const next = data.bytes ? await mount(root, data.bytes, prev) : null;
      island?.unmount();
      island = next;
      putStyles(doc, data.styles);
      const html = document.documentElement;
      for (const attr of [...html.attributes]) html.removeAttribute(attr.name);
      for (const attr of doc.documentElement.attributes) html.setAttribute(attr.name, attr.value);
      // The CSP belongs to the initial document. Keep it across all updates.
      for (const node of [...document.head.childNodes])
        if (node.localName !== 'meta') node.remove();
      while (doc.head.firstChild) document.head.append(doc.head.firstChild);
      document.body.replaceWith(doc.body);
    } else {
      if (data.bytes) {
        const url = URL.createObjectURL(new Blob([data.bytes], { type: 'application/wasm' }));
        try {
          await island.swap(url);
        } finally {
          URL.revokeObjectURL(url);
        }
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
  async function start() {
    if (!BLOIDE_WASM) return;
    // Keep file:// usable when opened straight from an extracted ZIP.
    let bytes;
    if (location.protocol === 'file:') {
      bytes = Uint8Array.from(atob(BLOIDE_WASM), (c) => c.charCodeAt(0));
    } else {
      const response = await fetch('./app.wasm');
      if (!response.ok) throw Error('Could not load app.wasm (' + response.status + ')');
      bytes = await response.arrayBuffer();
    }
    await mount(document.getElementById('app'), bytes);
  }
  start().catch((error) => {
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.textContent = error.message;
    document.body.prepend(message);
  });
}
