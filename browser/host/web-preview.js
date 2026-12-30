import { buildWeb, readWeb, sameBlood, siteArchive } from './web-project.js';

// A new opaque origin for each preview session. No editor storage, parent
// navigation, project scripts or network access. Only the bundled client runs.
function framePage() {
  const nonce = crypto.getRandomValues(new Uint32Array(4)).join('');
  const policy = "default-src 'none'; script-src 'nonce-" + nonce + "' 'wasm-unsafe-eval'; " +
    "style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src blob:; " +
    "base-uri 'none'; form-action 'none'";
  return '<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="' +
    policy + '"><body><script nonce="' + nonce + '">' +
    WEB_FRAME_CLIENT.replace(/<\/script/gi, '<\\/script') + '</script>';
}

export function installWeb({ read, btn, icon, download, toast, resize, ensureActive }) {
  const panel = document.createElement('section');
  panel.id = 'web-preview';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Live preview');
  panel.innerHTML =
    '<div class="web-bar">' + icon('PanelsTopLeft', 16) +
    '<strong>Preview</strong><span id="web-status" role="status"></span>' +
    '<div class="grow"></div>' +
    btn('restartWeb', 'RotateCw', 'Restart Web App') +
    btn('expandWeb', 'Maximize', 'Expand preview') +
    '<button data-act="exportSite" title="Export site as ZIP">' + icon('Download', 15) + 'Export</button>' +
    btn('closeWeb', 'X', 'Close preview') + '</div>' +
    '<div id="web-error" role="alert" hidden></div>';
  const surface = document.querySelector('#surface');
  surface.append(panel);
  const status = panel.querySelector('#web-status');
  const error = panel.querySelector('#web-error');
  let frame, timer, abort, committed, pending, version = 0, exporting = false;
  const isProject = () => read().files.some((f) => f.path === 'index.html');
  const visible = () => !panel.hidden;

  function state(label, message = '') {
    status.textContent = label;
    error.hidden = !message;
    error.textContent = message;
  }
  function stopBuild() {
    clearTimeout(timer);
    abort?.abort();
    abort = null;
    // The frame may already have applied a change we haven't heard back
    // about. Resend the complete page on the next update in that case.
    if (pending) committed = pending = null;
    version++;
  }
  function changed() {
    if (!visible()) return;
    stopBuild();
    timer = setTimeout(() => refresh(false), 200);
  }
  async function refresh(reset) {
    stopBuild();
    const id = version;
    state('Building');
    try {
      const page = readWeb(read().files);
      const replace = reset || !committed || committed.html !== page.html;
      const compile = replace || !sameBlood(committed, page);
      abort = new AbortController();
      const bytes = compile ? await buildWeb(page, abort.signal) : null;
      if (id !== version) return;
      pending = page;
      frame.contentWindow.postMessage({
        type: 'web-update', version: id, reset,
        html: replace ? page.html : null, styles: page.sheets, bytes,
      }, '*');
    } catch (e) {
      if (id === version) state('Error', e.message);
    }
  }
  window.addEventListener('message', ({ source, data }) => {
    if (!frame || source !== frame.contentWindow) return;
    if (data?.type === 'web-ready') return refresh(true);
    if (data?.version !== version) return;
    if (data.type === 'web-error') state('Error', data.message);
    if (data.type === 'web-applied') {
      committed = pending;
      pending = null;
      state('Live');
    }
  });
  function expand(full) {
    surface.classList.toggle('web-full', full);
    const button = panel.querySelector('[data-act="expandWeb"]');
    button.innerHTML = icon(full ? 'Minimize' : 'Maximize');
    button.title = full ? 'Restore split view' : 'Expand preview';
    button.setAttribute('aria-label', button.title);
    resize();
  }
  function close() {
    if (!visible()) return;
    stopBuild();
    panel.hidden = true;
    frame.remove();
    frame = committed = pending = null;
    surface.classList.remove('web-open');
    expand(false);
  }
  function open() {
    if (!isProject()) return toast('Create a Web App or add index.html first');
    ensureActive();
    if (visible()) return refresh(true);
    panel.hidden = false;
    surface.classList.add('web-open');
    state('Building');
    frame = document.createElement('iframe');
    frame.id = 'web-frame';
    frame.title = 'Web App preview';
    frame.sandbox = 'allow-scripts';
    frame.referrerPolicy = 'no-referrer';
    frame.srcdoc = framePage();
    panel.append(frame);
    resize();
  }
  async function exportSite() {
    if (exporting) return;
    exporting = true;
    try {
      // Always build the current source, even if a stale preview is on screen.
      const { project, files } = read();
      const page = readWeb(files);
      const bytes = await buildWeb(page);
      const name = project.replace(/[^\w-]/g, '-') + '-site.zip';
      download(name, siteArchive(page, bytes), 'application/zip');
      toast('Downloading ' + name);
    } catch (e) {
      toast(e.message);
    } finally {
      exporting = false;
    }
  }
  return {
    isProject, visible, changed, open, close,
    actions: {
      preview: () => visible() ? close() : open(),
      restartWeb: open,
      expandWeb: () => expand(!surface.classList.contains('web-full')),
      closeWeb: close,
      exportSite,
    },
  };
}
