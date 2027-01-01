// node wasm/package.mjs compiler.wasm.gz Bloide.html [--split]
// The default file works offline. --split leaves only the compiler beside it.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { gothic } from '../browser/host/gothic.mjs';
import { heart } from '../browser/host/heart.mjs';
import { keep } from '../browser/host/keep.mjs';

const [compilerPath, output, mode, ...extra] = process.argv.slice(2);
if (!compilerPath || !output || (mode && !['--split', '--pages'].includes(mode)) || extra.length)
  throw Error('Usage: node wasm/package.mjs compiler.wasm.gz Bloide.html [--split]');
const pages = mode === '--pages';
const split = pages || mode === '--split';
const filename = pages ? basename(compilerPath) : 'compiler.wasm.gz';
if (!/^[a-zA-Z0-9._-]+\.wasm\.gz$/.test(filename)) throw Error('Invalid compiler filename');
const sidecar = resolve(dirname(output), filename);
if ([resolve(compilerPath), sidecar].includes(resolve(output)))
  throw Error('Use separate paths for the compiler and HTML');

const root = dirname(fileURLToPath(import.meta.url));
const host = join(root, '../browser/host');
const source = path => readFileSync(join(root, path), 'utf8').replace(/\r\n?/g, '\n');
const asset = path => readFileSync(join(host, path)).toString('base64');
const modules = 'node_modules/';
const inter = modules + '@fontsource-variable/inter/';
const gothicFont = modules + '@fontsource/unifrakturcook/';

function verify(bytes, name, functions) {
  const mod = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(mod).length) throw Error(name + ' must have zero imports');
  const exports = new Map(WebAssembly.Module.exports(mod).map(({ name, kind }) => [name, kind]));
  if (exports.get('memory') !== 'memory') throw Error(name + ' lacks exported memory');
  for (const fn of ['blood_alloc', 'blood_free', ...functions])
    if (exports.get(fn) !== 'function') throw Error(name + ' lacks ' + fn);
  return mod;
}

const packed = readFileSync(join(root, 'studio.wasm.gz'));
const studio = gunzipSync(packed);
verify(studio, 'Studio', ['studio_create', 'studio_event', 'studio_drain']);
const compiler = readFileSync(compilerPath);
const mod = verify(gunzipSync(compiler), 'Compiler', ['bloide_run', 'bloide_tests', 'bloide_resume']);
const std = WebAssembly.Module.customSections(mod, 'bloide.std.v1');
if (std.length !== 1 || !std[0].byteLength) throw Error('Missing sealed Blood standard library');

const example = join(root, '../example');
const files = readdirSync(example, { recursive: true })
  .map(path => path.replaceAll('\\', '/'))
  .filter(path => path === 'README.md' || path.endsWith('.blood'))
  .sort().map(path => ({ path, text: readFileSync(join(example, path), 'utf8'), caret: 0 }));
const tabs = ['src/main.blood', 'src/catalog.blood', 'src/math.blood'];
for (const tab of tabs) if (!files.some(f => f.path === tab)) throw Error('Missing example ' + tab);
const sample = JSON.stringify({ active: tabs[0], files, size: 16, theme: 'blood dracula', tabs })
  .replaceAll('<', '\\u003c');

function font(family, path, weight, style = 'normal') {
  return `@font-face{font-family:"${family}";font-weight:${weight};font-style:${style};font-display:swap;src:url("data:font/woff2;base64,${asset(path)}") format("woff2")}`;
}
const fonts = [
  font('OpenMono', 'fonts/openmono-kinky-400.woff2', 400),
  font('OpenMono', 'fonts/openmono-kinky-400i.woff2', 400, 'italic'),
  font('Unifraktur', gothicFont + 'files/unifrakturcook-latin-700-normal.woff2', 700),
  font('Inter', inter + 'files/inter-latin-wght-normal.woff2', '100 900'),
].join('\n');
const art = { ...keep, heart: heart.rest, beat: heart.beat, crest: heart.crest, ...gothic };
const images = Object.entries(art).map(([name, value]) => `--${name}:${value};`).join('');

// Lucide ships only as build-time data. CSS masks inherit the theme colour.
const { icons } = createRequire(join(host, 'package.json'))('lucide');
const names = new Set();
for (const match of source('src/shell.blood').matchAll(/\bdata-i\s*=\s*\\?["']?([A-Z][A-Za-z0-9]*)/g))
  names.add(match[1]);
const masks = [...names].sort().map(name => {
  if (!Array.isArray(icons[name])) throw Error('Unknown Lucide icon ' + name);
  const paths = icons[name].map(([tag, props]) => {
    const attrs = Object.entries(props).map(([k, v]) => `${k}="${v}"`).join(' ');
    return `<${tag} ${attrs}/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  return `[data-i=${name}]{--icon:url("data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}")}`;
}).join('\n');

const notices = [
  '../terminal/BLOOD-LICENSE.txt', '../BLOOD-NOTICES.txt', '../UNICODE-LICENSE.txt',
  ...['fonts/OpenMono-OFL.txt', inter + 'LICENSE', gothicFont + 'LICENSE', modules + 'lucide/LICENSE']
    .map(path => '../browser/host/' + path),
].map(path => path + '\n' + source(path)).join('\n\n');
const worker = source('worker.js');
const extensions = source('../browser/host/extension-host.js').replace(/^export function extensionHost/m, 'function extensionHost');
const script = extensions + '\n' + source('host.js');
const style = source('style.css') + '\n' + source('../browser/host/extensions.css');
if ([worker, script, notices].some(value => /<\/script/i.test(value)) || /<\/style/i.test(style))
  throw Error('Unexpected raw closing tag in embedded source');
const hash = createHash('sha256').update(script).digest('base64');
const csp = [
  "default-src 'none'", "base-uri 'none'", "form-action 'none'",
  `script-src 'sha256-${hash}' 'wasm-unsafe-eval'`, "style-src 'unsafe-inline'",
  'img-src data:', 'font-src data:', 'worker-src blob:',
  split ? "connect-src 'self'" : "connect-src 'none'",
].join('; ');
const html = `<!doctype html>
<html lang="en" class="${pages ? 'pages' : 'standalone'}"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Bloide | Blood editor</title>
<link rel="icon" href="data:image/svg+xml;base64,${asset('crest.svg')}">
<style>${fonts}
:root{${images}}
${masks}
${style}</style></head>
<body><main id="app" data-key="bloide.blood.1"></main>
<noscript>Enable JavaScript and WebAssembly to open Bloide.</noscript>
<script id="sample" type="application/json">${sample}</script>
<script id="worker-source" type="text/plain">${worker}</script>
<script id="compiler" type="text/plain"${split ? ` data-url="${filename}"` : ''}>${split ? '' : compiler.toString('base64')}</script>
<script id="studio" type="text/plain">${packed.toString('base64')}</script>
<script id="licences" type="text/plain">${notices}</script>
<script type="module">${script}</script>
</body></html>\n`;
mkdirSync(dirname(output), { recursive: true });
if (split && resolve(compilerPath) !== sidecar) copyFileSync(compilerPath, sidecar);
writeFileSync(output, html);
console.log(`${output}: ${Buffer.byteLength(html)} bytes, ${names.size} icons, ${split ? 'split' : 'offline'} compiler`);
