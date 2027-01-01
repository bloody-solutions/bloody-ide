// Packaging only. Use the same pixel art generators as the Pages build.
// pixels.mjs emits one unfiltered RGBA8 IDAT for each static sprite.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';
import { join } from 'node:path';
import { gothic } from '../browser/host/gothic.mjs';
import { marks, ornaments } from '../browser/host/sigils.js';
import { horror } from '../browser/host/horror.mjs';
import { heart } from '../browser/host/heart.mjs';
import { flock } from '../browser/host/flight.mjs';
import { keep } from '../browser/host/keep.mjs';

const dir = process.argv[2];
const host = new URL('../browser/host/', import.meta.url);
const require = createRequire(new URL('package.json', host));
const sharp = require('sharp');
const { icons } = require('lucide');
const decode = url => Buffer.from(url.split(',')[1].slice(0, -2), 'base64');

function save(name, rgba, opacity = 1) {
  // The native renderer blends in linear light. Convert CSS opacity for
  // the dark canvas so highlights keep the Pages artwork's brightness.
  if (opacity !== 1) {
    const alpha = opacity ** 2.2;
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = Math.round(rgba[i] * alpha);
  }
  writeFileSync(join(dir, name + '.rgba'), rgba);
}

for (const [file, url, w, h] of [
  ['heart', heart.rest, 56, 56],
  ['pulse', heart.beat, 56 * 9, 56],
  ['vial', keep.vial, 11, 14],
  ['castle', keep.fortress, 256, 256],
]) {
  const png = decode(url);
  if (png.readUInt32BE(16) !== w || png.readUInt32BE(20) !== h ||
      png.toString('ascii', 37, 41) !== 'IDAT') throw Error('Unexpected artwork format');
  const src = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  const rgba = Buffer.alloc(w * h * 4);
  const stride = w * 4;
  if (src.length !== rgba.length + h) throw Error('Invalid image size');
  for (let y = 0; y < h; ++y) {
    const offset = y * (stride + 1);
    if (src[offset] !== 0) throw Error('Unexpected PNG filter');
    src.copy(rgba, y * stride, offset + 1, offset + 1 + stride);
  }
  if (file === 'pulse') {
    for (let frame = 0; frame < 9; frame++) {
      const part = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
        .extract({ left: frame * 56, top: 0, width: 56, height: 56 }).raw().toBuffer();
      save('beat-' + frame, await sharp(part, { raw: { width: 56, height: 56, channels: 4 } })
        .resize(74, 74, { kernel: 'nearest' }).raw().toBuffer());
    }
  } else if (file === 'castle') {
    // CSS composites the fortress over black in sRGB. Compensate for
    // linear-light blending per channel to preserve the faint blue shadows.
    const opacity = 0.38;
    const linear = x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    const srgb = x => x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
    for (let x = 0; x < w; x++) {
      const t = (x + .5) / w;
      const gain = t < .3 ? t * .4 / .3 : t < .7 ? .4 + (t - .3) * (8 / 15) / .4 : 1 - (1 - t) / 4.5;
      for (let y = 0; y < h; y++) {
        const at = (y * w + x) * 4;
        const alpha = rgba[at + 3] * opacity / 255;
        if (alpha === 0) continue;
        for (let k = 0; k < 3; k++) {
          const result = rgba[at + k] * gain * alpha / 255;
          rgba[at + k] = Math.round(255 * srgb(linear(result) / alpha));
        }
        rgba[at + 3] = Math.round(255 * alpha);
      }
    }
    save(file, await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
      .resize(768, 768, { kernel: 'nearest' }).raw().toBuffer());
  } else {
    // Match CSS image-rendering: pixelated before the host's linear sampler.
    const size = file === 'heart' ? [74, 74] : [13, 16];
    save(file, await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
      .resize(...size, { fit: 'fill', kernel: 'nearest' }).raw().toBuffer());
  }
}

