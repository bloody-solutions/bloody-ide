import DOMPurify from 'dompurify';
import { strToU8, zipSync } from 'fflate';
import { applicationSource } from './source-path.js';
import { valid } from './workspace-paths.js';
import { parse } from './wasm.js';
import { compileIslands, settings, islandTargets, configName, encode } from './web-local.js';

export function webFiles(name, template) {
  if (template !== 'web') {
    const config = { targets: islandTargets };
    const filter = template === 'server' ? /^examples\/fullstack-todo\// :
      template === 'site' ? /^examples\/(?:landing|counter|todo)\// : /^examples\/(?:counter|todo)\//;
    const items = Object.entries(WEB_EXAMPLES).filter(([p]) => filter.test(p))
      .map(([path, text]) => ({ path, text }));
    if (template === 'server') {
      config.targets = [];
      config.server = { entry: 'todo.dev.main' };
    } else if (template === 'site') {
      config.site = { entry: 'landing.main', dist: 'target/landing-dist' };
    } else {
      items.unshift({path: 'index.html', text: WEB_ISLAND_PAGE}, {path: 'style.css', text: WEB_ISLAND_STYLE});
    }
    const first = template === 'server' ? 'examples/fullstack-todo/ui/todo_app.blood' :
      template === 'site' ? 'examples/landing/main.blood' : 'index.html';
    const files = [items.find((f) => f.path === first),
      {path: configName, text: JSON.stringify(config, null, 2) + '\n'},
      ...items.filter((f) => f.path !== first)];
    return files;
  }
  return Object.entries(WEB_TEMPLATE).map(([path, text]) => ({
    path, text: path === 'src/main.blood' ? text.replace(/^namespace ruby/, 'namespace ' + name) : text,
  }));
}

// Compile the nodes actually used by the island, including the ancestors
// required for adoption. Indices include whitespace and text siblings.
function targets(html) {
  const elements = html.querySelectorAll('[data-bw-action], [data-bw-value]:not([data-bw-tap])');
  if (!elements.length) return [];
  const root = html.querySelector('body #app');
  if (!root || html.querySelectorAll('#app').length !== 1)
    throw Error('index.html needs one #app around the Blood controls.');
  const handles = new Map([[root, 0]]), nodes = [];
  function track(el) {
    if (handles.has(el)) return handles.get(el);
    const parent = track(el.parentElement);
    const index = Array.prototype.indexOf.call(el.parentElement.childNodes, el);
    const action = el.getAttribute('data-bw-action');
    const output = el.hasAttribute('data-bw-value') && !el.hasAttribute('data-bw-tap');
    const handle = nodes.push({ parent, index, tag: el.localName, action, output });
    handles.set(el, handle);
    return handle;
  }
  for (const el of elements) {
    if (el.closest('style, script, textarea, title'))
      throw Error('Place Blood controls in the page content.');
    if (el === root || !root.contains(el))
      throw Error('Place data-bw-action and data-bw-value inside #app.');
    if (el.parentElement.closest('[data-bw-value]:not([data-bw-tap])'))
      throw Error('Move nested controls outside data-bw-value. Its text is replaced on each draw.');
    track(el);
  }
  return nodes;
}

