// Packaging only. Use the same pixel art generators as the Pages build.
// pixels.mjs emits one unfiltered RGBA8 IDAT for each static sprite.
import { writeFileSync, copyFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';
import { join } from 'node:path';
import { gothic } from '../browser/host/gothic.mjs';
import { heart } from '../browser/host/heart.mjs';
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
      save('beat-' + frame, part);
    }
  } else if (file === 'castle') {
    const enlarged = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
      .resize(452, 452, { kernel: 'nearest' }).raw().toBuffer();
    // Match the web's moon and stonework on the linear-light native canvas.
    save(file, enlarged, 0.39);
  } else save(file, rgba);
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
await vector('blade', decode(gothic.blade), 80, 392, 0.5);
await vector('divider', decode(gothic.divider), 352, 28);

const names = {
  files: 'Files', search: 'Search', braces: 'Braces', shield: 'ShieldCheck', terminal: 'SquareTerminal',
  book: 'BookOpen', settings: 'Settings', open: 'FolderOpen', save: 'Save', play: 'Play',
  check: 'ListChecks', test: 'FlaskConical', debug: 'Bug', new: 'FilePlus', folder: 'Folder',
  package: 'Package', text: 'FileText', down: 'ChevronDown', right: 'ChevronRight', panel: 'PanelLeft',
  back: 'ArrowLeft', forward: 'ArrowRight', more: 'Ellipsis', plus: 'Plus', close: 'X',
  file: 'File', newfolder: 'FolderInput', archive: 'Archive', drive: 'HardDrive', code: 'Code',
  'files-purple': 'Files',
  'files-muted': 'Files',
  'folder-open': 'FolderOpen',
  'readme': 'BookOpen',
  'outline': 'ChevronsDown',
  'outline-closed': 'ChevronsRight',
  'box': 'Box',
  'quick': 'Search',
  'find': 'Search',
  'stop': 'Square',
  'shield-ok': 'ShieldCheck',
  'tab-package': 'Package',
  'tab-package-active': 'Package',
  'tab-book': 'BookOpen',
  'tab-book-active': 'BookOpen',
  'close-active': 'X',
  'close-gold': 'X',
  'pencil': 'Pencil',
  'folder-add': 'FolderPlus',
  'download': 'Download',
  'undo': 'Undo2',
  'redo': 'Redo2',
  'search-file': 'FileSearch',
  'select-code': 'TextSelect',
  'focus': 'Maximize',
  'problems': 'CircleAlert',
  'goto': 'Hash',
  'symbols': 'Waypoints',
  'fold': 'ChevronsDownUp',
  'wrap': 'WrapText',
  'map': 'Map',
  'keys': 'Keyboard',
  'info': 'Info',
  'point': 'CircleDot',
  'chevron': 'ChevronsDown',
  'run-chevron': 'ChevronsDown',
  'focus-tab': 'Maximize',
  'back-off': 'ArrowLeft',
  'forward-off': 'ArrowRight',

};
const ink = {
  'run-chevron': '#fff2d8', 'focus-tab': '#bcafc4', debug: '#ed3856',
  'back-off': '#605a66', 'forward-off': '#605a66',
  'files-purple': '#ae88ff',
  'files-muted': '#c6aca4',
  'folder-open': '#a397a9',
  'readme': '#e5b16b',
  'outline': '#e5b16b',
  'outline-closed': '#e5b16b',
  'box': '#e5b16b',
  'quick': '#e5b16b',
  'find': '#bcafc4',
  'stop': '#fff4ea',
  'shield-ok': '#00ed8a',
  'tab-package': '#bcafc4',
  'tab-package-active': '#ffffff',
  'tab-book': '#bcafc4',
  'tab-book-active': '#ffffff',
  'close-active': '#ffffff',
  'close-gold': '#e5b16b',
  folder: '#a397a9', down: '#a397a9', right: '#a397a9',
};
for (const [name, id] of Object.entries(names)) {
  const shapes = icons[id].map(([tag, props]) => {
    const attrs = Object.entries(props).map(([k, v]) => `${k}="${v}"`).join(' ');
    return `<${tag} ${attrs}/>`;
  }).join('');
  const colour = ink[name] ?? (name === 'play' ? '#fff4ea' : name === 'files' ? '#fa123f'
    : ['search', 'braces', 'shield', 'terminal', 'book', 'settings'].includes(name) ? '#c6aca4'
    : ['back', 'forward', 'close', 'plus', 'more'].includes(name) ? '#bcafc4'
    : '#e5b16b');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
    fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
  await vector('icon-' + name, Buffer.from(svg), 48, 48);
  for (const [prefix, plain, accent] of [['blood', '#aaa7a5', '#ff4258'], ['light', '#616277', '#c62a4d']]) {
    const tint = name === 'files' || name === 'file' ? accent
      : name === 'shield-ok' ? (prefix === 'light' ? '#007552' : '#53dbaa')
      : name === 'stop' || name === 'play' || name === 'run-chevron' ? (prefix === 'blood' ? '#090909' : '#fff')
      : name.endsWith('-off') ? (prefix === 'light' ? '#acaebc' : '#625d62') : plain;
    await vector(prefix + '-' + name, Buffer.from(svg.replace(colour, tint)), 48, 48);
  }
}

const font = new URL('node_modules/@fontsource/unifrakturcook/', host);
copyFileSync(new URL('files/unifrakturcook-latin-700-normal.woff2', font), join(dir, 'title.woff2'));
copyFileSync(new URL('LICENSE', font), join(dir, '../licences/UnifrakturCook.txt'));
copyFileSync(new URL('fonts/OpenMono-OFL.txt', host), join(dir, '../licences/OpenMono-OFL.txt'));
copyFileSync(new URL('node_modules/lucide/LICENSE', host), join(dir, '../licences/Lucide.txt'));