// flight.mjs emits independent, unfiltered APNG frames. Store both
// flocks in playback order, preserving the original 14 fps wing cycle.
{
  const png = decode(flock);
  const frames = [];
  for (let i=8; i+12<=png.length;) {
    const n=png.readUInt32BE(i), tag=png.toString('ascii',i+4,i+8);
    if (tag==='IDAT' || tag==='fdAT') {
      const src=inflateSync(png.subarray(i+(tag==='IDAT'?8:12),i+8+n));
      if (src.length !== 321*80) throw Error('Unexpected flight frame');
      const pixels=Buffer.alloc(80*80*4);
      for (let y=0;y<80;y++) {
        if (src[y*321]!==0) throw Error('Unexpected flight filter');
        src.copy(pixels,y*320,y*321+1,y*321+321);
      }
      frames.push(pixels);
    }
    i+=12+n;
  }
  if (frames.length !== 8) throw Error('Missing bat frames');
  save('flight',Buffer.concat(frames));
}

async function vector(name, svg, w, h, opacity = 1) {
  const rgba = await sharp(svg, { density: 288 }).resize(w, h).ensureAlpha().raw().toBuffer();
  if (rgba.length !== w * h * 4) throw Error('Unexpected artwork size for ' + name);
  save(name, rgba, opacity);
}
for (const [variant, colour] of [['blood', '#ff4258'], ['light', '#c62a4d']]) {
  const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 32">
    <path fill="${colour}" d="M10.9 1.4a1.27 1.27 0 0 1 2.2 0L22 16.3a11.5 11.5 0 1 1-20 0Z"/></svg>`;
  await vector('drop-' + variant, Buffer.from(logo), 48, 64);
}
await vector('crest', decode(heart.crest), 64, 68);
await vector('blade', decode(gothic.blade), 80, 392, 0.53);
await vector('divider', decode(gothic.divider), 352, 28);

await vector('pool', decode(horror.pool), 344, 18);
await vector('ribbon', decode(horror.ribbon), 32, 96);
await vector('shrine', decode(gothic.shrine), 84, 92);
for (const [prefix, ink] of [['blood', '#ff4258'], ['light', '#c62a4d']]) {
  const drop = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 19">
    <path fill="${ink}" d="M8 0C6.5 3.2 1.5 8 1.5 11.6a6.5 6.5 0 0013 0C14.5 8 9.5 3.2 8 0Z"/>
    <path d="M4.2 11.4a3.7 3.7 0 002.7 3.7" fill="none" stroke="#ffd0d8" stroke-linecap="round" stroke-width="1.25"/></svg>`;
  await vector('file-' + prefix, Buffer.from(drop), 48, 57);
}

