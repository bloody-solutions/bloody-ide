// Alternate marks for the Dracula rail and welcome actions. Use the same
// buttons (and the same accessible names and commands) in every theme.
const marks = {
  files: `<path d="M4.5 18H2V3h3V1.75h10V4M7 6h10l4 4v12H7zM16.5 6v4.5H21M10 13.5h8M10 16.5h4"/>
    <path class="ruby" d="M18 15.5l2 3-2 2-2-2z"/>`,
  search: `<circle cx="9.5" cy="9.5" r="7"/><path d="M5 10q0-5 5-5M14.5 14.5l2 2m.5-2-2.5 2.5m2-1 5 4-1.5 1.5-4-5"/>
    <path class="ruby" d="M10 6l1 3 2 1-2 1-1 3-1-3-2-1 2-1z"/>`,
  snips: `<path d="M8.5 2.5Q5 2.5 5 6v2q0 3-3.5 4Q5 13 5 16v2q0 3.5 3.5 3.5m7-19Q19 2.5 19 6v2q0 3 3.5 4Q19 13 19 16v2q0 3.5-3.5 3.5"/>
    <path class="ruby" d="M12 6.5l1 4L16 12l-3 1.5-1 4-1-4L8 12l3-1.5z"/>`,
  issues: `<path d="M8 2h8l5 6-4 14H7L3 8zM5.5 8.5L9 4.3h6l3.5 4.2"/>
    <path class="ruby" d="M10.6 7h2.8L12 15zM12 16l1.5 1.6L12 19l-1.5-1.4z"/>`,
  terminal: `<path d="M2 7l2-2h16l2 2v12l-2 2H4l-2-2zM5.5 10l4 3.5-4 3.5M12 17h5M4.5 8h.1m15 0h.1"/>
    <path class="ruby" d="M12 1l2.5 4L12 8.5 9.5 5z"/>`,
  help: `<path d="M12 6.5C9 4 6 3.5 3 4v14q5-1 9 2 4-3 9-2V4q-5-.5-9 2.5V20M1 7v13q5-1 9 1.7M23 7v13q-5-1-9 1.7M5.5 8q2 0 4 1m-4 2q2 0 4 1"/>
    <path class="ruby" d="M15 5l3-1v10l-1.5-2-1.5 2z"/>`,
  settings: `<path d="M10 2h4l.5 3 2 .8 2.8-1.6 2.4 3-2.2 2.3.5 2 3 1-.7 3.7-3-.1-1.5 1.8.8 3-3.4 1.5-1.7-2.5h-3l-1.7 2.5-3.4-1.5.8-3-1.5-1.8-3 .1L1 12.5l3-1 .5-2-2.2-2.3 2.4-3 2.8 1.6 2-.8z"/><circle cx="12" cy="12" r="5"/>
    <path class="ruby" d="M12 8.5l2.5 3.5-2.5 3.5L9.5 12z"/>`,
  new: `<path d="M4 3h10l5.5 5.5V21H4zM14 3v6h5M8 14h7m-3.5-3v6"/>`,
  open: `<path d="M2 19V5h7l3 3h9v3M2 19l3-8h18l-3 8z"/><path class="ruby" d="M13.5 12l2 3-2 3-2-3z"/>`,
};
function mark(id) {
  return `<svg class="sigil" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${marks[id]}</svg>`;
}
export function installSigils(rail, welcome, shortcut) {
  for (const button of rail.querySelectorAll('button'))
    button.insertAdjacentHTML('beforeend', mark(button.dataset.act));
  const keys = { new: 'Ctrl Alt N', open: 'Ctrl O', quick: 'Ctrl P' };
  for (const button of welcome.querySelectorAll(':scope > button')) {
    const id = button.dataset.act;
    button.insertAdjacentHTML('afterbegin', mark(id === 'quick' ? 'search' : id));
    button.insertAdjacentHTML('beforeend', `<kbd aria-hidden="true">${shortcut(keys[id])}</kbd>`);
  }
}

