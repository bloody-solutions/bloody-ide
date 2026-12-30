import { mountChrome } from './blood-ui/bridge.js';
import { directories, planRename, remap, valid, validatePath } from './workspace-paths.js';
import { installContextMenu, copyText } from './context-menu.js';
import { entryProblem, optionProblems } from './diagnostics.js';
import { occurrence, planSymbolRename } from './rename.js';
import { projectEdits } from './project-edit.js';
import { symbolActions } from './assistance.js';
import { installMinimap } from './minimap.js';
import { installPulse } from './pulse.js';
import { playButton } from './arcade.js';
import { installSecrets } from './secrets.js';
import { installRunner } from './runner.js';
import { installWeb } from './web-preview.js';
import { webFiles } from './web-project.js';
import { local, configName, initialProject, encode, decode } from './web-local.js';
import { showWebGuide } from './web-guide.js';
import { formatEdits } from './format.js';
import { EditorSelection } from './blood-editor/session.js';
import { points } from './breakpoints.js';
import { installTabs } from './tabs.js';
import { zipSync, strToU8 } from 'fflate';
import * as E from './editing.js';
const $ = (q) =>
  /^#[\w-]+$/.test(q) ? document.getElementById(q.slice(1)) : document.querySelector(q);
const lastMarkup = new WeakMap();
function updateHTML(el, html) {
  if (lastMarkup.get(el) === html) return;
  el.innerHTML = html;
  lastMarkup.set(el, html);
}
const all = (q) => [...document.querySelectorAll(q)];
const base = (p) => p.split('/').pop();
const isMac = /Mac|iPhone|iPad/.test(navigator.platform),
  mod = isMac ? '⌘' : 'Ctrl';
const shortcut = (s) => s.replace(/Ctrl/g, mod);
const ui = mountChrome(shortcut);
const modal = $('#modal'),
  menubar = $('#menubar'),
  pop = $('#pop'),
  space = $('#space');
// The workspace snapshot excludes DOM handles, undo history and compiled state.
const N = 'bloide.project.1',
  demo = DEMO_PROJECT;
let cached,
  storage = true;
try {
  cached = JSON.parse(localStorage.getItem(N) ?? localStorage.getItem('garnet.project.1'));
} catch {
  storage = false;
}
const fontSizes = Array.from({ length: 27 }, (_, i) => 10 + i);
const prefs = {
  indent: 4,
  formatOnSave: true,
  font: innerWidth <= 740 ? 13 : innerWidth <= 965 ? 14 : 16,
  wrap: innerWidth <= 740,
  lines: true,
  minimap: true,
  colour: 'blood dracula',
  motion: true,
  buttonSounds: true,
  sidebar: 242,
  ...cached?.prefs,
};
if (prefs.colour === 'dark') prefs.colour = 'blood dracula';
let project = cached?.project || 'Bloide',
  files =
    cached?.files ||
    Object.entries(demo).map(([path, text]) => ({
      path,
      text,
      caret: path === 'src/main.blood' ? demo[path].indexOf('light_speed =') : 0,
    }));
let tabs = cached?.tabs || ['src/main.blood', 'src/catalog.blood', 'src/math.blood'];
let current,
  view,
  side = 'files',
  tabbed = false,
  folders = new Set((cached?.folders || []).filter(valid)),
  collapsed = new Set(['tests']),
  outlineHidden = false,
  dirtyStorage = false,
  timer,
  toastTimer,
  lintTimer;
let result = { kind: 'Syntax', list: [] },
  query = '',
  searchDir = '',
  reported = [],
  checkingTypes = false,
  usage = null,
  matchCase = false,
  results = [],
  issuePanel = false,
  zen = false,
  menuSource = null;
const small = () => innerWidth <= 740;
let showSide;
function layout(action, force = false) {
  const next = ui('layout', action, force, side, showSide, zen, outlineHidden, matchCase, issuePanel).split('|');
  side = next[0];
  [showSide, zen, outlineHidden, matchCase, issuePanel] = next.slice(1).map((value) => value === 'true');
}
layout('init', small());
const fileBy = (p) => files.find((f) => f.path === p);
const currentAnalysis = () => view?.state.field(E.analysis, false);
function toast(message) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => ($('#toast').hidden = true), 2600);
}
function persist(manual = false) {
  clearTimeout(timer);
  try {
    localStorage.setItem(
      N,
      JSON.stringify({
        project,
        prefs,
        preview: web.visible(),
        folders: [...folders],
        files: files.map(({ path, text, dirty, caret, eol, bom, breakpoints, binary }) => ({
          binary,
          breakpoints,
          path,
          text,
          dirty,
          caret,
          eol,
          bom,
        })),
        tabs,
        active: current?.path,
      }),
    );
    storage = true;
  } catch {
    if (storage || manual)
      toast('Browser storage is full or unavailable. Export the project to keep your work.');
    storage = false;
  }
  dirtyStorage = false;
  storageNote();
  return storage;
}
function later() {
  clearTimeout(timer);
  timer = setTimeout(persist, 400);
  if (!dirtyStorage) {
    dirtyStorage = true;
    storageNote();
  }
}
function storageNote() {
  const el = $('#local');
  if (el) updateHTML(el, ui('storage', storage, dirtyStorage));
}
window.addEventListener('pagehide', () => {
  if (dirtyStorage) persist();
});
window.addEventListener('beforeunload', (event) => {
  if (dirtyStorage) persist();
  if (!storage && files.some((f) => f.dirty)) {
    event.preventDefault();
    event.returnValue = true;
  }
});
function applyFont() {
  $('#editor').style.setProperty('--font', prefs.font + 'px');
}
function cssSettings() {
  const style = document.documentElement.style;
  applyFont();
  style.setProperty('--indent', prefs.indent);
  style.setProperty('--sidebar', prefs.sidebar + 'px');
  document.body.dataset.colour = prefs.colour;
  document.body.classList.toggle('haunted', prefs.motion);
  secrets.settings();
  $('meta[name="theme-color"]').content = prefs.colour === 'light' ? '#f5f5f9' : '#0a0a0a';
  document.body.classList.toggle('zen', zen);
  space.classList.toggle('noSide', !showSide);
  $('#minimap').hidden = !prefs.minimap || prefs.wrap;
  requestAnimationFrame(() => {
    view?.requestMeasure();
    paintMap();
  });
}
function applySettings() {
  cssSettings();
  if (view && current) E.reconfigure(view, prefs);
  if (current) status();
  later();
}
function rail() {
  for (const action of ['files', 'search', 'snips', 'issues']) {
    const button = $('#rail [data-act="' + action + '"]');
    const active = action === 'issues' ? issuePanel : showSide && action === side;
    button.classList.toggle('selected', active);
    button.setAttribute('aria-pressed', String(active));
  }
  $('#rail [data-act="terminal"]').setAttribute('aria-pressed', String(!$('#terminal').hidden));
  $('#rail [data-act="terminal"]').classList.toggle('selected', !$('#terminal').hidden);
  $('#rail [data-act="issues"]').classList.toggle('warning', result.list.length > 0);
}
function displaySide(mode, force = false) {
  const wasFocused = zen;
  layout(mode, force);
  if (wasFocused) renderTabs();
  cssSettings();
  rail();
  drawSide();
  if (showSide && side === 'search') $('#searchText').select();
}
function drawSide() {
  const panel = $('#side');
  $('#outline').hidden = side !== 'files';
  panel.innerHTML = ui('side', side, side === 'snips' ? E.snippets.flat() : [query, searchDir]);
  if (side === 'search') {
    $('#searchText').oninput = (e) => {
      usage = null;
      query = e.target.value;
      showMatches();
    };
    showMatches();
  } else if (side === 'files') {
    const altar = $('#altar');
    altar.onclick = () => $('#heartbeat').click();
    syncAltar();
    requestAnimationFrame(alignHearts);
    tree();
    renderOutline();
  }
}
let treeState;
function tree(selectionOnly = false) {
  const box = $('#tree');
  if (!box) return;
  if (
    selectionOnly &&
    treeState?.box === box &&
    treeState.files === files &&
    treeState.count === files.length &&
    treeState.project === project
  ) {
    box.querySelector('.file.active')?.classList.remove('active');
    box
      .querySelector('[data-file="' + files.indexOf(current) + '"]')
      ?.parentElement.classList.add('active');
    return;
  }
  treeState = { box, files, count: files.length, project };
  const root = { items: [], folders: Object.create(null) };
  function branch(dir) {
    let node = root;
    if (dir)
      for (const folder of dir.split('/'))
        node = node.folders[folder] ??= { items: [], folders: Object.create(null) };
    return node;
  }
  for (const dir of folders) branch(dir);
  for (const [index, f] of files.entries()) branch(parentDir(f.path)).items.push(index);
  const rows = [];
  function draw(node, dir, depth) {
    const open = !collapsed.has(dir);
    rows.push(dir, depth, '', open);
    if (!open) return;
    const prefix = dir ? dir + '/' : '';
    for (const name of Object.keys(node.folders).sort())
      draw(node.folders[name], prefix + name, depth + 1);
    for (const i of node.items.sort((a, b) => {
      const pa = files[a].path,
        pb = files[b].path;
      return (base(pb) === 'main.blood') - (base(pa) === 'main.blood') || pa.localeCompare(pb);
    })) {
      rows.push(files[i].path, depth + 1, i);
    }
  }
  draw(root, '', 0);
  box.innerHTML = ui('tree', project, current?.path, rows);
}
function findUsages(name, hit) {
  searchDir = '';
  query = name;
  usage = hit?.item || null;
  layout('usages');
  displaySide('search', true);
}
function sameSymbol(file, from) {
  if (file === usage.file && from === usage.pos) return false;
  return !!occurrence(file, files, from, usage, E.analysis);
}
function showMatches() {
  if (!$('#matches')) return;
  $('#searchBox button').classList.toggle('selected', matchCase);
  results = [];
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    re = new RegExp(literal, matchCase ? 'gu' : 'giu');
  const rows = [];
  if (query)
    for (const f of files) {
      if (searchDir && !inside(f.path, searchDir)) continue;
      let first = true,
        row = 1,
        lineStart = 0,
        lineEnd = -1;
      for (const m of f.text.matchAll(re)) {
        const from = m.index,
          to = from + m[0].length;
        if (
          usage &&
          (/[\w]/.test(f.text[from - 1] || '') ||
            /[\w]/.test(f.text[to] || '') ||
            !sameSymbol(f, from))
        )
          continue;
        if (from > lineEnd) {
          lineEnd = f.text.indexOf('\n', lineStart);
          while (lineEnd !== -1 && lineEnd < from) {
            lineStart = lineEnd + 1;
            row++;
            lineEnd = f.text.indexOf('\n', lineStart);
          }
          if (lineEnd === -1) lineEnd = f.text.length;
        }
        results.push({ file: f, from, to });
        rows.push(first ? f.path : '', row, f.text.slice(Math.max(lineStart, from - 15), from),
          m[0], f.text.slice(to, Math.min(lineEnd, to + 50)));
        first = false;
        if (results.length >= 500) break;
      }
      if (results.length >= 500) break;
    }
  updateHTML($('#matches'), ui('matches', !!query, !!usage, results.length, searchDir, files.length, rows));
}
// Keep only the visible portion of a long outline. A button refers to its
// index, so inserting a character above a function never rewrites its DOM.
let outlineDoc,
  outlineRows = [],
  outlineFile,
  outlineScroll,
  outlineSelection;
