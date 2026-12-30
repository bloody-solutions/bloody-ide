import { buildWeb, readWeb, sameBlood, siteArchive } from './web-project.js';
import { local, configName, command, decode, downloadTools, stopLocal, settings } from './web-local.js';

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
    btn('webDocs', 'BookOpen', 'Web documentation') +
    btn('restartWeb', 'RotateCw', 'Restart Web App') +
    btn('expandWeb', 'Maximize', 'Expand preview') +
    '<button data-act="exportSite" title="Export site as ZIP">' + icon('Download', 15) + 'Export</button>' +
    btn('closeWeb', 'X', 'Close preview') + '</div>' +
    '<div id="web-error" role="alert" hidden></div>' +
    '<div id="web-launch" hidden><div>' + icon('PanelsTopLeft', 25) +
    '<h2>Blood Web Tools</h2><p></p><a target="_blank" rel="noopener noreferrer" hidden>Open in browser</a>' +
    '<button data-act="webTools">Download tools with project</button>' +
    '<code>python3 bloide_web.py --trust-projects</code></div></div>';
  const surface = document.querySelector('#surface');
  surface.append(panel);
  const status = panel.querySelector('#web-status');
  const error = panel.querySelector('#web-error');
  let frame, timer, abort, committed, pending, version = 0, exporting = false;
  const launch = panel.querySelector('#web-launch');
  const link = launch.querySelector('a');
  const full = () => read().files.some((f) => f.path === configName);
  const isProject = () => full() || read().files.some((f) => f.path === 'index.html');
  const visible = () => !panel.hidden;
  const button = (action) => panel.querySelector('[data-act="' + action + '"]');
  let liveServer = false, nativeFrame, loading = false;
  function banner(text, url = '') {
    launch.hidden = !text;
    launch.querySelector('p').textContent = text;
    launch.querySelector('code').hidden = local;
    button('webTools').hidden = local;
    link.hidden = !url;
    if (url) link.href = url;
    if (frame) frame.hidden = !!text || !!nativeFrame;
  }
  function needTools() {
    state('Local build');
    banner('Extract the ZIP and run the command below in its folder. It opens this project with the local compiler. Requires Blood 0.0.26, Python 3.10+, Clang and wasm-ld. Only run projects you trust.');
  }
  async function tools() {
    if (loading) return;
    loading = true;
    button('webTools').disabled = true;
    toast('Packaging your project with Web Tools…');
    try { await downloadTools(read(), download); }
    catch (e) { toast(e.message); }
    finally { loading = button('webTools').disabled = false; }
  }
  async function runCommand(mode) {
    if (!local) return needToolsOrOpen();
    const {files} = read();
    try {
      toast('Running blood ' + mode + '…');
      const {message} = await command(files, mode);
      if (files === read().files) toast(message.slice(-250));
    } catch (e) {
      if (!visible()) open(false);
      state('Error', e.message);
    }
  }
  function needToolsOrOpen() {
    if (!visible()) open(false);
    needTools();
  }
  async function native(files, config, reset, id) {
    if (!local) return needTools();
    const mode = config.server ? (liveServer && !reset ? 'sync' : 'serve') : 'preview';
    if (!nativeFrame && !liveServer) banner('Building your workspace with Blood 0.0.26…');
    const result = await command(files, mode, abort.signal);
    if (id !== version) return;
    if (result.url && !/^http:\/\/127\.0\.0\.1:\d+\/$/.test(result.url)) throw Error('Invalid local preview URL.');
    liveServer = !!config.server;
    if (mode === 'serve') {
      nativeFrame?.remove();
      nativeFrame = null;
      banner('The server is running on your computer. Open it in a new tab to use the app. Close this preview to stop the server.', result.url);
    } else if (mode === 'preview') {
      nativeFrame?.remove();
      nativeFrame = document.createElement('iframe');
      nativeFrame.title = 'Local site';
      nativeFrame.className = 'local-web';
      nativeFrame.referrerPolicy = 'no-referrer';
      nativeFrame.sandbox = 'allow-scripts allow-same-origin allow-forms';
      nativeFrame.src = result.url;
      panel.append(nativeFrame);
      banner('');
    }
    state('Live');
  }

  function state(label, message = '') {
    status.textContent = label;
    error.hidden = !message;
    error.textContent = message;
    if (!local && message.includes('Use Web Tools') && launch.hidden) {
      const install = document.createElement('button');
      install.textContent = 'Download Web Tools + project';
      install.dataset.act = 'webTools';
      error.append(install);
    }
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
    timer = setTimeout(() => refresh(false), full() && local ? 500 : 200);
  }
  async function refresh(reset) {
    stopBuild();
    const id = version;
    state('Building');
    try {
      const {files} = read();
      const config = settings(files);
      abort = new AbortController();
      button('exportSite').hidden = !!config.server;
      if (config.server || config.site) return await native(files, config, reset, id);
      if (liveServer || nativeFrame) {
        nativeFrame?.remove();
        nativeFrame = null;
        liveServer = false;
        await stopLocal();
      }
      const page = readWeb(files);
      const replace = reset || !committed || committed.html !== page.html;
      const compile = reset || !sameBlood(committed, page) || (replace && (page.bindings.length ||
        committed.bindings.length || [...page.names].some((name) => !committed.names.has(name))));
      const modules = compile ? await buildWeb(page, abort.signal) : null;
      if (id !== version) return;
      banner('');
      pending = page;
      frame.contentWindow.postMessage({
        type: 'web-update', version: id, reset,
        html: replace ? page.html : null, styles: page.sheets, modules,
      }, '*');
    } catch (e) {
      if (id === version) {
        if (!local && !committed && full()) needTools();
        state('Error', e.message);
      }
    }
  }
  window.addEventListener('message', ({ source, data }) => {
    if (!frame || source !== frame.contentWindow) return;
    if (data?.type === 'web-ready') return frame.dataset.paused ? undefined : refresh(true);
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
    nativeFrame?.remove();
    nativeFrame = null;
    liveServer = false;
    if (local) stopLocal();
    frame.remove();
    frame = committed = pending = null;
    surface.classList.remove('web-open');
    expand(false);
  }
  function open(run = true) {
    if (!isProject()) return toast('Create a Web App or add index.html first');
    ensureActive();
    if (visible()) return refresh(true);
    panel.hidden = false;
    surface.classList.add('web-open');
    state('Building');
    frame = document.createElement('iframe');
    frame.id = 'web-frame';
    frame.title = 'Web App preview';
    // Let the browser dispatch validated submit events to blood-web.
    // The preview client cancels navigation and CSP blocks form-action.
    frame.sandbox = 'allow-scripts allow-forms';
    frame.referrerPolicy = 'no-referrer';
    if (!run) frame.dataset.paused = '1';
    banner('');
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
      const config = settings(files);
      if (config.server) return toast('Use Export project as ZIP to keep the server sources.');
      if (config.site && !local) return needToolsOrOpen();
      const name = project.replace(/[^\w-]/g, '-') + '-site.zip';
      if (config.site) {
        toast('Building static site…');
        download(name, decode((await command(files, 'site')).site), 'application/zip');
      } else {
        const page = readWeb(files);
        download(name, siteArchive(page, await buildWeb(page)), 'application/zip');
      }
      toast('Downloading ' + name);
    } catch (e) {
      toast(e.message);
    } finally {
      exporting = false;
    }
  }
  return {
    isProject, visible, changed, open, close, full, runCommand,
    menu: () => local ? [['closeWeb', 'Stop web preview', '', 'Square']] :
      [['webTools', 'Download Web Tools + project', '', 'Download']],
    actions: {
      webTools: tools,
      preview: () => visible() ? close() : open(),
      restartWeb: open,
      expandWeb: () => expand(!surface.classList.contains('web-full')),
      closeWeb: close,
      exportSite,
    },
  };
}