// Both sets of paths live in the same 24-unit viewBox. Switching themes
// leaves hit areas, keyboard focus and the responsive icon sizes unchanged.
const ornaments = {
  ArrowLeft: `<path d="M5 12h15M10 5l-8 7 8 7-3-7z" fill="currentColor"/><path class="ruby" d="M19 8l3 4-3 4-3-4z"/>`,
  ArrowRight: `<path d="M19 12H4M14 5l8 7-8 7 3-7z" fill="currentColor"/><path class="ruby" d="M5 8l3 4-3 4-3-4z"/>`,
  PanelLeftClose: `<path d="M2 5l3-3h14l3 3v14l-3 3H5l-3-3zM9 2v20M17 8l-4 4 4 4"/><path class="ruby" d="M5.5 8l2 4-2 4-2-4z"/>`,
  PanelLeftOpen: `<path d="M2 5l3-3h14l3 3v14l-3 3H5l-3-3zM9 2v20M13 8l4 4-4 4"/><path class="ruby" d="M5.5 8l2 4-2 4-2-4z"/>`,
  HardDrive: `<path d="M2 12V8l3-3h14l3 3v4zM2 12H22v6l-2 2H4l-2-2zM5 10V7m14 3V7"/><path class="ruby" d="M12 9l2.5 4-2.5 4-2.5-4z"/>`,
  CheckCircle2: `<path d="M12 2Q17 5 21 5v6q0 7-9 11Q3 18 3 11V5Q7 5 12 2ZM7 11l4 4 6-7"/>`,
  CircleX: `<path d="M12 2Q17 5 21 5v6q0 7-9 11Q3 18 3 11V5Q7 5 12 2Zm-3 7 6 6m0-6-6 6"/>`,
  FolderOpen: marks.open,
  SquareTerminal: marks.terminal,
  FilePlus: `<path d="M4 20V4l2-2h9l5 5v13l-2 2H6zM14 2v6h6M8 14h8m-4-4v8"/>
    <path class="ruby" d="M4 1l2.5 3L4 7 1.5 4z"/>`,
  FolderPlus: `<path d="M2 5h7l3 3h9l1 2v9l-2 2H4l-2-2zM8 14h8m-4-4v8"/>
    <path class="ruby" d="M18 1l2 3-2 3-2-3z"/>`,
  ChevronsDownUp: `<path d="M5 3l7 6 7-6M5 21l7-6 7 6M2 12h6m8 0h6"/>
    <path class="ruby" d="M12 9l2.5 3-2.5 3-2.5-3z"/>`,
  Save: `<path d="M3 3h14l4 4v13l-1 1H4l-1-1zM7 3v6h10V3M7 21v-8h10v8M14 5v2"/>
    <path class="ruby" d="M12 13l2.5 4-2.5 3-2.5-3z"/>`,
  Bug: `<path d="M8 8l4-3 4 3 2 5-1 5-5 4-5-4-1-5zM10 6 7 2M14 6l3-4M7 10 3 8 2 5m15 5 4-2 1-3M1 14h5m12 0h5M7 17l-4 3v2m14-5 4 3v2"/>
    <path d="M12 9l3 5-3 5-3-5z" fill="currentColor" stroke="none"/>`,
  ChevronDown: `<path d="m3 8 9 8 9-8M7 6l5 4 5-4"/>`,
  Play: `<path fill="currentColor" fill-rule="evenodd" stroke="none" d="M3 1l20 11L3 23l2-11zM8 7l1 5-1 5 9-5z"/>`,
  Square: `<path fill="none" d="M6 2h12l4 4v12l-4 4H6l-4-4V6z"/>
    <path fill="currentColor" stroke="none" d="M6 6h12v12H6z"/>`,
  CornerDownRight: `<path d="M4 5v8l3 3h12M1.5 8h5"/>
    <path fill="currentColor" stroke="none" d="M13 10l10 6-10 6 2-6z"/>
    <path class="ruby" d="M4 0l3 4-3 3-3-3z"/>`,
  ArrowDownToLine: `<path d="M12 5v10M8 7h8M3 20l2 2h14l2-2"/>
    <path fill="currentColor" stroke="none" d="M5 11l7 8 7-8-7 3z"/>
    <path class="ruby" d="M12 0l3 4-3 3-3-3z"/>`,
  ArrowUpFromLine: `<path d="M12 6v10M8 12h8M3 20l2 2h14l2-2"/>
    <path fill="currentColor" stroke="none" d="M5 9l7-8 7 8-7-3z"/>
    <path class="ruby" d="M12 13l3 3-3 4-3-4z"/>`,
  RotateCw: `<path d="M20 9a9 9 0 1 0 0 7M21 3v7h-7"/>
    <path class="ruby" d="M11 8l2.5 5-2.5 4-2.5-4z"/>`,
  Trash2: `<path d="M3 6h18M5 6l1.5 14 2 2h7l2-2L19 6M8 5l1-3h6l1 3M9 10l.5 7m5.5-7-.5 7"/>
    <path class="ruby" d="M12 3l2 3-2 3-2-3z"/>`,
  X: `<path d="M4 4l16 16M20 4 4 20M3 7l4-4m10 0 4 4M3 17l4 4m10 0 4-4"/>
    <path class="ruby" d="M12 8l3 4-3 4-3-4z"/>`,
};
export function inlay(name, svg) {
  const shape = ornaments[name];
  return shape ? svg.replace('</svg>', '<g class="inlay">' + shape + '</g></svg>') : svg;
}
