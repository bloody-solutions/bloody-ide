import { colourBindings, colourCount } from './bindings.js';
import { languageHelp } from './assistance.js';
import { webHelp } from './web-assistance.js';
import { isBlood, isManifest } from './source-path.js';
import sources from '../catalogue/sources.json';
import { analysis, Session } from './blood-editor/session.js';
import { EditorView } from './blood-editor/view.js';
import { snippet } from './blood-editor/popups.js';
import { records, parse, unpack } from './wasm.js';

export { analysis, EditorView };
export { selectAll, undo, redo } from './blood-editor/session.js';
export { openSearchPanel, foldAll, unfoldAll, toggleLineComment, indentLess, indentMore } from './blood-editor/commands.js';
export const symbols = [
  'function',
  'struct',
  'enum',
  'constant',
  'test',
  'service',
  'trait',
  'type',
  'layer',
  'namespace',
];
export const snippets = [
  ['fn', 'Function', 'fn ${name}(${value}: ${u64}) -> ${u64} {\n\t${value}\n}'],
  [
    'main',
    'Entry point',
    'pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {\n\tstd.sys.Stdio.write_out("${Hello, Blood!}\\n")?\n}',
  ],
  ['struct', 'Struct', 'struct ${Name} {\n\t${field}: ${str},\n}'],
  ['enum', 'Enum', 'enum ${Status} {\n\t${Ready},\n\t${Waiting},\n}'],
  ['test', 'Test case', 'test "${description}" {\n\tassert ${condition}\n}'],
  ['for', 'For loop', 'for ${i} in 0..${count} {\n\t${}\n}'],
  ['if', 'If statement', 'if ${condition} {\n\t${}\n}'],
  ['match', 'Match expression', 'match ${value} {\n\t.Some(${x}) => ${x}\n\t.None => ${0}\n}'],
  ['write_out', 'Write to stdout', 'std.sys.Stdio.write_out("${text}\\n")?'],
  ['derive', 'Derive traits', '@derive(${Copy, Eq})'],
];
export const insertSnippet = (v, t) =>
  snippet(t)(v, null, v.state.selection.main.from, v.state.selection.main.to);
const keywords =
  'namespace pub priv fn struct enum const test requires ensures view mut move let if else match loop for recur continue while return break region self Self true false assert fail try provide scope fork all race quote race_ok with_timeout is as in where from needs fails catch extern service layer bundle default trait impl type linear defer copy errdefer shareable prop'.split(
    ' ',
  );
export const validName = (name) =>
  /^[a-z][a-z0-9_]{0,62}$/.test(name) && !keywords.includes(name) && !['std', 'blood'].includes(name);
export { isBlood, isManifest };
export function webLanguage(path) {
  if (/\.html?$/i.test(path)) return 'HTML';
  if (/\.css$/i.test(path)) return 'CSS';
  if (/\.m?js$/i.test(path)) return 'JavaScript';
  if (/\.(json|webmanifest)$/i.test(path)) return 'JSON';
  return '';
}

const maxSource = 1500000;
// A pair is emitted at its closing bracket. Unclosed brackets come last.
function wordAt(data, pos) {
  let lo = 0,
    hi = data.length / 3;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1,
      i = mid * 3,
      tag = data[i];
    const at = tag === 30 || tag === 31 ? data[i + 2] - 1 : data[i + 1];
    if (tag !== 42 && at < pos) lo = mid + 1;
    else hi = mid;
  }
  return lo * 3;
}