// Parse in an inert document. Use the same sanitised tree for the build,
// preview and exported site. No workspace HTML runs in the editor.
export function readWeb(files) {
  const source = files.find((f) => f.path === 'index.html');
  if (!source) throw Error('Add index.html at the project root to preview a website.');
  if (source.text.length > 1500000) throw Error('index.html exceeds 1.5 million characters.');
  const html = DOMPurify.sanitize(source.text, {
    WHOLE_DOCUMENT: true, RETURN_DOM: true, USE_PROFILES: { html: true, svg: true },
    ADD_TAGS: ['link', 'use'],
    FORBID_TAGS: ['base', 'meta', 'iframe', 'object', 'embed', 'script', 'noscript'],
    FORBID_ATTR: ['srcdoc', 'data-bloide-sheet', 'autofocus'],
  });
  // The blood-web doc-attr tap writes a named attribute at click time.
  // Keep the destination as restricted as the original markup.
  for (const tap of html.querySelectorAll('[data-bw-name]')) {
    if (!/^(?:data-[a-z0-9-]+|lang|dir|class)$/i.test(tap.getAttribute('data-bw-name')))
      tap.removeAttribute('data-bw-name');
  }
  for (const use of html.querySelectorAll('use')) {
    for (const attr of ['href', 'xlink:href'])
      if (!use.getAttribute(attr)?.startsWith('#')) use.removeAttribute(attr);
  }
  const styles = new Map(), sheets = [];
  for (const link of html.querySelectorAll('link')) {
    if (!link.relList.contains('stylesheet')) {
      link.remove();
      continue;
    }
    const path = (link.getAttribute('href') || '').replace(/^\.\//, '');
    const sheet = files.find((f) => f.path === path);
    if (!sheet || !valid(path) || !/\.css$/i.test(path)) throw Error('Missing local stylesheet: ' + path);
    styles.set(path, sheet.text);
    sheets.push(sheet.text);
    link.setAttribute('href', './' + path.split('/').map(encodeURIComponent).join('/'));
  }
  const bindings = targets(html);
  const names = new Set();
  for (const root of html.querySelectorAll('[data-bw-island]')) {
    if (root.parentElement?.closest('[data-bw-island]') || !root.closest('body'))
      throw Error('Use separate island roots inside the page body.');
    const path = (root.getAttribute('data-bw-src') || '').replace(/^\.\//, '');
    if (!valid(path) || !path.endsWith('.wasm') || !root.getAttribute('data-bw-island'))
      throw Error('Each island needs a name and a project-relative .wasm file in data-bw-src.');
    if (!/^(?:[\da-f]{2})*$/i.test(root.getAttribute('data-bw-props') || ''))
      throw Error('Expected hexadecimal byte pairs in data-bw-props.');
    root.setAttribute('data-bw-src', path);
    root.removeAttribute('data-bw-hydrated');
    names.add(path);
  }
  if (names.size && bindings.length)
    throw Error('Use data-bw-island instead of mixing islands with the Ruby Counter bindings.');
  const configured = settings(files).targets.length;
  if (configured && bindings.length)
    throw Error('Use data-bw-island to mount a configured build target.');
  const units = files.filter((f) => f.path === configName || f.binary ||
    (names.size || configured ? f.path.endsWith('.blood') || f.path.endsWith('.lock') :
      bindings.length && applicationSource(f.path))).map(({path,text,binary}) => ({path,text,binary}));
  const site = html.cloneNode(true);
  for (const link of html.querySelectorAll('link')) {
    const style = html.ownerDocument.createElement('style');
    style.setAttribute('data-bloide-sheet', '');
    if (link.media) style.media = link.media;
    link.replaceWith(style);
  }
  return { html: html.outerHTML, site, sheets, styles, bindings, units, names };
}

export function sameBlood(a, b) {
  return a && a.units.length === b.units.length &&
    a.units.every(({ path, text, binary }, i) => path === b.units[i].path && text === b.units[i].text &&
      binary === b.units[i].binary);
}

export async function buildWeb(page, signal) {
  if (page.names.size || settings(page.units).targets.length)
    return compileIslands(page.units, page.names, signal);
  if (!page.bindings.length) return new Map();
  if (page.units.length > 256 || page.units.reduce((n, f) => n + f.text.length, 0) > 1500000)
    throw Error('Web Apps support 256 Blood files and 1.5 million characters.');
  for (const file of page.units) {
    const issue = parse(file.text, false)?.[0];
    if (issue) {
      const line = file.text.slice(0, issue.from).split('\n').length;
      throw Error(file.path + ':' + line + ' · ' + issue.message);
    }
  }
  const url = URL.createObjectURL(new Blob([OFFLINE_WORKER], { type: 'text/javascript' }));
  let worker, timer;
  try {
    worker = new Worker(url);
    return await new Promise((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      timer = setTimeout(() => reject(Error('Web build timed out')), 15000);
      worker.onerror = (e) => reject(Error(e.message || 'Web worker failed to start'));
      worker.onmessage = ({ data }) => {
        if (data.type === 'artifact') resolve(new Map([['app.wasm', data.bytes]]));
        if (data.type === 'failure') {
          const where = data.path ? data.path + ':' + (data.line || 1) + ' · ' : '';
          reject(Error(where + data.text));
        }
      };
      worker.postMessage({ mode: 'web', files: page.units, bindings: page.bindings });
    });
  } finally {
    clearTimeout(timer);
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}

export function siteArchive({ site, styles, bindings, names, units }, modules) {
  const out = Object.create(null);
  const doc = site.ownerDocument;
  const head = site.querySelector('head');
  for (const attrs of [{name: 'viewport', content: 'width=device-width, initial-scale=1'}, {charset: 'utf-8'}]) {
    const meta = doc.createElement('meta');
    for (const [k, v] of Object.entries(attrs)) meta.setAttribute(k, v);
    head.prepend(meta);
  }
  const tap = site.querySelector('[data-bw-tap]');
  const interactive = bindings.length || names.size;
  if (interactive || tap) {
    const boot = doc.createElement('script');
    boot.setAttribute('src', interactive ? './app.js' : './blood-tap.min.js');
    boot.defer = true;
    head.append(boot);
    if (!interactive) out['blood-tap.min.js'] = strToU8(WEB_TAP);
  }
  out['index.html'] = strToU8('<!doctype html>\n' + site.outerHTML + '\n');
  for (const [name, text] of styles) out[name] = strToU8(text);
  for (const [name, bytes] of modules) out[name] = bytes;
  if (interactive) {
    const fallback = [...modules].filter(([p]) => names.has(p) || (bindings.length && p === 'app.wasm'))
      .map(([name, bytes]) => [name, encode(bytes)]);
    const prelude = 'const BLOIDE_MODULES = ' + JSON.stringify(fallback) + ';\n';
    out['app.js'] = strToU8(prelude + WEB_SITE_CLIENT);
    if (names.size) out['blood-worklet.min.js'] = strToU8(WEB_WORKLET);
  }
  const { worker } = settings(units);
  if (worker) {
    out['blood-worker.min.js'] = strToU8(WEB_WORKER);
    out['worker.js'] = strToU8('import {createWorker} from "./blood-worker.min.js";\n' +
      'import handler from ' + JSON.stringify('./' + worker) + ';\nexport default createWorker(handler);\n');
  }
  if (interactive || tap || worker) out['blood-web-LICENSE.txt'] = strToU8(WEB_LICENSE);
  out['.nojekyll'] = new Uint8Array();
  return zipSync(out);
}
