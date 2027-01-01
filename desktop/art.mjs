// Packaging only. Use the same pixel art generators as the Pages build.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { gothic } from '../browser/host/gothic.mjs';
import { horror } from '../browser/host/horror.mjs';
import { heart } from '../browser/host/heart.mjs';
import { renderSprites } from './art-sprites.mjs';
import { iconSvg } from './art-icons.mjs';

const dir = process.argv[2];
const host = new URL('../browser/host/', import.meta.url);
const require = createRequire(new URL('package.json', host));
const sharp = require('sharp');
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

await renderSprites({ sharp, decode, save });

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

// One sequential read per theme. The order lives in the native source so a
// new button cannot silently change which sprite an older control receives.
const source = readFileSync(new URL('../extensions/icon_names.blood', import.meta.url), 'utf8');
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