// The Blood lexer operates on whole lines. Keep pairs that surround the
// edit intact and expand the replacement to include any pair it cuts.
// If a change can alter the lexer state or bracket stack past the end of
// the range, let the full Blood scan take care of propagation and recovery.
function patch(prev, tr, src) {
  const doc = tr.startState.doc;
  let from = doc.length,
    to = 0;
  tr.changes.iterChangedRanges((a, b) => {
    from = Math.min(from, a);
    to = b;
  });
  for (let pass = 0; ; pass++) {
    from = from ? prev.src.lastIndexOf('\n',from-1)+1 : 0;
    to = prev.src.indexOf('\n',to);
    if (to < 0) to = doc.length;
    if (pass > 6 || (from === 0 && to === doc.length)) return;
    let left = from,
      right = to;
    const old = prev.src.slice(from, to);
    for (const m of old.matchAll(/[()[\]{}]/g)) {
      const pair = prev.pairs.get(from + m.index);
      if (pair < left) left = pair;
      if (pair > right) right = pair;
    }
    if (left === from && right === to) break;
    from = left;
    to = right;
  }
  const delta = src.length - doc.length,
    end = to + delta;
  const slice = src.slice(from, end);
  const old = prev.data,
    first = wordAt(old, from),
    last = wordAt(old, to);
  // Raw and triple-quoted strings can continue across lines. An empty
  // line or a string token in column one might already be inside one.
  if (
    prev.multiline &&
    (!prev.src[from] ||
      prev.src[from] === '\n' ||
      (old[first + 1] === from && [4, 12, 13].includes(old[first])))
  )
    return;
  if (multiline.test(prev.src.slice(from, to)) || multiline.test(slice)) return;
  if (prev.errors.some((e) => e.from >= from && e.from < to)) return;
  const chunk = records(slice);
  for (let i = 0; i < chunk.length; i += 3) if (chunk[i] >= 40) return;
  return splice(prev, chunk, from, to, end, first, last);
}

