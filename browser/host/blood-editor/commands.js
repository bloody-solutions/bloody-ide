import { selectAll, Span } from './session.js';
import { editorPanel, complete } from './popups.js';

export function foldAll(view) {
  view.state.folds = new Set(view.state.structure?.folds.keys() || []);
  view.draw(true);
}
export function unfoldAll(view) {
  view.state.folds.clear();
  view.draw(true);
}
// The Blood command planner returns five words per changed range. Materialise
// only the insert text and the selection shape used by the DOM adapter.
function command(view, op, userEvent) {
  const {doc, selection, prefs, readOnly} = view.state;
  if (readOnly) return;
  const edits = doc.buffer.command(op, selection.ranges, prefs.indent);
  if (!edits.length) return;
  const changes = [], ranges = [];
  for (let i = 0; i < edits.length; i += 5) {
    const first = edits[i+2], outer = edits[i+3];
    let insert = op === 2 ? (first ? '// ' : '') : ' '.repeat(first);
    if (op === 3) insert = '\n' + insert + (outer ? '\n' + ' '.repeat(outer - 1) : '');
    changes.push({from: edits[i], to: edits[i+1], insert});
    if (op >= 3) ranges.push(new Span(edits[i+4]));
  }
  view.dispatch({changes, selection: ranges.length ? {ranges} : undefined,
    userEvent, scrollIntoView: !!ranges.length});
}

export function indentMore(view) { command(view, 0, 'indent'); }
export function indentLess(view) { command(view, 1, 'indent'); }
export function toggleLineComment(view) { command(view, 2, 'comment'); }

function nextOccurrence(view) {
  const {doc,selection} = view.state;
  const result = doc.buffer.command(8, [selection.main], 0);
  if (!result.length) return;
  const [from, to] = result;
  if (selection.main.empty) view.select(from, to);
  else view.dispatch({selection:{ranges:[...selection.ranges,new Span(from,to)]},scrollIntoView:true});
}

export function openSearchPanel(view) {
  view.hidePopups();
  if (view.search) return view.search.focus();
  const bar = editorPanel('findPanel',view.state.readOnly);
  view.dom.prepend(bar);
  const form = bar.firstElementChild;
  const query = form.querySelector('input[name=search]');
  const replacement = form.querySelector('input[name=replace]');
  const status = form.querySelector('[role=status]');
  const button = name => form.querySelector('button[name="'+name+'"]');
  const enabled = name => button(name).getAttribute('aria-pressed') === 'true';
  const sel = view.state.selection.main;
  if (!sel.empty && sel.to-sel.from < 300) query.value = view.state.sliceDoc(sel.from,sel.to);
  let matcher, invalid;
  function refresh() {
    status.textContent = '';
    matcher = null;
    invalid = false;
    if (enabled('regex') && query.value) {
      try {
        const pattern = enabled('word') ? '\\b(?:'+query.value+')\\b' : query.value;
        matcher = new RegExp(pattern,enabled('case') ? 'gmu' : 'gimu');
      } catch {
        invalid = true;
        status.textContent = 'Invalid expression';
      }
    }
    query.setAttribute('aria-invalid',String(invalid));
    view.draw(true);
  }
  for (const name of ['case','word','regex']) button(name).onclick = () => {
    button(name).setAttribute('aria-pressed',String(!enabled(name)));
    refresh();
  };
  function close() { bar.remove(); view.search = null; view.draw(true); view.focus(); }
  button('close').onclick = close;
  button('previous').onclick = () => find(true);
  button('next').onclick = () => find(false);

  // The Blood buffer searches literal text directly across page boundaries.
  // Delegate explicit regular expressions to the browser's Unicode engine.
  function locate(pos,prev=false) {
    if (invalid || !query.value) return;
    const doc = view.state.doc;
    if (!matcher) {
      const from = doc.buffer.find(query.value,pos,prev,!enabled('case'),enabled('word'));
      if (from >= 0) return {from,to:from+query.value.length};
      return;
    }
    matcher.lastIndex = prev ? 0 : pos;
    let last;
    for (const match of doc.source.matchAll(matcher)) {
      if (!match[0].length) continue;
      const from = match.index, to = from+match[0].length;
      if (prev && to > pos) break;
      last = {from,to,match};
      if (!prev) break;
    }
    return last;
  }
  function find(prev) {
    if (invalid || !query.value) return;
    const {from,to} = view.state.selection.main;
    const hit = locate(prev ? from : to,prev) || locate(prev ? view.state.doc.length : 0,prev);
    status.textContent = hit ? '' : 'No matches';
    if (hit) view.select(hit.from,hit.to);
  }
  function change(all) {
    const edits = [];
    let pos = all ? 0 : view.state.selection.main.from;
    while (true) {
      const hit = locate(pos);
      if (!hit) break;
      const {from,to,match} = hit;
      let insert = replacement.value;
      if (match) insert = insert.replace(/\$(\$|&|\d{1,2})/g, (s,id) =>
        id === '$' ? '$' : id === '&' ? match[0] : +id < match.length ? match[+id] || '' : s);
      edits.push({from,to,insert});
      if (!all) break;
      pos = to;
    }
    if (!edits.length) return;
    view.dispatch({changes:edits,selection:{anchor:edits[0].from+edits[0].insert.length},userEvent:'replace'});
    if (!all) find(false);
    else status.textContent = edits.length+' replaced';
  }
  if (replacement) {
    button('replace').onclick = () => change(false);
    button('replaceAll').onclick = () => change(true);
  }
  query.oninput = refresh;
  form.onkeydown = e => {
    if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); find(e.shiftKey); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  view.search = {focus() { query.focus(); query.select(); },query,find,locate,close};
  view.search.focus();
  refresh();
}