let paintedRows = [],
  paintedStart = 0,
  paintedEnd = 0;
const rowHeight = 30;
let outlineCapacity = Math.ceil((innerHeight * 0.39) / rowHeight) + 12;
const outlineCache = new WeakMap();
function symbols() {
  const analysis = current && currentAnalysis();
  if (outlineDoc !== analysis) {
    outlineDoc = analysis;
    let rows = outlineCache.get(analysis);
    if (!rows) {
      rows = analysis?.symbols || analysis?.outline.filter((o) => o.kind !== 'namespace') || [];
      if (analysis) outlineCache.set(analysis, rows);
    }
    outlineRows = rows;
  }
  return outlineRows;
}
function currentSymbol(line) {
  const rows = symbols();
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows.at(mid).line <= line) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
function markSymbol(index) {
  if (!outlineScroll || side !== 'files') return;
  const next =
    index >= paintedStart && index < paintedEnd
      ? outlineScroll.firstElementChild.children[index - paintedStart]
      : null;
  if (next === outlineSelection) return;
  outlineSelection?.classList.remove('here');
  outlineSelection = next;
  next?.classList.add('here');
}
function visibleSymbols() {
  if (!outlineScroll || side !== 'files') return;
  const rows = symbols(),
    box = outlineScroll.firstElementChild;
  const top = Math.floor((outlineFile?.outlineTop || 0) / rowHeight);
  const start = Math.max(0, Math.min(rows.length - outlineCapacity, top - 5));
  const end = Math.min(rows.length, start + outlineCapacity);
  const previous = paintedRows,
    previousStart = paintedStart,
    oldEnd = paintedEnd;
  if (rows === previous && paintedStart === start && paintedEnd === end) return;
  const resized = paintedStart !== start || paintedEnd !== end || rows.length !== previous.length;
  paintedRows = rows;
  paintedStart = start;
  paintedEnd = end;
  if (!rows.length) {
    box.style.padding = '';
    if (!box.querySelector('.caption')) box.innerHTML = ui('emptyOutline');
    outlineSelection = null;
    return;
  }
  if (!previous.length) box.replaceChildren();
  if (resized)
    box.style.padding = start * rowHeight + 'px 0 ' + (rows.length - end) * rowHeight + 'px';
  for (let i = start; i < end; i++) {
    const row = rows.at(i),
      old = previous.at(previousStart + i - start);
    if (
      previousStart === start &&
      old &&
      old.kind === row.kind &&
      old.line === row.line &&
      old.name === row.name &&
      i < oldEnd
    )
      continue;
    let el = box.children[i - start];
    if (!el) {
      el = document.createElement('button');
      el.className = 'symbol';
      box.append(el);
    }
    el.dataset.symbol = i;
    if (el.dataset.kind !== row.kind) {
      el.dataset.kind = row.kind;
      el.innerHTML = ui('symbol', row.kind);
    }
    const label = row.kind + ' at line ' + row.line;
    if (el.title !== label) {
      el.title = label;
      el.lastElementChild.textContent = row.line;
    }
    const name = el.lastElementChild.previousElementSibling;
    if (name.textContent !== row.name) name.textContent = row.name;
  }
  if (resized) while (box.children.length > end - start) box.lastElementChild.remove();
  if (current)
    markSymbol(currentSymbol(view.state.doc.lineAt(view.state.selection.main.head).number));
}
function renderOutline() {
  if (side !== 'files') return;
  const panel = $('#outline');
  updateHTML(panel, ui('outline', outlineHidden));
  const box = panel.querySelector('.scroll');
  const changed = box !== outlineScroll || current !== outlineFile;
  const restore = current?.outlineTop || 0,
    prior = outlineFile?.outlineTop || 0;
  if (box !== outlineScroll) {
    paintedRows = [];
    paintedEnd = paintedStart = 0;
    outlineSelection = null;
    outlineScroll = box;
    if (box)
      box.onscroll = () => {
        if (box !== outlineScroll || !outlineFile) return;
        outlineFile.outlineTop = box.scrollTop;
        visibleSymbols();
      };
  }
  outlineFile = current;
  visibleSymbols();
  if (box && changed && (restore || prior)) box.scrollTop = restore;
}
function markProblemTabs() {
  const errors = new Set(result.list.map((d) => d.path || current?.path));
  for (const tab of $('#tabs').querySelectorAll('.tab'))
    tab.classList.toggle('has-error', errors.has(tab.title));
}
let tabPaths = [],
  tabIndexes = [],
  revealFrame;
