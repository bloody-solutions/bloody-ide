import { gothic } from './gothic.mjs';
import { flock } from './flight.mjs';
import { keep } from './keep.mjs';
import { heart } from './heart.mjs';
import { horror } from './horror.mjs';
import { build } from 'esbuild';
import { adapters, source, examples } from './web-kit.mjs';
import { webCatalogue, webSources } from './web-catalogue.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
const art = { ...horror, ...keep, ...heart, ...gothic, flock };
const read = (p) => fs.readFileSync(p, 'utf8');
const audio = (p) => 'data:audio/mpeg;base64,' + fs.readFileSync(p).toString('base64');
const compressed = (p) => gzipSync(fs.readFileSync(p), { level: 9 }).toString('base64');
const font = (p) => fs.readFileSync('node_modules/' + p + '.woff2').toString('base64');
const readProject = (dir) =>
  Object.fromEntries(
    fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((i) => i.isFile() && /\.(blood|md)$/.test(i.name))
      .map((i) => [
        (i.parentPath + '/' + i.name).slice(dir.length + 1),
        read(i.parentPath + '/' + i.name),
      ]),
  );
const wasm = compressed('../bloide.wasm');
const parser = fs.existsSync('../../parser/parse.wasm') ? compressed('../../parser/parse.wasm') : '';
const target = process.env.BLOIDE_TARGET ?? '../../Bloide.html';
let compiler = '';
if (process.env.BLOIDE_COMPILER) {
  const raw = fs.readFileSync(process.env.BLOIDE_COMPILER);
  const mod = await WebAssembly.compile(raw);
  if (
    WebAssembly.Module.imports(mod).length ||
    !['bloide_run', 'bloide_tests', 'bloide_resume'].every((name) =>
      WebAssembly.Module.exports(mod).some((x) => x.name === name && x.kind === 'function'),
    )
  )
    throw Error('Expected the self-contained Bloide port of Blood');
  if (WebAssembly.Module.customSections(mod, 'bloide.std.v1').length !== 1)
    throw Error('Rebuild Blood WASM with the sealed standard library');
  const packed = gzipSync(raw, { level: 9 });
  if (process.env.BLOIDE_INLINE === '1') {
    compiler = 'data:application/gzip;base64,' + packed.toString('base64');
  } else {
    compiler =
      'blood-0.0.26-' + createHash('sha256').update(raw).digest('hex').slice(0, 12) + '.wasm.gz';
    fs.writeFileSync(path.join(path.dirname(target), compiler), packed);
  }
  console.log('Blood WASM', raw.length, 'bytes,', packed.length, 'gzip');
}
const worker = await build({
  entryPoints: ['worker.js'],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  write: false,
  minify: true,
  legalComments: 'none',
});
// Both targets bundle the same upstream blood-web runtime. Only the editor
// frame includes the hot reload channel, never the published site.
async function webClient(preview) {
  const result = await build({
    entryPoints: ['web-client.js'],
    plugins: [adapters],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    define: { WEB_PREVIEW: String(preview) },
    write: false,
    minify: true,
    legalComments: 'none',
  });
  return result.outputFiles[0].text;
}
const artefact = await build({
  entryPoints: ['app.js'],
  metafile: true,
  loader: { '.webp': 'dataurl' },
  bundle: true,
  format: 'iife',
  target: 'es2022',
  write: false,
  minify: true,
  legalComments: 'none',
  define: {
    BLOIDE_COMPILER: JSON.stringify(compiler),
    COUNTESS_FILMS: JSON.stringify(process.env.BLOIDE_INLINE === '0'),
    COUNTESS_LAUGH: JSON.stringify(process.env.BLOIDE_INLINE === '0'
      ? 'data:video/mp4;base64,' + fs.readFileSync('countess/laugh.rgba.mp4').toString('base64') : ''),
    COUNTESS_AUDIO: JSON.stringify({
      laugh: audio('countess.mp3'),
      visitor: audio('countess-visitor.mp3'),
      code: audio('countess-code.mp3'),
      bats: audio('countess-bats.mp3'),
      rupture: audio('countess-rupture.mp3'),
      ...Object.fromEntries(['inferno', 'forest', 'twigs', 'door', 'gasp'].map(id =>
        [id, audio(id + '.mp3')])),
      ...Object.fromEntries(Object.keys(JSON.parse(read('wrath/lips.json'))).map(id =>
        [id, audio('wrath/' + id + '.mp3')])),
    }),
    OFFLINE_WORKER: JSON.stringify(worker.outputFiles[0].text),
    WEB_FRAME_CLIENT: JSON.stringify(await webClient(true)),
    WEB_SITE_CLIENT: JSON.stringify(await webClient(false)),
    WEB_LICENSE: JSON.stringify(read('blood-web/LICENSE')),
    WEB_CATALOGUE: JSON.stringify(webCatalogue()),
    WEB_SOURCES: JSON.stringify(webSources()),
    WEB_EXAMPLES: JSON.stringify(examples()),
    WEB_MODULES: JSON.stringify({
      'counter.wasm': compressed('blood-web/counter.wasm'),
      'todo-mini.wasm': compressed('blood-web/todo-mini.wasm'),
    }),
    WEB_TAP: JSON.stringify(source('js/blood-tap.min.js')),
    WEB_WORKLET: JSON.stringify(source('js/blood-worklet.min.js')),
    WEB_WORKER: JSON.stringify(source('js/blood-worker.min.js')),
    WEB_GUIDE: JSON.stringify(read('web-guide.html')),
    WEB_ISLAND_PAGE: JSON.stringify(read('web-template/islands.html')),
    WEB_ISLAND_STYLE: JSON.stringify(read('web-template/islands.css')),
    WEB_TEMPLATE: JSON.stringify({
      'src/main.blood': read('web-template/main.blood'),
      'index.html': read('web-template/index.html'),
      'style.css': read('web-template/style.css'),
    }),
    BLOOD_WASM: JSON.stringify(wasm),
    BLOOD_DOCUMENT: JSON.stringify(fs.readFileSync('blood-editor/document.wasm').toString('base64')),
    BLOOD_FORMAT: JSON.stringify(fs.readFileSync('blood-format/format.wasm').toString('base64')),
    BLOIDE_UI: JSON.stringify(compressed('blood-ui/ui.wasm')),
    STD_INDEX: JSON.stringify(compressed('../catalogue/std.json')),
    PARSE_WASM: JSON.stringify(parser),
    DEMO_PROJECT: JSON.stringify(readProject('../../example')),
  },
});
// Only the generated reference data belongs in the browser WASM module.
for (const path of Object.keys(artefact.metafile.inputs)) {
  if (/node_modules\/(?:@codemirror\/|@vscode\/|vscode-)/.test(path))
    throw Error('Unexpected editor dependency in the browser bundle: ' + path);
}
const officialFont = (name) => fs.readFileSync('fonts/' + name + '.woff2').toString('base64');
let css = read('bloide.css')
  .replace('%ANTON%', officialFont('anton'))
  .replace('%BLOOD_MONO%', officialFont('openmono-kinky-400'))
  .replace('%BLOOD_ITALIC%', officialFont('openmono-kinky-400i'))
  .replace('%INTER%', font('@fontsource-variable/inter/files/inter-latin-wght-normal'))
  .replace('%MONO%', font('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal'));