export function enter(view) { command(view, 3, 'enter'); }
export function remove(view,dir,word) {
  command(view, (word ? 6 : 4) + Number(dir > 0), dir < 0 ? 'backspace' : 'delete');
}
export function keydown(view,e) {
  if (e.isComposing || view.composing) return;
  const {key,shiftKey:shift} = e, ctrl = (e.ctrlKey || e.metaKey) && !e.getModifierState('AltGraph');
  const {doc,help,selection,readOnly} = view.state;
  const span = selection.main, {head,from,to} = span;
  const k = key.toLowerCase();
  if (ctrl && (k === 'control' || k === 'meta')) view.contentDOM.classList.add('go-mod');
  if (view.menu && ['ArrowDown','ArrowUp','PageDown','PageUp','Tab','Enter'].includes(key)) {
    e.preventDefault();
    if (key === 'Enter' || key === 'Tab') view.menu.accept();
    else view.menu.move(({ArrowDown:1,ArrowUp:-1,PageDown:8,PageUp:-8})[key]);
    return;
  }
  if (key === 'Escape') {
    if (readOnly && !view.search && !view.tip) return;
    e.preventDefault();
    if (view.tip || view.menu || view.completionTimer) view.hidePopups();
    else if (view.search) view.search.close();
    else if (selection.ranges.length > 1) view.select(from,to);
    view.stops = [];
    return;
  }
  if (ctrl && k === 'a') { e.preventDefault(); selectAll(view); return; }
  if (ctrl && e.altKey && (k === '[' || k === ']')) {
    e.preventDefault();
    if (k === '[') foldAll(view); else unfoldAll(view);
    return;
  }
  if (ctrl && shift && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
    const line = doc.lineAt(head).from;
    e.preventDefault();
    if (view.state.folds.has(line) === (e.code === 'BracketRight')) view.toggleFold(line);
    return;
  }
  if (ctrl && k === 'f') { e.preventDefault(); openSearchPanel(view); return; }
  if (key === 'F3' && view.search) { e.preventDefault(); view.search.find(shift); return; }
  if (!ctrl && !e.altKey && help?.[key] && /^F(1|2|12)$/.test(key)) {
    e.preventDefault(); help[key](view); return;
  }
  if (key === 'F8') {
    e.preventDefault();
    const issues = view.state.issues;
    const issue = shift ? issues.findLast(d=>d.from < head) || issues.at(-1) :
      issues.find(d=>d.from > head) || issues[0];
    if (issue) {view.select(issue.from,issue.to); view.showHover(issue.from);}
    return;
  }
  const buffer = doc.buffer;
  if (buffer.move(key,shift,ctrl||e.altKey,Math.floor(view.scrollDOM.clientHeight/view.lineHeight))) {
    e.preventDefault();
    view.dispatch({selection:{anchor:buffer.anchor,head:buffer.head},scrollIntoView:true,motion:true});
    return;
  }
  if (readOnly) return;
  if (ctrl && ['z','y','/','d',' ','[',']','k'].includes(k)) {
    e.preventDefault();
    if (k === ' ') complete(view,true);
    if (k === 'z' || k === 'y') view.replay(k === 'y' || shift ? 'redo' : 'undo');
    if (k === '/') toggleLineComment(view);
    if (k === 'd') nextOccurrence(view);
    if (k === ']') indentMore(view);
    if (k === '[') indentLess(view);
    if (k === 'k' && shift) command(view, 9, 'line');
    return;
  }
  if (key === 'Tab') {
    e.preventDefault();
    if (view.stops?.length) {
      const next = view.stops.shift();
      view.select(next.anchor,next.head);
    } else if (shift) indentLess(view);
    else if (from !== to) indentMore(view);
    else command(view, 10, 'tab');
  } else if (key === 'Enter') { e.preventDefault(); enter(view); }
  else if (key === 'Backspace' || key === 'Delete') {
    e.preventDefault();
    remove(view,key === 'Delete' ? 1 : -1,ctrl||e.altKey);
  }
}