function renderTabs(reveal = true) {
  const strip = $('#tabs');
  if (
    !strip.children.length ||
    tabs.length !== tabPaths.length ||
    tabs.some((p, i) => p !== tabPaths[i] || files[tabIndexes[i]]?.path !== p)
  ) {
    tabPaths = tabs.slice();
    const byName = new Map(files.map((file, i) => [file.path, i]));
    tabIndexes = tabs.map((p) => byName.get(p));
    strip.innerHTML = ui('tabs', tabs.flatMap((path, i) => [path, tabIndexes[i]]));
    markProblemTabs();
  }
  for (let i = 0; i < tabs.length; i++) {
    const tab = strip.children[i],
      file = files[tabIndexes[i]],
      active = file === current;
    if (tab.classList.contains('active') !== active) {
      tab.classList.toggle('active', active);
      tab.firstElementChild.setAttribute('aria-pressed', String(active));
    }
    tab.classList.toggle('dirty', !!file.dirty);
  }
  cancelAnimationFrame(revealFrame);
  if (reveal)
    revealFrame = requestAnimationFrame(() => {
      if (strip.scrollWidth > strip.clientWidth)
        strip.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  updateHTML($('#tabTools'), ui('toolbar', web.isProject(), zen));
  refreshNavigation();
  const title = (current ? base(current.path) + ' | ' : '') + 'Bloide';
  if (document.title !== title) document.title = title;
}
let crumbProject, crumbPath, crumbKind, crumbName;
function locationBar() {
  if (!current || !view) return;
  const sel = view.state.selection.main,
    doc = view.state.doc;
  const line = doc.lineAt(sel.head),
    index = currentSymbol(line.number),
    symbol = index < 0 ? undefined : outlineRows.at(index);
  if (
    project !== crumbProject ||
    current.path !== crumbPath ||
    symbol?.kind !== crumbKind ||
    symbol?.name !== crumbName
  ) {
    crumbProject = project;
    crumbPath = current.path;
    crumbKind = symbol?.kind;
    crumbName = symbol?.name;
    updateHTML($('#crumbs'), ui('crumbs', project, current.path, crumbKind, crumbName));
  }
  const prefix = line.text.slice(0, sel.head - line.from);
  const column = prefix.length + 1 - (prefix.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length || 0);
  const positionText =
    'Ln ' + line.number + ', Col ' + column + (sel.empty ? '' : ' (' + (sel.to - sel.from) + ')');
  const el = $('#position');
  if (el.firstChild?.nodeType !== Node.TEXT_NODE) el.textContent = positionText;
  else if (el.firstChild.data !== positionText) el.firstChild.data = positionText;
  markSymbol(index);
}
function status() {
  updateHTML($('#status'), ui('status', showSide, result.list.length, result.kind, checkingTypes));
  const lang = current && (E.isBlood(current.path) ? 'Blood' : E.webLanguage(current.path) || 'Plain text');
  updateHTML($('#location'), current ? ui('location', prefs.indent, current.eol || 'LF', lang) : '');
  storageNote();
  locationBar();
  rail();
}
function invalidateProblems() {
  reported = [];
  runner.edited();
  web.changed();
}
function checkNow(edit = false) {
  clearTimeout(lintTimer);
  if (!current) return;
  const previous = result;
  const analysis = currentAnalysis();
  const local = web.full() ? [] : optionProblems(current, files, analysis);
  const issues = local.length
    ? local.concat(
        reported.filter((d) => d.path !== current.path || !local.some((l) => l.from === d.from)),
      )
    : reported;
  const entry = !web.full() && !issues.length && entryProblem(files, analysis);
  result = E.check(view, current.path, issues, entry || null);
  markProblemTabs();

  if (!edit || previous.kind !== result.kind || previous.list.length !== result.list.length)
    status();
  if (!edit || issuePanel) renderProblems();
}
function renderProblems() {
  const el = $('#problems');
  if (el.hidden !== (!issuePanel || !current)) el.hidden = !issuePanel || !current;
  if (el.hidden) return;
  const rows = result.list.flatMap((d) => [
    d.path !== current.path ? d.path : '',
    d.line ?? view.state.doc.lineAt(d.from).number, d.message,
  ]);
  updateHTML(el, ui('problems', result.kind, result.list.length, rows));
}
function onUpdate(u) {
  if (!current || tabbed || u.view !== view) return;
  const lines = u.state.field(points, false);
  if (lines && lines !== u.startState.field(points, false)) {
    current.breakpoints = lines;
    later();
  }
  if (u.docChanged) {
    mapHistory(current, u.changes);
    invalidateProblems();
    usage = null;
    current.text = currentAnalysis()?.src ?? u.state.doc.toString();
    if (!current.dirty) {
      current.dirty = true;
      $('#tabs .active')?.classList.add('dirty');
    }
    later();
    visibleSymbols();
    if (side === 'search') showMatches();
    clearTimeout(lintTimer);
    lintTimer = setTimeout(() => checkNow(true), 250);
  }
  if (u.selectionSet || u.docChanged) {
    current.caret = u.state.selection.main.head;
    if (recent.at(-1)?.file === current || ahead.at(-1)?.file === current) refreshNavigation();
    locationBar();
  }
  if (u.docChanged) paintMap.edited(u.startState.doc);
  else if (u.geometryChanged || u.viewportChanged) paintMap();
}
// Keep at most three live views. Retain the Blood session (including
// undo, folds and selection) if a view is evicted or a tab is closed.
const editors = new Map();
function stateOf(file) {
  return (
    editors.get(file)?.state ||
    file.state ||
    E.createState(file, prefs, onUpdate, {
      files: () => files,
      open: openDefinition,
      findUsages,
      renameSymbol,
      debugFrame: runner.debugFrame,
      toast,
    })
  );
}
const refactor = projectEdits({
  files: () => files,
  editors,
  stateOf,
  toast,
  changed(pending) {
    if (!pending.get(current)?.docChanged) {
      invalidateProblems();
      usage = null;
      if (side === 'search') showMatches();
      later();
    }
    // The active view already mapped its locations in onUpdate.
    for (const [file, tr] of pending)
      if (file !== current && tr.docChanged) mapHistory(file, tr.changes);
    renderTabs(false);
    checkNow();
  },
});
function release(file) {
  const editor = editors.get(file);
  if (!editor) return;
  file.state = editor.state;
  editors.delete(file);
  editor.destroy();
}
function activate(f, focus = true) {
  tabbed = true;
  if (current && view && current !== f) {
    E.hidePopups(view);
    current.state = view.state;
    current.scroll = view.scrollDOM.scrollTop;
    current.left = view.scrollDOM.scrollLeft;
    view.dom.remove();
  }
  for (const file of editors.keys()) {
    if (!files.includes(file) || !tabs.includes(file.path)) release(file);
  }
  current = f;
  $('main').classList.toggle('vacant', !f);
  $('#empty').hidden = !!f;
  if (f) secrets.clear();
  view = editors.get(f);
  if (f) {
    if (!tabs.includes(f.path)) tabs.push(f.path);
    if (!view) {
      view = new E.EditorView({
        state: stateOf(f),
        parent: $('#editor'),
        replay: refactor.replay,
      });
      view.scrollDOM.addEventListener('scroll', paintMap, { passive: true });
    } else if (!view.dom.isConnected) {
      $('#editor').append(view.dom);
      // The browser discarded the detached tab's selection. Refresh the
      // selection observer before re-focusing even if the caret didn't move.
      document.dispatchEvent(new Event('selectionchange'));
      view.requestMeasure();
    } else {
      f.scroll = view.scrollDOM.scrollTop;
      f.left = view.scrollDOM.scrollLeft;
    }
    editors.delete(f);
    editors.set(f, view);
    if (editors.size > 3) release(editors.keys().next().value);
    E.reconfigure(view, prefs);
    if (f.scroll) view.scrollDOM.scrollTop = f.scroll;
    if (f.left) view.scrollDOM.scrollLeft = f.left;
  }
  tabbed = false;
  runner.mark();
  renderTabs();
  tree(true);
  renderOutline();
  paintMap();
  clearTimeout(lintTimer);
  if (f) checkNow();
  else {
    result = { list: [], kind: 'No file' };
    status();
    renderProblems();
  }
  if (focus && small() && showSide) {
    layout('closeSide');
    cssSettings();
    rail();
  }
  if (focus) {
    later();
    // Complete all tab UI writes before focus synchronises layout.
    if (f) view.focus();
  }
}
const recent = [],
  ahead = [];
function position(pos) {
  if (!current) return;
  return {
    file: current,
    range: pos == null ? view.state.selection.main : EditorSelection.cursor(pos),
  };
}
function samePlace(a, b) {
  return a && b && a.file === b.file && a.range.eq(b.range);
}
function mapHistory(file, changes) {
  for (const stack of [recent, ahead])
    for (const point of stack) if (point.file === file) point.range = point.range.map(changes);
}
function refreshNavigation() {
  const here = position();
  // Closing a tab or moving the caret can bring us to a saved location.
  $('#tabTools [data-act="back"]').toggleAttribute(
    'disabled',
    recent.every((p) => samePlace(here, p)),
  );
  $('#tabTools [data-act="forward"]').toggleAttribute(
    'disabled',
    ahead.every((p) => samePlace(here, p)),
  );
}
function pushPlace(stack, point) {
  if (!point || samePlace(point, stack.at(-1))) return;
  stack.push(point);
  if (stack.length > 100) stack.shift();
}
// Only deliberate jumps start a new branch. Restoring a tab, stepping the
// debugger and replaying history can still use activate and jump directly.
function visit(file, from, to = from, origin = position()) {
  if (!file || !files.includes(file)) return;
  if (file !== current || from == null) activate(file);
  if (from != null) jump(from, to);
  if (samePlace(origin, position())) return;
  pushPlace(recent, origin);
  ahead.length = 0;
  refreshNavigation();
}
function openDefinition(item, origin) {
  if (item.library && item.path) {
    dialog(
      item.path + ' · ' + item.line + '    /    Read only',
      ui('library'),
      'source',
    );
    const reader = E.openReference($('#library-reader'), item);
    modal.addEventListener(
      'close',
      () => {
        reader?.destroy();
        view?.focus();
      },
      { once: true },
    );
    return;
  }
  visit(item.file, item.pos, item.pos, position(origin));
}
function navigate(stack, back) {
  const here = position();
  while (stack.length) {
    const place = stack.pop();
    if (samePlace(here, place)) continue;
    pushPlace(back, here);
    if (place.file !== current) activate(place.file);
    jump(place.range.anchor, place.range.head);
    break;
  }
  refreshNavigation();
}
function closeTab(i) {
  const [p] = tabs.splice(i, 1);
  if (current?.path === p) activate(fileBy(tabs[Math.min(i, tabs.length - 1)]));
  else {
    release(fileBy(p));
    renderTabs();
    later();
  }
}
function jump(from, to = from) {
  if (!current) return;
  if (small() && showSide) displaySide(side);
  const limit = view.state.doc.length;
  view.focus();
  view.dispatch({
    selection: { anchor: Math.min(from, limit), head: Math.min(to, limit) },
    effects: E.EditorView.scrollIntoView(Math.min(from, limit), { y: 'center' }),
  });
}
const paintMap = installMinimap($('#minimap'), () => ({
  view: current && view,
  analysis: current && currentAnalysis(),
  colour: prefs.colour,
}));
// Cancel page zoom only for gestures over the focused source editor.
// Accumulate tiny trackpad deltas after the first step so a single gesture
// doesn't race through every size. A mouse notch always takes one step.
let zoomTime = -Infinity,
  zoomDirection = 0,
  zoomPixels = 0;
$('#editor').addEventListener(
  'wheel',
  (event) => {
    if (
      !(event.ctrlKey || (isMac && event.metaKey)) ||
      !event.deltaY ||
      event.defaultPrevented ||
      !view?.hasFocus
    )
      return;
    event.preventDefault();
    const direction = Math.sign(event.deltaY);
    const continuing = event.timeStamp - zoomTime < 180 && direction === zoomDirection;
    zoomTime = event.timeStamp;
    zoomDirection = direction;
    if (continuing && event.deltaMode === WheelEvent.DOM_DELTA_PIXEL) {
      zoomPixels += Math.abs(event.deltaY);
      if (zoomPixels < 32) return;
    }
    zoomPixels = 0;
    const size = prefs.font + direction;
    if (!fontSizes.includes(size)) return;
    prefs.font = size;
    applyFont();
    view.requestMeasure();
    paintMap();
    later();
  },
  { passive: false },
);
$('#resize').onpointerdown = (e) => {
  const railWidth = $('#rail').clientWidth;
  let frame;
  const move = (e) => {
    prefs.sidebar = Math.max(185, Math.min(innerWidth * 0.48, e.clientX - railWidth));
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        document.documentElement.style.setProperty('--sidebar', prefs.sidebar + 'px');
        view?.requestMeasure();
      });
  };
  const finish = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    later();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
};
let contextRow;
function hide() {
  contextRow?.classList.remove('context-target');
  contextRow = null;
  pop.removeAttribute('data-context');
  pop.removeAttribute('aria-label');
  if (menuSource?.parentElement === menubar) menuSource.ariaExpanded = 'false';
  pop.hidden = true;
  menuSource = null;
}
function popup(anchor, items, context) {
  if (menuSource === anchor && !pop.hidden) {
    hide();
    return;
  }
  hide();
  menuSource = anchor;
  const r = anchor.getBoundingClientRect?.() || anchor;
  const topLevel = anchor.parentElement === menubar;
  if (topLevel) anchor.ariaExpanded = 'true';
  // Keep the other menu headings reachable even in a short window.
  pop.style.maxHeight = topLevel ? Math.max(0, innerHeight - r.bottom - 10) + 'px' : '';
  const fixed = typeof items === 'string';
  const fields = fixed
    ? (items === 'runMenu' ? [web.full(), local, runner.native, runner.hasCompiler] : [])
    : items.flatMap((item) => item ? [item[0], item[1], item[2], item[3]] : ['']);
  pop.innerHTML = ui('menu', fixed ? items : '', web.isProject(), fields);
  if (isMac) {
    for (const key of pop.querySelectorAll('kbd')) key.textContent = shortcut(key.textContent);
  }
  if (context) {
    pop.dataset.context = '';
    pop.setAttribute('aria-label', context.title || 'Editor actions');
    contextRow = context.row;
    contextRow?.classList.add('context-target');
    if (context.title) pop.insertAdjacentHTML('afterbegin', ui('menuTarget', context.title, context.mark));
  }
  pop.hidden = false;
  pop.scrollTop = 0;
  pop.style.left = Math.max(5, Math.min(r.left, innerWidth - pop.offsetWidth - 6)) + 'px';
  pop.style.top = Math.max(6, Math.min(r.bottom + 4, innerHeight - pop.offsetHeight - 6)) + 'px';
}
function dialog(title, content, cls = '') {
  hide();
  modal.className = cls;
  modal.innerHTML = ui('dialogTitle', title) + content;
  if (!modal.open) modal.showModal();
}
function ask(title, label, value, submit, fn) {
  dialog(title, ui('ask', label, value, submit));
  const a = $('#answer');
  a.select();
  $('dialog form').onsubmit = (e) => {
    e.preventDefault();
    const err = fn(a.value.trim());
    if (err) $('#err').textContent = err;
    else {
      modal.close();
      view?.focus();
    }
  };
}
function renameSymbol(hit) {
  E.hidePopups(view);
  const target = hit?.item;
  let plan;
  try {
    plan = planSymbolRename(files, target, E.analysis);
  } catch (e) {
    toast(e.message);
    return;
  }
  if (!plan.ranges.get(current)?.some((r) => r.from === hit.from)) {
    toast('Could not verify this reference.');
    return;
  }
  const count = [...plan.ranges.values()].reduce((n, hits) => n + hits.length, 0);
  const n = plan.ranges.size;
  const summary =
    count + ' occurrence' + (count === 1 ? '' : 's') + ' in ' + n + ' file' + (n === 1 ? '' : 's');
  ask('Rename symbol', 'New name for ' + target.name, target.name, 'Rename', (name) => {
    let changes;
    try {
      changes = plan.prepare(name);
    } catch (e) {
      return e.message;
    }
    if (!changes) return;
    refactor.apply(view, changes);
    toast('Renamed ' + summary);
  });
  modal.className = 'symbol-rename';
  const input = $('#answer');
  input.spellcheck = false;
  input.oninput = () => ($('#err').textContent = '');
  $('#err').setAttribute('role', 'alert');
  const rows = [...plan.ranges].flatMap(([file, hits]) => [file.path, hits.length]);
  $('#err').insertAdjacentHTML('beforebegin', ui('renameList', summary, plan.warning, rows));
}
function renameAtCursor(editor, pos = editor.state.selection.main.head) {
  const service = editor.state.facet(symbolActions);
  if (!service) return toast('Choose a Blood symbol to rename.');
  service.rename(editor, service.symbol(editor.state, pos) || null);
}
function picker(mode) {
  const list =
    mode === 'symbols'
      ? (currentAnalysis()?.outline || []).map((o) => ({
          name: o.name,
          right: 'Line ' + o.line,
          glyph: o.kind,
          select: () => visit(current, o.pos),
        }))
      : files.map((f) => ({
          name: base(f.path),
          right: f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '',
          glyph: f.path,
          select: () => visit(f),
        }));
  dialog(
    mode === 'symbols' ? 'Go to symbol' : 'Go to file',
    ui('picker'),
    'picker',
  );
  const q = $('#filter'),
    box = $('#choices');
  let chosen = 0,
    shown = list;
  function refresh() {
    box.innerHTML = ui('choices', mode === 'symbols', shown.flatMap((r) => [r.glyph, r.name, r.right]));
    $('#choices .selected')?.scrollIntoView({ block: 'nearest' });
  }
  const go = (i) => {
    if (shown[i]) {
      modal.close();
      shown[i].select();
    }
  };
  q.oninput = () => {
    const query = q.value.toLowerCase();
    shown = list.filter((r) =>
      (r.search ??= (r.right + '/' + r.name).toLowerCase()).includes(query),
    );
    chosen = 0;
    refresh();
  };
  q.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      go(chosen);
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!shown.length) return;
      box.children[chosen].classList.remove('selected');
      chosen = (chosen + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      box.children[chosen].classList.add('selected');
      box.children[chosen].scrollIntoView({ block: 'nearest' });
    }
  };
  box.onclick = (e) => go(e.target.closest('[data-choice]')?.dataset.choice);
  refresh();
  q.focus();
}
function configure() {
  dialog('Editor settings', ui('settings', prefs.colour, prefs.font, prefs.indent,
    prefs.formatOnSave, prefs.lines, prefs.wrap, prefs.minimap, prefs.motion, prefs.buttonSounds));
  for (const field of all('[data-pref]'))
    field.onchange = () => {
      prefs[field.dataset.pref] =
        field.type === 'checkbox'
          ? field.checked
          : field.dataset.pref === 'colour'
            ? field.value
            : Number(field.value);
      applySettings();
    };
}
function help() {
  dialog('Bloide for Blood', shortcut(ui('help')));
}
const parentDir = (p) => p.substring(0, p.lastIndexOf('/'));
const inside = (path, dir) => path === dir || path.startsWith(dir + '/');
const childPath = (dir, name) => (dir && !name.includes('/') ? dir + '/' + name : name);
function expandPath(dir) {
  while (dir) {
    collapsed.delete(dir);
    dir = parentDir(dir);
  }
  collapsed.delete('');
}
function selectName() {
  const box = $('#answer');
  box.setSelectionRange(box.value.lastIndexOf('/') + 1, box.value.length);
}
function changeFile(f, dir, duplicate) {
  const create = !f;
  const name = duplicate
    ? base(duplicate.path).replace(/(\.[^.]*)?$/, '-copy$1')
    : 'untitled.blood';
  ask(
    f ? 'Rename file' : duplicate ? 'Duplicate file' : 'New file',
    'File name or path',
    f?.path || childPath(dir ?? 'src', name),
    create ? 'Create' : 'Rename',
    (input) => {
      const p = childPath(dir, input);
      const err = validatePath(p, files, folders, f);
      if (err) return err;
      if (p === f?.path) return;
      invalidateProblems();
      if (create) {
        f = {
          path: p,
          text: duplicate?.text || '',
          dirty: true,
          eol: duplicate?.eol,
          bom: duplicate?.bom,
        };
        files.push(f);
      } else {
        const parent = parentDir(f.path);
        if (parent) folders.add(parent);
        tabs = tabs.map((t) => (t === f.path ? p : t));
        const previousWeb = E.webLanguage(f.path),
          wasBlood = E.isBlood(f.path),
          wasManifest = E.isManifest(f.path);
        f.path = p;
        f.dirty = true;
        if (previousWeb !== E.webLanguage(p) || wasBlood !== E.isBlood(p) || wasManifest !== E.isManifest(p)) {
          release(f);
          delete f.state;
          if (current === f) current = null;
        }
      }
      expandPath(parentDir(p));
      treeState = null;
      visit(f);
      showMatches();
    },
  );
  if (dir !== undefined || f) selectName();
}
function changeFolder(dir, rename = false) {
  const parent = rename ? parentDir(dir) : dir;
  ask(
    rename ? 'Rename folder' : 'New folder',
    'Folder name or path',
    rename ? dir : childPath(parent, 'new-folder'),
    rename ? 'Rename' : 'Create',
    (input) => {
      const path = childPath(parent, input);
      if (rename) {
        if (dir === path) return;
        const plan = planRename(dir, path, files, folders);
        if (plan.error) return plan.error;
        invalidateProblems();
        const move = (p) => remap(p, dir, path);
        tabs = tabs.map(move);
        collapsed = new Set([...collapsed].map(move));
        if (searchDir) searchDir = move(searchDir);
        folders = plan.folders;
        if (parent) folders.add(parent);
        for (const [file, next] of plan.paths) {
          file.path = next;
          file.dirty = true;
        }
      } else {
        const err = validatePath(path, files, folders);
        if (err) return err;
        folders.add(path);
      }
      expandPath(parentDir(path));
      tree();
      if (rename) {
        renderTabs();
        checkNow();
        showMatches();
      }
      const node = [...$('#tree').querySelectorAll('[data-dir]')].find(
        (row) => row.dataset.dir === path,
      );
      node?.scrollIntoView({ block: 'nearest' });
      later();
    },
  );
  selectName();
}
function removeItem(file, dir) {
  const victims = file ? [file] : files.filter((f) => inside(f.path, dir));
  const path = file?.path || dir;
  const detail = file
    ? ''
    : ' and its ' + victims.length + (victims.length === 1 ? ' file' : ' files');
  dialog(
    file ? 'Remove file?' : 'Remove folder?',
    ui('remove', path, detail),
  );
  $('#confirm').onclick = () => {
    modal.close();
    invalidateProblems();
    const removed = new Set(victims);
    const paths = new Set(victims.map((f) => f.path));
    if (!file) {
      for (const set of [folders, collapsed])
        for (const p of set) if (inside(p, dir)) set.delete(p);
      if (inside(searchDir, dir)) searchDir = '';
    }
    const parent = parentDir(path);
    if (parent) folders.add(parent);
    files = files.filter((f) => !removed.has(f));
    for (const stack of [recent, ahead])
      for (let i = stack.length - 1; i >= 0; i--)
        if (removed.has(stack[i].file)) stack.splice(i, 1);
    tabs = tabs.filter((p) => !paths.has(p));
    if (removed.has(current)) activate(fileBy(tabs.at(-1)));
    else {
      for (const f of victims) release(f);
      tree();
      renderTabs();
      checkNow();
    }
    showMatches();
    later();
  };
}
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type })),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
const contents = (f) =>
  (f.bom ? '\uFEFF' : '') + (f.eol === 'CRLF' ? f.text.replace(/\n/g, '\r\n') : f.text);
