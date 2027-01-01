import { createRequire } from 'node:module';
import { marks, ornaments } from '../browser/host/sigils.js';
import { names } from '../extensions/glyphs.mjs';

const require = createRequire(new URL('../browser/host/package.json', import.meta.url));
const { icons } = require('lucide');

// The web app puts both drawings into each SVG. Only the Dracula rail and
// welcome screen use sigils. Even there the dropdowns retain plain Lucide
// paths, while the top bar, history and status use the coloured inlays.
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
export function iconSvg(theme, key, menu, hot) {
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
