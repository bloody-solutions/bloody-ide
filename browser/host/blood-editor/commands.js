import { draw } from '../blood-ui/bridge.js';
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
  // Text insertion belongs to beforeinput, including AltGraph and dead keys.
  if (!ctrl && key.length === 1) return;
  const action = draw('editorKey', k, e.code, ctrl, shift, e.altKey, readOnly,
    !!view.menu, !!view.tip, !!view.completionTimer, !!view.search, !!help?.[key],
    !!view.stops?.length, from !== to, selection.ranges.length > 1);
  if (!action) return;
  e.preventDefault();
  if (key === 'Escape') view.stops = [];
  switch (action) {
    case 'accept': return view.menu.accept();
    case 'previous': return view.menu.move(-1);
    case 'next': return view.menu.move(1);
    case 'previousPage': return view.menu.move(-8);
    case 'nextPage': return view.menu.move(8);
    case 'dismiss': return view.hidePopups();
    case 'closeSearch': return view.search.close();
    case 'single': return view.select(from,to);
    case 'selectAll': return selectAll(view);
    case 'foldAll': return foldAll(view);
    case 'unfoldAll': return unfoldAll(view);
    case 'fold': case 'unfold': {
      const line = doc.lineAt(head).from;
      if (view.state.folds.has(line) === (action === 'unfold')) view.toggleFold(line);
      return;
    }
    case 'search': return openSearchPanel(view);
    case 'find': return view.search.find(shift);
    case 'docs': return help[key](view);
    case 'issue': {
      const issues = view.state.issues;
      const issue = shift ? issues.findLast(d=>d.from < head) || issues.at(-1) :
        issues.find(d=>d.from > head) || issues[0];
      if (issue) {view.select(issue.from,issue.to); view.showHover(issue.from);}
      return;
    }
    case 'move': {
      const buffer = doc.buffer;
      buffer.move(key,shift,ctrl||e.altKey,Math.floor(view.scrollDOM.clientHeight/view.lineHeight));
      return view.dispatch({selection:{anchor:buffer.anchor,head:buffer.head},scrollIntoView:true,motion:true});
    }
    case 'complete': return complete(view,true);
    case 'undo': case 'redo': return view.replay(action);
    case 'comment': return toggleLineComment(view);
    case 'occurrence': return nextOccurrence(view);
    case 'indent': return indentMore(view);
    case 'outdent': return indentLess(view);
    case 'deleteLine': return command(view, 9, 'line');
    case 'stop': {
      const next = view.stops.shift();
      return view.select(next.anchor,next.head);
    }
    case 'tab': return command(view, 10, 'tab');
    case 'newline': return enter(view);
    case 'delete': case 'backspace': return remove(view,action === 'delete' ? 1 : -1,ctrl||e.altKey);
  }
}