function formatDocument(quiet = false, selection = false) {
  const analysis = currentAnalysis();
  if (!analysis || analysis.limit) {
    if (!quiet) toast(analysis ? 'File too large to format' : 'Open a Blood file to format it');
    return 'skipped';
  }
  const ranges = selection ? view.state.selection.ranges.filter((r) => !r.empty) : null;
  if (selection && !ranges.length) return toast('Select some code to format');
  const changes = formatEdits(analysis.src, prefs.indent, E.isManifest(current.path), ranges);
  if (!changes?.length) {
    if (!quiet)
      toast(
        changes ? 'No formatting changes' : 'Could not safely format this file. Check its syntax.',
      );
    return changes ? 'unchanged' : 'skipped';
  }
  E.hidePopups(view);
  view.dispatch({
    changes,
    userEvent: 'input.format',
  });
  if (!quiet) toast(selection ? 'Formatted selection' : 'Formatted ' + base(current.path));
  return 'changed';
}
async function formatProject() {
  const snapshot = files
    .filter((f) => E.isBlood(f.path))
    .map((file) => ({
      file,
      path: file.path,
      text: file.text,
    }));
  if (!snapshot.length) return toast('No Blood files to format');
  const indent = prefs.indent;
  const changes = new Map();
  let skipped = 0,
    last = performance.now();
  for (const { file, path, text } of snapshot) {
    const edits = formatEdits(text, indent, E.isManifest(path));
    if (!edits) skipped++;
    else if (edits.length) changes.set(file, edits);
    if (performance.now() - last > 16) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      last = performance.now();
    }
  }
  // Don't mix a newer edit or an imported project into this undo group.
  const live = files.filter((f) => E.isBlood(f.path));
  if (
    live.length !== snapshot.length ||
    snapshot.some(
      ({ file, path, text }, i) => file !== live[i] || file.path !== path || file.text !== text,
    )
  )
    return toast('Project changed. Format again to include the latest edits.');
  if (changes.size) {
    if (!current) activate(changes.keys().next().value);
    E.hidePopups(view);
    refactor.apply(view, changes, 'input.format');
    view.focus();
  }
  const count = changes.size;
  toast(
    (count ? 'Formatted ' + count + (count === 1 ? ' file' : ' files') : 'No formatting changes') +
      (skipped ? ' · ' + skipped + ' skipped' : ''),
  );
}
function save() {
  const format = current && prefs.formatOnSave && E.isBlood(current.path) &&
    (current.dirty || !web.full()) && formatDocument(true);
  const dirty = current?.dirty;
  if (current) current.dirty = false;
  if (!persist(true)) {
    if (current) current.dirty = dirty;
    return;
  }
  renderTabs();
  if (format === 'changed') toast('Formatted and saved locally');
  else if (format === 'skipped') toast('Saved locally without formatting');
  else toast('Saved locally');
}
function downloadFile(f) {
  if (!f) return toast('Open a file to download it');
  if (f.binary) download(base(f.path), decode(f.binary), 'application/wasm');
  else download(base(f.path), contents(f), 'text/plain;charset=utf-8');
  toast('Downloading ' + base(f.path));
}
function archive(dir = '') {
  if (!files.length && !folders.size) {
    toast('No files to export');
    return;
  }
  const entries = Object.create(null);
  const offset = dir ? parentDir(dir).length + (dir.includes('/') ? 1 : 0) : 0;
  for (const folder of folders)
    if (!dir || inside(folder, dir)) entries[folder.slice(offset) + '/'] = new Uint8Array();
  for (const f of files)
    if (!dir || inside(f.path, dir)) entries[f.path.slice(offset)] = f.binary ? decode(f.binary) : strToU8(contents(f));
  download((dir ? base(dir) : project) + '.zip', zipSync(entries), 'application/zip');
  toast(dir ? 'Downloading ' + dir : 'Downloading project');
}
async function loadFiles(input, folder) {
  const chosen = [...input.files];
  input.value = '';
  if (!chosen.length) return;
  const reserved = folder ? new Set() : directories(files, folders);
  const added = [];
  let skipped = 0,
    total = 0;
  for (const blob of chosen) {
    let path = folder ? blob.webkitRelativePath.split('/').slice(1).join('/') : blob.name;
    if (
      !valid(path) ||
      blob.size > 8 * 1024 * 1024 ||
      total + blob.size > 16000000 ||
      added.length >= 500 ||
      (folder &&
        (!/\.(blood|html?|css|txt|md|json|toml|lock|wasm|m?js|svg|webmanifest)$/i.test(path) ||
          /(^|\/)(node_modules|\.git|\.blood)\//.test(path)))
    ) {
      skipped++;
      continue;
    }
    try {
      const data = new Uint8Array(await blob.arrayBuffer());
      const binary = /\.wasm$/i.test(path);
      if (binary && !WebAssembly.validate(data)) throw Error('Invalid WebAssembly');
      const content = binary ? 'WebAssembly module · ' + data.length + ' bytes' :
        new TextDecoder('utf-8', { fatal: true }).decode(data);
      if (content.includes('\0')) {
        skipped++;
        continue;
      }
      total += data.length;
      const stem = path.replace(/(\.[^./]*)?$/, ''),
        ext = path.slice(stem.length);
      let i = 2;
      while (reserved.has(path) || (!folder && fileBy(path)) || added.some((f) => f.path === path))
        path = stem + '-' + i++ + ext;
      added.push({
        path,
        binary: binary ? encode(data) : undefined,
        text: content.replace(/\r\n?/g, '\n'),
        eol: content.includes('\r\n') ? 'CRLF' : 'LF',
        bom: data[0] === 239 && data[1] === 187 && data[2] === 191,
      });
    } catch {
      skipped++;
    }
  }
  if (!added.length) {
    toast('No supported UTF-8 files found');
    return;
  }
  function apply() {
    invalidateProblems();
    if (folder) {
      web.close();
      runner.reset();
      recent.length = ahead.length = 0;
      folders.clear();
      searchDir = '';
      usage = null;
      files = added;
      tabs = [];
      project = chosen[0].webkitRelativePath.split('/')[0] || 'Workspace';
      collapsed.clear();
    } else files.push(...added);
    const first = added.find((f) => base(f.path) === 'main.blood') || added[0];
    if (folder) activate(first);
    else visit(first);
    if (folder && web.isProject() && !(local && web.full())) web.open();
    showMatches();
    persist();
    if (skipped) toast('Skipped ' + skipped + ' unsupported or oversized files');
  }
  if (folder && (files.length || folders.size)) {
    dialog('Open folder?', ui('openFolder'));
    $('#confirm').onclick = () => {
      modal.close();
      apply();
    };
  } else apply();
}
$('#openfiles').onchange = (e) => loadFiles(e.target, false);
$('#openfolder').onchange = (e) => loadFiles(e.target, true);
window.ondragover = (e) => {
  e.preventDefault();
};
window.addEventListener(
  'drop',
  (e) => {
    if (e.dataTransfer?.files.length) {
      e.preventDefault();
      e.stopPropagation();
      loadFiles({ files: e.dataTransfer.files }, false);
    }
  },
  true,
);

const menus = new Set(['File', 'Edit', 'View', 'Help', 'saveOptions', 'more', 'runMenu']);
for (const button of menubar.children) {
  button.addEventListener('pointerenter', (event) => {
    if (
      event.pointerType === 'touch' ||
      menuSource?.parentElement !== menubar ||
      menuSource === button
    )
      return;
    const focused = document.activeElement === menuSource;
    popup(button, button.dataset.act);
    if (focused) button.focus({ preventScroll: true });
  });
}
const editActions = {
  format: () => formatDocument(),
  formatSelection: () => formatDocument(false, true),
  renameSymbol: renameAtCursor,
  undo: E.undo,
  redo: E.redo,
  find: E.openSearchPanel,
  selectAll: E.selectAll,
  comment: E.toggleLineComment,
  fold: E.foldAll,
  unfold: E.unfoldAll,
  indent: E.indentMore,
  outdent: E.indentLess,
};
function newProject() {
  dialog('New Blood project', ui('project'));
  $('#projectName').select();
  let template = 'console';
  for (const button of all('[data-template]')) {
    button.onclick = () => {
      const old = template;
      template = button.dataset.template;
      for (const option of all('[data-template]')) option.ariaPressed = String(option === button);
      const field = $('#projectName');
      const [message, name] = ui('chooseTemplate', old, template, field.value, local).split('\n');
      field.value = name;
      const note = $('.web-note');
      note.hidden = !message;
      note.textContent = message;
      field.select();
    };
  }
  $('dialog form').onsubmit = (e) => {
    e.preventDefault();
    const name = $('#projectName').value.trim();
    if (!E.validName(name)) {
      $('#err').textContent = 'Use a lowercase Blood name, such as hello_world';
      return;
    }
    const source = `namespace ${name}

pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    std.sys.Stdio.write_out("Hello, Blood!\\n")?
}
`;
    const manifest = `Package {
    name: "${name}"
    version: "0.1.0"
    entry: "${name}.main"
}
`;
    modal.close();
    web.close();
    runner.reset();
    recent.length = ahead.length = 0;
    reported = [];
    usage = null;
    project = name;
    searchDir = '';
    folders.clear();
    const webApp = template !== 'console';
    files = webApp ? webFiles(name, template) : [
      { path: 'src/main.blood', text: source, caret: source.indexOf('Hello') },
    ];
    tabs = template === 'islands' ? ['index.html', 'style.css', 'examples/todo/todo.blood', 'examples/counter/counter.blood', configName] :
      files.slice(0, 3).map((f) => f.path);
    if (!webApp || template === 'web') files.push({ path: 'package.blood', text: manifest });
    layout('project');
    collapsed.clear();
    activate(files[0]);
    drawSide();
    if (webApp && !(local && ['server', 'site'].includes(template))) web.open();
    persist();
  };
}
function revealSource(path, line, from, { record = true } = {}) {
  const file = fileBy(path);
  if (!file) return;
  const origin = position();
  if (file !== current) activate(file);
  const target = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, line || 1)));
  const pos =
    from >= target.from && from <= target.to ? from : target.from + target.text.search(/\S|$/);
  if (record) visit(file, pos, pos, origin);
  else jump(pos);
}
const web = installWeb({
  ui, download, toast,
  read: () => ({ files, project }),
  ensureActive() {
    if (!current) activate(fileBy('index.html') || fileBy(configName) || files[0]);
    if (small() && showSide) displaySide(side);
  },
  resize() {
    later();
    requestAnimationFrame(() => {
      view?.requestMeasure();
      paintMap();
    });
  },
});
const runner = installRunner({
  web,
  ui,
  dialog,
  toast,
  read: () => ({ files, project, current, view, syntaxReady: !result.list.length }),
  navigate: revealSource,
  checking(active) {
    checkingTypes = active;
    status();
  },
  report(list, reveal = true) {
    reported = list;
    const first = list[0];
    if (first && reveal) revealSource(first.path, first.line, first.from);
    checkNow();
  },
  showPanel(visible) {
    if (visible) {
      layout('terminal');
      renderProblems();
      if (small() && showSide) displaySide(side);
    }
    rail();
    requestAnimationFrame(() => {
      view?.requestMeasure();
      paintMap();
    });
  },
});
const actions = {
  ...runner.actions,
  ...web.actions,
  webDocs: () => showWebGuide({ dialog, open: openDefinition, local }),
  formatProject,
  project: newProject,
  open: () => $('#openfiles').click(),
  openFolder: () => $('#openfolder').click(),
  save: () => {
    save();
    view?.focus();
  },
  downloadFile: () => downloadFile(current),
  archive: () => archive(),
  new: () => changeFile(),
  newFolder: () => changeFolder(''),
  rename: () => changeFile(current),
  close: () => current && closeTab(tabs.indexOf(current.path)),
  files: () => displaySide('files'),
  search: () => displaySide('search', true),
  clearScope: () => {
    searchDir = '';
    displaySide('search', true);
  },
  snips: () => displaySide('snips'),
  collapse: () => {
    collapsed = directories(files, folders);
    tree();
  },
  outline: () => {
    layout('outline');
    renderOutline();
  },
  case: () => {
    usage = null;
    layout('case');
    showMatches();
  },
  sidebar: () => displaySide(side),
  issues: () => {
    layout('issues');
    rail();
    if (issuePanel) runner.hide();
    renderProblems();
    if (current) view.focus();
  },
  back: () => navigate(recent, ahead),
  forward: () => navigate(ahead, recent),
  quick: () => picker('file'),
  symbols: () => picker('symbols'),
  zen: () => {
    layout('zen');
    cssSettings();
    renderTabs();
    view?.focus();
  },
  wrap: () => {
    prefs.wrap = !prefs.wrap;
    applySettings();
  },
  map: () => {
    prefs.minimap = !prefs.minimap;
    applySettings();
  },
  goto: () =>
    current &&
    ask('Go to line', 'Line number (1 to ' + view.state.doc.lines + ')', '', 'Go', (s) => {
      const n = Number(s);
      if (!Number.isInteger(n) || n < 1 || n > view.state.doc.lines) return 'Line outside the file';
      visit(current, view.state.doc.line(n).from);
    }),
  spaces: (b) =>
    popup(
      b,
      [2, 4, 8].map((n) => ['indent' + n, n + ' spaces', '', n === prefs.indent ? 'Check' : null]),
    ),
  eol: () => {
    if (current) {
      current.eol = current.eol === 'CRLF' ? 'LF' : 'CRLF';
      current.dirty = true;
      renderTabs();
      status();
      later();
    }
  },
  dismiss: () => modal.close(),
  settings: configure,
  help,
  licences: () =>
    dialog('Open-source licences', ui('licences', $('#notices').textContent)),
};
for (const n of [2, 4, 8])
  actions['indent' + n] = () => {
    prefs.indent = n;
    applySettings();
  };