css += '\n' + read('tabs.css') + '\n' + read('runner.css') + '\n' + read('web.css') +
  '\n' + read('web-assistance.css') + '\n' + read('web-guide.css');
css +=
  '\n' +
  (read('dracula.css') + '\n' + read('keep.css') + '\n' + read('gothic.css') + '\n' + read('secrets.css'))
    .replace('%CITADEL%', fs.readFileSync('citadel.webp').toString('base64'))
    .replace('%BLACKLETTER%', font('@fontsource/unifrakturcook/files/unifrakturcook-latin-700-normal'))
    .replace(
      /%(POOL|RIBBON|DIVIDER|WING|BLADE|SHRINE|FORTRESS|VIAL|REST|BEAT|CREST|FLOCK|BAT)%/g,
      (_, name) => art[name.toLowerCase()],
    );
css += '\n' + read('blood-editor/view.css');
const licences = [
  'WEB-HELP-NOTICES.txt',
  'blood-web/LICENSE',
  'fonts/anton-OFL.txt',
  'fonts/OpenMono-OFL.txt',
  '../../terminal/BLOOD-LICENSE.txt',
  '../../BLOOD-NOTICES.txt',
  '../../UNICODE-LICENSE.txt',
];
for (const name of Object.keys(JSON.parse(read('package-lock.json')).packages)) {
  if (!name || name.includes('esbuild') || name === 'node_modules/@vscode/l10n') continue;
  if (fs.existsSync(name + '/thirdpartynotices.txt')) licences.push(name + '/thirdpartynotices.txt');
  const lic = ['LICENSE', 'LICENSE.txt', 'License.txt', 'LICENSE.md', 'LICENSE-MIT']
    .map((l) => name + '/' + l)
    .find((p) => fs.existsSync(p));
  if (lic) licences.push(lic);
  else console.log('Check licence', name);
}
const notices = licences
  .filter((p) => fs.existsSync(p))
  .map((p) => p + '\n' + read(p))
  .join('\n\n');
let html = read('shell.html')
  .replace('/*STYLES*/', () => css)
  .replace('/*BLOIDE*/', () => artefact.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'))
  .replace('/*LICENCES*/', () => notices.replace(/<\/script/gi, '<\\/script'));
fs.writeFileSync(target, html);
console.log('Bloide.html', Math.round(html.length / 1024), 'KiB', parser ? 'with parser' : '');