function splice(prev, chunk, from, to, end, first = wordAt(prev.data, from), last = wordAt(prev.data, to)) {
  const old = prev.data, delta = end - to;
  for (let i = 0; i < chunk.length; i += 3) {
    chunk[i + 1] += from;
    chunk[i + 2] += from;
  }
  const data = new Uint32Array(first + chunk.length + old.length - last);
  data.set(old.subarray(0, first));
  data.set(chunk, first);
  data.set(old.subarray(last), first + chunk.length);
  if (delta) {
    for (let i = first + chunk.length; i < data.length; i += 3) {
      if (data[i + 1] >= to) data[i + 1] += delta;
      if (data[i + 2] > to) data[i + 2] += delta;
    }
  }
  // An edit entirely within a line comment cannot introduce bindings or
  // shift the lexical scope. Preserve the colours of all other lines.
  const comment = last - first === 3 && old[first] === 6 && chunk.length === 3 && chunk[0] === 6;
  return { data, from, end, first, last: first + chunk.length, comment };
}
const multiline = /"""|r#*"/;
// In dense source files a hash table allocates two entries for every pair
// on each edit. Store the partner plus one directly by UTF-16 position.
// Sparse documents (including plain prose) still use a small Map.
class BracketIndex {
  constructor(length) { this.ends = new Uint32Array(length); }
  set(pos, other) { this.ends[pos] = other + 1; }
  get(pos) { return this.ends[pos] ? this.ends[pos]-1 : undefined; }
  has(pos) { return !!this.ends[pos]; }
  *keys() {
    for (let i = 0; i < this.ends.length; i++) if (this.ends[i]) yield i;
  }
}
// Treat a complete function (or the file header) as one independently
// colourable region. Blood resets the parameter/shadow state at each fn.
// Never cut a multiline pair, a raw or triple string, or a malformed scope.
// Only a flat snapshot owns these boundaries, never another partial revision.
const signature = /^[ \t]*(?:(?:priv|pub)[ \t]+)?fn[ \t]+$/;
const maxRegion = 16384;
const regions = new WeakMap();

function boundaries(base) {
  let index = regions.get(base);
  if (index) return index;
  const { src, outline, folds } = base;
  const starts = [0];
  const ranges = [...folds].sort((a, b) => a[0] - b[0]);
  let next = 0, closed = 0;
  for (const item of outline) {
    if (item.kind !== 'function') continue;
    const start = src.lastIndexOf('\n', item.pos - 1) + 1;
    if (start === starts.at(-1) || !signature.test(src.slice(start, item.pos))) continue;
    while (next < ranges.length && ranges[next][0] < start)
      closed = Math.max(closed, ranges[next++][1].to);
    if (closed < start) starts.push(start);
  }
  index = { starts, rows: outline.filter(item => item.kind !== 'namespace') };
  regions.set(base, index);
  return index;
}

function lowerBound(rows, pos) {
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((rows[mid].pos ?? rows[mid]) < pos) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// The sidebar reads a viewport and binary-searches its current row. Map
// those few indices on demand, leaving all other symbol objects untouched.
function symbolWindow(rows, start, stop, local, offset, lines, delta, added) {
  const size = local.length, length = rows.length + size - (stop - start);
  function at(i) {
    if (i < 0) i += length;
    if (i < 0 || i >= length) return;
    if (i < start) return rows[i];
    const inside = i < start + size;
    const r = inside ? local[i - start] : rows[stop + i - start - size];
    return {
      kind: r.kind, name: r.name,
      pos: r.pos + (inside ? offset : delta), line: r.line + (inside ? lines : added),
    };
  }
  return { length, at };
}

// Positions in the unchanged suffix are translated in both directions.
// Fold-all is the only consumer that enumerates the entire fold index.
function shifted(base, local, from, end, delta, move) {
  return {
    has(pos) {
      if (pos < from) return base.has(pos);
      return pos < end ? local.has(pos - from) : base.has(pos - delta);
    },
    get(pos) {
      if (pos < from) return base.get(pos);
      const inside = pos < end;
      const value = inside ? local.get(pos - from) : base.get(pos - delta);
      if (value !== undefined) return move(value, inside ? from : delta);
    },
    *keys() {
      for (const pos of base.keys()) if (pos < from) yield pos;
      for (const pos of local.keys()) yield pos + from;
      for (const pos of base.keys()) if (pos >= end - delta) yield pos + delta;
    },
  };
}

function activeRegion(src, base, chunk, range) {
  const { from, to, lines, rows, first, last, breaks } = range;
  const delta = src.length - base.src.length, end = to + delta;
  const pairs = shifted(base.pairs, chunk.pairs, from, end, delta, (p, d) => p + d);
  const folds = shifted(base.folds, chunk.folds, from, end, delta, (f, d) => ({ from: f.from + d, to: f.to + d }));
  const marks = {
    between(a, b, add) {
      if (a < from) base.marks.between(a, Math.min(b, from), add);
      if (b > from && a < end) {
        chunk.marks.between(Math.max(a - from, 0), Math.min(b, end) - from,
          (x, y, t) => add(x + from, y + from, t));
      }
      if (b > end) {
        base.marks.between(Math.max(a, end) - delta, b - delta,
          (x, y, t) => add(x + delta, y + delta, t));
      }
    },
  };
  const names = chunk.outline.filter(item => item.kind !== 'namespace');
  const added = chunk.src.split('\n').length - breaks;
  const symbols = symbolWindow(rows, first, last, names, from, lines, delta, added);
  // Diagnostics, minimap and semantic queries still consume contiguous
  // offsets. Materialise that index once if requested. No revision chains.
  let flat;
  function materialise() {
    if (!flat) {
      const part = splice(base, chunk.data.slice(), from, to, end);
      flat = assemble(src, base, part.data, part, false);
    }
    return flat;
  }
  return {
    src, symbols, marks, structure: { pairs, folds }, changed: { from, end }, limit: false,
    base, range, materialise,
    get data() { return materialise().data; },
    get outline() { return materialise().outline; },
    get pairs() { return materialise().pairs; },
    get folds() { return materialise().folds; },
    get errors() { return materialise().errors; },
    get nested() { return materialise().nested; },
  };
}

function regionEdit(doc, prev, tr) {
  const edits = tr.changes.parts;
  const a = edits[0].from, b = edits.at(-1).to;
  let { range, base } = prev;
  if (!range || a < range.from || b > prev.changed.end) {
    // A move to another function seals the previous patch before rebasing.
    base = prev.materialise?.() ?? prev;
    if (base.limit || base.errors.length || base.multiline || base.data.length < 1200) return;
    const { starts, rows } = boundaries(base);
    const i = lowerBound(starts, a + 1) - 1;
    const from = starts[i], to = i + 1 < starts.length ? starts[i + 1] - 1 : base.src.length;
    if (b > to || to - from > maxRegion || (!from && to === base.src.length)) return;
    range = {
      from, to, rows,
      first: lowerBound(rows, from), last: lowerBound(rows, to),
      lines: doc.lineAt(from).number - 1, breaks: base.src.slice(from, to).split('\n').length,
    };
  }
  const { from, to } = range;
  const src = doc.source, end = to + src.length - base.src.length;
  if (end - from > maxRegion) return;
  const text = src.slice(from, end);
  if (multiline.test(text)) return;
  const chunk = scan(text);
  if (chunk.limit || chunk.errors.length) return;
  const head = chunk.outline[0];
  if (from && (head?.kind !== 'function' || !signature.test(text.slice(0, head.pos)))) return;
  return activeRegion(src, base, chunk, range);
}

function inspect(doc, prev, tr) {
  if (prev && doc.length <= maxSource) {
    const region = regionEdit(doc, prev, tr);
    if (region) return region;
  }
  return scan(doc.source, prev?.materialise?.() ?? prev, tr);
}

function scan(src, prev, tr) {
  let data = new Uint32Array(0),
    part,
    limit = src.length > maxSource;
  try {
    if (!limit) {
      if (prev && !prev.limit) part = patch(prev, tr, src);
      data = part ? part.data : records(src);
    }
  } catch (e) {
    console.error(e);
    limit = true;
  }
  return assemble(src, prev, data, part, limit);
}

function assemble(src, prev, data, part, limit) {
  const outline = [], folds = new Map(), errors = [];
  const embedded = part?.comment ? null : colourBindings(src, data, part);
  const pairs = data.length > 5000 && data.length > src.length/3
    ? new BracketIndex(src.length) : new Map();
  const { from = 0, end = src.length } = part || {};
  let line = 1,
    next = src.indexOf('\n');
  for (let i = 0; i < data.length; i += 3) {
    const tag = data[i],
      a = data[i + 1],
      b = data[i + 2];
    if (tag < colourCount) {
      continue;
    } else if (tag >= 20 && tag < 30) {
      while (next !== -1 && next < a) {
        next = src.indexOf('\n', next + 1);
        line++;
      }
      outline.push({ name: src.slice(a, b), pos: a, kind: symbols[tag - 20], line });
    } else if (tag === 30 || tag === 31) {
      pairs.set(a, b - 1);
      pairs.set(b - 1, a);
      if (tag === 31) folds.set(src.lastIndexOf('\n', a - 1) + 1, { from: a + 1, to: b - 1 });
    } else if (tag >= 40)
      errors.push({
        from: a,
        to: b,
        severity: 'error',
        message: ['Unexpected closing bracket', 'Mismatched bracket', 'Unclosed bracket'][tag - 40],
      });
  }
  // Keep the compact triples returned by Blood. Materialise decorations only
  // for visible lines, including any interpolation crossing the window.
  const nested = new Map();
  if (part && prev.nested.size) {
    const delta = src.length - prev.src.length;
    for (const [at, spans] of prev.nested) {
      if (at < from) nested.set(at, spans);
      else if (at >= end - delta)
        nested.set(at + delta, delta ? spans.map((n,i) => i%3 ? n+delta : n) : spans);
    }
  }
  if (embedded) for (const [index, spans] of embedded) nested.set(data[index+1],spans);
  const marks = {
    between(a,b,add) {
      const emit = (tag,start,stop) => {
        if (start < b && stop > a) add(start,stop,styles[tag]);
      };
      for (let i = Math.max(0,wordAt(data,a)-3); i < data.length; i+=3) {
        const tag = data[i], start = data[i+1], stop = data[i+2];
        if (tag >= colourCount) continue;
        if (start >= b) break;
        if (stop <= a) continue;
        const inner = tag === 13 && nested.get(start);
        if (!inner) emit(tag,start,stop);
        else for (let j = 0;j < inner.length;j+=3) emit(inner[j],inner[j+1],inner[j+2]);
      }
    },
  };
  return {src,data,nested,marks,outline,folds,pairs,errors,limit,
    changed: part ? {from,end} : null, multiline:part ? prev.multiline : multiline.test(src)};
}
const styles = Array.from({length:colourCount},(_,i) => ({spec:{class:'tok'+i}}));
const diagnostics = new WeakMap();
export function getFix(view, pos) {
  for (const d of view.state.issues) {
    const action = d.actions?.[0];
    if (action && pos >= d.from && pos <= d.to)
      return { name: action.name, apply: () => action.apply(view,d.from,d.to) };
  }
}
export function check(view, path, project = [], entry = null) {
  const a = view.state.field(analysis, false);
  if (!a) return { list: entry ? [entry] : project, kind: webLanguage(path) || 'Plain text' };
  const manifest = isManifest(path);
  let cached = diagnostics.get(a);
  if (!cached || cached.manifest !== manifest) {
    let list;
    if (!a.limit) {
      try {
        list = parse(a.src, manifest);
        for (const issue of list || []) {
          if (!issue.replacement) continue;
          const previous = a.src.slice(issue.from, issue.to);
          const insert = issue.replacement;
          issue.actions = [
            {
              name: 'Replace with ' + insert,
              apply(editor, from, to) {
                if (editor.state.sliceDoc(from, to) !== previous) return;
                editor.dispatch({
                  changes: { from, to, insert },
                  selection: { anchor: from + insert.length },
                  userEvent: 'input.complete',
                });
                editor.focus();
              },
            },
          ];
        }
      } catch (err) {
        console.error(err);
      }
    }
    const result = {
      list: list || a.errors,
      kind: a.limit ? 'Large file' : list ? 'Syntax' : 'Brackets',
    };
    cached = { result, manifest };
    diagnostics.set(a, cached);
  }
  const { list: syntax } = cached.result;
  // An incomplete function header can temporarily hide the project entry.
  if (entry && !syntax.length) project = [entry];
  // The parser already covers this file when Run checks the whole project.
  // Prefer those exact ranges while the syntax is incomplete.
  const extra = syntax.length ? [] : project.filter((d) => d.path === path);
  const list = extra.length ? extra : syntax;
  const shown = view.state.issues;
  if (shown !== list && (shown.length || list.length || view.state.pendingDiagnostics)) view.dispatch({issues:list});
  if (!project.length) return cached.result;
  return { kind: cached.result.kind, list: list.concat(project.filter((d) => d.path !== path)) };
}

export function hidePopups(view) { view.hidePopups(); }
export function reconfigure(view, prefs) {
  view.state.prefs = {...prefs};
  view.requestMeasure();
}
export function createState(file, prefs, update, host) {
  const enabled = isBlood(file.path);
  const web = webLanguage(file.path);
  const help = enabled ? languageHelp(file,host,analysis,snippets) : web ? webHelp(file,host,web) : null;
  return new Session({file,prefs,help,inspect:enabled ? inspect : null,update,
    debug:enabled && !isManifest(file.path),web});
}
// Standard library files are read-only, embedded and decompressed on demand.
// These documents never enter the workspace, its autosave or its ZIP export.
export function openReference(parent, item) {
  const packed = sources[item.path] || (typeof WEB_SOURCES !== 'undefined' && WEB_SOURCES[item.path]);
  if (!packed) return;
  const doc = new TextDecoder().decode(unpack(packed));
  const state = new Session({file:{text:doc,binary:true},prefs:{indent:4,lines:true},
    inspect,update:() => {}});
  const first = state.doc.line(Math.min(item.line, state.doc.lines));
  const pos = first.from + Math.max(0, first.text.indexOf(item.name));
  const view = new EditorView({ parent, state });
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: 'center' }),
  });
  view.focus();
  return view;
}