function dispatch(a, b) {
  if (menus.has(a)) {
    popup(b, a);
    return;
  }
  hide();
  if (editActions[a] && current) {
    view.focus();
    editActions[a](view);
  } else actions[a]?.(b);
}
function revealFile(f) {
  expandPath(parentDir(f.path));
  displaySide('files', true);
  const el = $('#tree [data-file="' + files.indexOf(f) + '"]');
  el?.scrollIntoView({ block: 'nearest' });
  el?.focus({ preventScroll: true });
}
function keepTabs(keep, fallback) {
  tabs = keep;
  activate(fileBy(tabs.includes(current?.path) ? current.path : fallback));
}
function workspaceMenu(target) {
  const tab = target.closest('#tabs .tab');
  const row = target.closest('#tree .node');
  const explorer = side === 'files' && target.closest('#side');
  if (!tab && !explorer && !target.closest('#tabs')) return;
  const opener =
    target.closest('button') ||
    row?.querySelector('button') ||
    tab?.querySelector('button') ||
    target;
  const items = [];
  const add = (id, label, icon, fn, key = '') => items.push([id, label, key, icon, fn]);
  const separator = () => items.push(null);
  const copyPath = (path) =>
    add('copyPath', 'Copy relative path', 'Copy', async () => {
      if (await copyText(path, toast)) toast('Copied ' + path);
    });
  const fileButton = (tab || row)?.querySelector('[data-file]');
  const f = fileButton && files[fileButton.dataset.file];
  if (f) {
    const { path } = f;
    if (tab) {
      const index = tabs.indexOf(path);
      add(
        'closeOne',
        'Close tab',
        'X',
        () => closeTab(tabs.indexOf(path)),
        current === f ? 'Alt W' : '',
      );
      if (tabs.length > 1)
        add('closeOthers', 'Close other tabs', 'Files', () => keepTabs([path], path));
      if (index + 1 < tabs.length)
        add('closeRight', 'Close tabs to the right', 'ArrowRight', () =>
          keepTabs(tabs.slice(0, index + 1), path),
        );
      if (tabs.length > 1) add('closeAll', 'Close all tabs', 'ChevronsDownUp', () => keepTabs([]));
      separator();
      add('reveal', 'Reveal in Explorer', 'FolderOpen', () => revealFile(f));
    } else {
      add('openOne', 'Open', 'FileText', () => visit(f));
      add('duplicate', 'Duplicate', 'Files', () => changeFile(null, parentDir(path), f));
    }
    add('renameOne', 'Rename', 'Pencil', () => changeFile(f, parentDir(path)));
    copyPath(path);
    add('downloadOne', 'Download', 'Download', () => downloadFile(f));
    if (!tab) {
      separator();
      add('remove', 'Remove from workspace', 'Trash2', () => removeItem(f));
    }
    return { opener, items, title: path, mark: 'file', row: tab || row };
  }
  if (!explorer) {
    add('new', 'New file', 'FilePlus', () => changeFile());
    add('quick', 'Go to file', 'Search', actions.quick, 'Ctrl P');
    if (tabs.length) add('closeAll', 'Close all tabs', 'X', () => keepTabs([]));
    return { opener, items, title: project, mark: 'Files' };
  }
  const dir = row?.dataset.dir || '';
  add('newIn', 'New file', 'FilePlus', () => changeFile(null, dir));
  add('newFolder', 'New folder', 'FolderPlus', () => changeFolder(dir));
  separator();
  const closed = collapsed.has(dir);
  add(
    'toggleFolder',
    closed ? 'Expand folder' : 'Collapse folder',
    closed ? 'ChevronRight' : 'ChevronDown',
    () => {
      if (closed) collapsed.delete(dir);
      else collapsed.add(dir);
      tree();
    },
  );
  add('findIn', dir ? 'Find in folder' : 'Search project', 'FileSearch', () => {
    searchDir = dir;
    usage = null;
    query = '';
    displaySide('search', true);
  });
  if (dir) {
    add('renameDir', 'Rename', 'Pencil', () => changeFolder(dir, true));
    copyPath(dir);
    add('folderZip', 'Download folder as ZIP', 'Archive', () => archive(dir));
    separator();
    add('remove', 'Remove from workspace', 'Trash2', () => removeItem(null, dir));
  } else {
    add('openFolder', 'Open folder', 'FolderOpen', actions.openFolder);
    add('formatProject', 'Format project', 'Code', formatProject);
    add('archive', 'Export project as ZIP', 'Archive', actions.archive);
  }
  return {
    opener,
    items,
    title: dir || project,
    mark: dir ? 'FolderOpen' : 'Package',
    row,
  };
}
const openRowMenu = installContextMenu({
  read: () => current && view,
  format: editActions.format,
  formatSelection: editActions.formatSelection,
  formatProject,
  popup,
  hide,
  toast,
  findUsages,
  getFix: E.getFix,
  symbols,
  workspaceMenu,
});
document.addEventListener('pointerdown', (e) => {
  if (!pop.contains(e.target) && !menuSource?.contains?.(e.target)) hide();
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) {
    if (e.target === modal && e.clientX < modal.getBoundingClientRect().left) modal.close();
    return;
  }
  const d = b.dataset;
  if (d.act && prefs.buttonSounds && prefs.colour === 'blood dracula') playButton(b);
  if (d.act) dispatch(d.act, b);
  if ('dir' in d) {
    if (collapsed.has(d.dir)) collapsed.delete(d.dir);
    else collapsed.add(d.dir);
    tree();
  }
  if ('file' in d) visit(files[d.file]);
  if ('close' in d) closeTab(Number(d.close));
  if ('more' in d) openRowMenu(b);
  if ('hit' in d) {
    const m = results[d.hit];
    visit(m.file, m.from, m.to);
  }
  if ('symbol' in d) {
    const target = symbols().at(Number(d.symbol));
    if (target) visit(current, target.pos);
  }
  if ('issue' in d) {
    const problem = result.list[Number(d.issue)];
    if (problem?.path) revealSource(problem.path, problem.line, problem.from);
    else if (problem) visit(current, problem.from);
  }
  if ('pos' in d) visit(current, Number(d.pos));
  if ('snippet' in d) {
    if (!current) {
      toast('Open a file to insert a snippet');
      return;
    }
    E.insertSnippet(view, E.snippets[d.snippet][2]);
    view.focus();
    if (small()) displaySide(side);
  }
});
window.addEventListener(
  'keydown',
  (e) => {
    const command = e.ctrlKey || e.metaKey;
    // Keep normal typing, composition and unmodified editor keys off the UI path.
    if (e.isComposing || (!command && !e.altKey && e.key !== 'Escape' && !/^F\d+$/.test(e.key)))
      return;
    const row = e.key === 'F2' && view && e.target.closest?.('#outline [data-symbol]');
    const escape = e.key === 'Escape';
    const action = ui('shortcut', e.key.toLowerCase(), e.code, command, e.shiftKey, e.altKey,
      e.repeat, modal.open, e.code === 'KeyF' && !!view?.hasFocus, !!row, runner.paused,
      !pop.hidden, zen, issuePanel, escape && showSide && small());
    if (!action) return;
    if (escape) {
      // Preserve Escape propagation for open editor panels and focus restoration.
      if (action === 'dismissMenu') hide();
      else actions[action]();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (action === 'renameOutline') renameAtCursor(view, symbols().at(Number(row.dataset.symbol)).pos);
    else if (action !== 'handled') dispatch(action);
  },
  true,
);
let lastWidth = innerWidth;
window.addEventListener('resize', () => {
  if (pop.hasAttribute('data-context')) hide();
  if (small() && lastWidth > 740 && showSide) displaySide(side);
  lastWidth = innerWidth;
  outlineCapacity = Math.ceil((innerHeight * 0.39) / rowHeight) + 12;
  visibleSymbols();
  paintMap();
});
installTabs($('#tabs'), {
  reorder(from, to) {
    tabs.splice(to, 0, tabs.splice(from, 1)[0]);
    renderTabs(false);
    later();
  },
  close: closeTab,
  activate: (index) => visit(fileBy(tabs[index])),
});
const pulseButton = $('#heartbeat');
function syncAltar() {
  const altar = $('#altar');
  if (!altar) return;
  altar.title = pulseButton.title;
  altar.disabled = pulseButton.disabled;
  altar.setAttribute('aria-label', pulseButton.title + ' in Explorer');
  altar.setAttribute('aria-pressed', pulseButton.getAttribute('aria-pressed'));
}
// Reopening the Explorer must not start a second, offset pulse.
function alignHearts() {
  const clock = pulseButton
    .getAnimations({ subtree: true })
    .find((a) => a.animationName === 'heart-throb');
  if (clock?.startTime == null) return;
  for (const anim of $('#altar')?.getAnimations({ subtree: true }) ?? []) {
    if (anim.animationName === 'systole' || anim.animationName === 'contraction')
      anim.startTime = clock.startTime;
  }
}
const secrets = installSecrets($('#empty .citadel'), () => prefs);
installPulse(pulseButton);
new MutationObserver(syncAltar).observe(pulseButton, {
  attributes: true,
  attributeFilter: ['aria-pressed', 'disabled'],
});
cssSettings();
drawSide();
activate(fileBy(cached?.active) || fileBy(tabs[0]), false);
if (cached?.preview && current && web.isProject() && !(local && web.full())) web.open();
// The untouched example is known good. Keep the compiler lazy for visitors
// who only want to explore it, but recheck a restored project on load.
if (
  cached &&
  (files.length !== Object.keys(demo).length || files.some((f) => demo[f.path] !== f.text))
)
  runner.scheduleCheck();
if (!small()) view?.focus();
if (!cached) {
  if (local) initialProject().then((workspace) => {
    if (workspace && !files.some((f) => f.dirty)) {
      files = workspace.files;
      project = workspace.project;
      tabs = files.slice(0, 4).map((f) => f.path);
      collapsed.clear();
      activate(files[0]);
      drawSide();
      toast('Local project loaded. Press Run to start.');
    }
    persist();
  }).catch((e) => toast(e.message));
  else persist();
}