// The web app puts both drawings into each SVG. Only the Dracula rail and
// welcome screen use sigils. Even there the dropdowns retain plain Lucide
// paths, while the top bar, history and status use the coloured inlays.
const names = {
  files: 'Files', 'files-muted': 'Files', search: 'Search', braces: 'Braces', shield: 'CircleAlert',
  terminal: 'SquareTerminal', book: 'BookOpen', settings: 'Settings', open: 'FolderOpen',
  save: 'Save', play: 'Play', stop: 'Square', check: 'CircleCheck', test: 'FlaskConical', debug: 'Bug',
  new: 'FilePlus', newfolder: 'FolderPlus', 'folder-add': 'FolderPlus', collapse: 'ChevronsDownUp',
  'new-welcome': 'FilePlus', 'open-welcome': 'FolderOpen', 'search-welcome': 'Search',
  folder: 'Folder', 'folder-open': 'FolderOpen', 'tests-open': 'FolderOpen', tests: 'Folder',
  package: 'Package', text: 'FileText', down: 'ChevronDown', right: 'ChevronRight', crumb: 'ChevronRight',
  panel: 'PanelLeftClose', 'panel-open': 'PanelLeftOpen', drive: 'HardDrive', 'shield-ok': 'CircleCheck',
  'shield-no': 'CircleX', 'shell': 'SquareTerminal', 'close-gold': 'X',
  back: 'ArrowLeft', forward: 'ArrowRight', more: 'Ellipsis', plus: 'Plus', close: 'X', file: 'File',
  archive: 'Archive', code: 'Code', readme: 'BookOpen', outline: 'ChevronDown', 'outline-closed': 'ChevronRight',
  box: 'Box', quick: 'Search', find: 'Search', 'tab-package': 'Package', 'tab-package-active': 'Package',
  'tab-book': 'BookOpen', 'tab-book-active': 'BookOpen', 'close-active': 'X', pencil: 'Pencil',
  download: 'Download', undo: 'Undo2', redo: 'Redo2', 'search-file': 'FileSearch',
  'select-code': 'TextSelect', focus: 'Maximize', problems: 'CircleAlert', goto: 'Hash',
  symbols: 'Waypoints', fold: 'ChevronsDownUp', wrap: 'WrapText', map: 'Map', keys: 'Keyboard',
  info: 'Info', point: 'CircleDot', chevron: 'ChevronDown', 'run-chevron': 'ChevronDown',
  'focus-tab': 'Maximize', 'back-off': 'ArrowLeft', 'forward-off': 'ArrowRight',
  cut: 'Scissors', copy: 'Copy', paste: 'Clipboard', trash: 'Trash2', duplicate: 'Files',
  'go-symbol': 'Waypoints', qualified: 'AtSign', preview: 'PanelsTopLeft'
};
const rail = {
  files: marks.files, 'files-muted': marks.files, search: marks.search, braces: marks.snips,
  shield: marks.issues, terminal: marks.terminal, book: marks.help, settings: marks.settings,
  'new-welcome': marks.new, 'open-welcome': marks.open, 'search-welcome': marks.search
};
const inlays = new Set([
  'open', 'save', 'play', 'debug', 'new', 'newfolder', 'collapse', 'panel', 'panel-open',
  'back', 'forward', 'back-off', 'forward-off', 'drive', 'shell', 'outline', 'chevron',
  'run-chevron', 'shield-ok', 'shield-no', 'stop', 'close-gold'
]);
const palettes = [
  { dim: '#ada7b2', sub: '#dbd6dd', ink: '#f8f8f2', accent: '#ff3452', muted: '#89828f',
    run: '#fff2d8', symbol: '#ffb86c', pkg: '#ff5cab', ok: '#50fa7b' },
  { dim: '#aaa7a5', sub: '#d3d1cf', ink: '#f8f8f2', accent: '#ff4258', muted: '#898689',
    run: '#090909', symbol: '#f2b782', pkg: '#ffffff', ok: '#ffffff' },
  { dim: '#616277', sub: '#434251', ink: '#262433', accent: '#c62a4d', muted: '#717287',
    run: '#ffffff', symbol: '#2065a0', pkg: '#743bb7', ok: '#915412' }
];
function lucide(id) {
  return icons[id].map(([tag, props]) => {
    const attrs = Object.entries(props).map(([k, v]) => `${k}="${v}"`).join(' ');
    return `<${tag} ${attrs}/>`;
  }).join('');
}
function iconSvg(theme, key, menu, hot) {
  const p = palettes[theme];
  const gothic = theme === 0;
  const name = key === 'braces-active' ? 'braces' : key.replace(/-hot$/, '');
  const id = menu && name === 'panel' ? 'PanelLeft' : menu && name === 'shield' ? 'CircleCheck' : names[name];
  const sigil = gothic && !menu && rail[name];
  const inlay = gothic && !menu && inlays.has(name);
  const mark = sigil || (inlay && ornaments[name === 'shield-ok' ? 'CheckCircle2' : id]) || lucide(id);
  const ruby = name === 'files' || key === 'braces-active' ? '#ffb470' : '#e72a48';
  const brass = '#caa67c';
  const bone = '#f0dfc7';
  const colour = {
    files: gothic ? '#ff4863' : p.accent, file: p.accent, debug: gothic ? '#ed3856' : p.accent,
    open: gothic ? brass : p.sub, quick: gothic ? brass : p.dim, save: gothic ? brass : p.ink,
    chevron: gothic ? brass : p.ink, play: p.run, stop: p.run, 'run-chevron': p.run,
    new: gothic ? brass : p.dim, newfolder: gothic ? brass : p.dim, collapse: gothic ? brass : p.dim,
    drive: gothic ? '#c6a889' : p.dim, 'shield-ok': p.ok, 'shield-no': p.accent,
    panel: gothic ? brass : p.dim, 'panel-open': gothic ? brass : p.dim,
    'new-welcome': gothic ? brass : p.dim, 'open-welcome': gothic ? brass : p.dim,
    'search-welcome': gothic ? brass : p.dim, 'close-gold': gothic ? brass : p.dim, shell: gothic ? brass : p.dim,
    back: gothic ? bone : p.dim, forward: gothic ? bone : p.dim, crumb: p.muted,
    'tab-package-active': p.ink, 'tab-book-active': p.ink,
    outline: gothic ? bone : p.sub, 'outline-closed': gothic ? bone : p.sub, readme: p.symbol,
    box: p.symbol, package: p.pkg, folder: gothic ? '#b6aebf' : '#e6b16b',
    'folder-open': gothic ? '#b6aebf' : '#e6b16b', tests: gothic ? '#b6aebf' : '#9195ea',
    'tests-open': gothic ? '#b6aebf' : '#9195ea'
  }[name] ?? (sigil ? '#bda89e' : p.dim);
  const stroke = menu ? (gothic ? (hot ? '#ffdb9d' : brass) : p.dim)
    : key === 'braces-active' ? (gothic ? '#ff4863' : p.accent)
    : key.endsWith('-hot') ? (gothic ? bone : p.ink) : colour;
  const path = mark.replaceAll('class="ruby"', `fill="${ruby}" stroke="none"`).replaceAll('currentColor', stroke);
  const folder = !menu && ['folder', 'folder-open', 'tests', 'tests-open'].includes(name);
  const fill = folder ? (gothic ? '#44384c44' : name.startsWith('tests') ? '#9292f52b' : '#d7a45826')
    : !menu && name === 'play' ? stroke : 'none';
  const opacity = name.endsWith('-off') ? 0.4 : 1;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
    fill="${fill}" stroke="${stroke}" stroke-width="${sigil ? 1.45 : 1.7}" stroke-linecap="round" stroke-linejoin="round">
    <g opacity="${opacity}">${path}</g></svg>`;
}

// One sequential read per theme. The order lives in the native source so a
// new button cannot silently change which sprite an older control receives.
const source = readFileSync(new URL('./src/art.blood', import.meta.url), 'utf8');
function slots(name) {
  const body = source.split('const ' + name + ':')[1].split('= [')[1].split(']')[0];
  const order = [...body.matchAll(/"([\w-]+)"/g)].map(m => m[1]);
  if (!order.length || new Set(order).size !== order.length) throw Error('Invalid icon table ' + name);
  return order;
}
const regular = slots('ICON_NAMES');
const menu = slots('MENU_NAMES');
for (const theme of [0, 1, 2]) {
  const frames = [];
  for (const [list, dropdown, hot] of [[regular, false, false], [menu, true, false], [menu, true, true]]) {
    for (const key of list) {
      const svg = iconSvg(theme, key, dropdown, hot);
      const rgba = await sharp(Buffer.from(svg), { density: 288 }).resize(48, 48).ensureAlpha().raw().toBuffer();
      if (rgba.length !== 48 * 48 * 4) throw Error('Invalid icon ' + key);
      frames.push(rgba);
    }
  }
  save('icons-' + theme, Buffer.concat(frames));
}

const font = new URL('node_modules/@fontsource/unifrakturcook/', host);
copyFileSync(new URL('files/unifrakturcook-latin-700-normal.woff2', font), join(dir, 'title.woff2'));
copyFileSync(new URL('LICENSE', font), join(dir, '../licences/UnifrakturCook.txt'));
copyFileSync(new URL('fonts/OpenMono-OFL.txt', host), join(dir, '../licences/OpenMono-OFL.txt'));
copyFileSync(new URL('node_modules/lucide/LICENSE', host), join(dir, '../licences/Lucide.txt'));
