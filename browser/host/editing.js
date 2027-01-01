import { editorRecords, colourCount } from './bindings.js';
import { languageHelp } from './assistance.js';
import { webHelp } from './web-assistance.js';
import { isBlood, isManifest } from './source-path.js';
import sources from '../catalogue/sources.json';
import { analysis, Session } from './blood-editor/session.js';
import { EditorView } from './blood-editor/view.js';
import { snippet } from './blood-editor/popups.js';
import { parse, unpack } from './wasm.js';
import { draw as ui } from './blood-ui/bridge.js';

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

// Every cut comes from the scanner. No delimiter, multiline token or
// parameter scope straddles the replaced section, so copying the cached
// triples only requires remapping positions in the changed part and suffix.
function replaceSlice(base, local, first, last, offset, delta, stride) {
  const values = new Uint32Array(first + local.length + base.length - last);
  values.set(base.subarray(0, first));
  values.set(local, first);
  values.set(base.subarray(last), first + local.length);
  for (let i = first; i < first + local.length; i++) {
    if (stride === 1 || i % 3) values[i] += offset;
  }
  if (delta) for (let i = first + local.length; i < values.length; i++) {
    if (stride === 1 || i % 3) values[i] += delta;
  }
  return values;
}

function merge(src, base, chunk, range, delta) {
  const { from, to } = range;
  const data = replaceSlice(base.data, chunk.data, wordAt(base.data, from),
    wordAt(base.data, to), from, delta, 3);
  const cuts = replaceSlice(base.cuts, chunk.cuts, lowerBound(base.cuts, from),
    lowerBound(base.cuts, to), from, delta, 1);
  const nested = new Map();
  const relocate = (at, spans, by) =>
    nested.set(at + by, by ? spans.map((n,i) => i % 3 ? n + by : n) : spans);
  for (const [at, spans] of base.nested) {
    if (at < from) nested.set(at, spans);
    else if (at >= to) relocate(at, spans, delta);
  }
  for (const [at, spans] of chunk.nested) relocate(at, spans, from);
  return assemble(src, {data, cuts, nested, lines: base.lines + chunk.lines - range.breaks});
}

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
  const names = chunk.symbols;
  const added = chunk.lines - breaks;
  const symbols = symbolWindow(rows, first, last, names, from, lines, delta, added);
  // Diagnostics, minimap and semantic queries still consume contiguous
  // offsets. Materialise that index once if requested. No revision chains.
  let flat;
  function materialise() {
    return flat ??= merge(src, base, chunk, range, delta);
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
    const {cuts, symbols: rows} = base;
    if (base.limit || base.errors.length || !cuts.length) return;
    const i = lowerBound(cuts, a + 1);
    const from = i ? cuts[i - 1] : 0;
    const to = i < cuts.length ? cuts[i] - 1 : base.src.length;
    if (b > to || (!from && to === base.src.length)) return;
    range = {
      from, to, rows,
      first: lowerBound(rows, from), last: lowerBound(rows, to),
      lines: doc.lineAt(from).number - 1, breaks: base.src.slice(from, to).split('\n').length,
    };
  }
  const { from, to } = range;
  const src = doc.source, end = to + src.length - base.src.length;
  const text = src.slice(from, end);
  const scanned = editorRecords(text, from ? 2 : 1);
  if (!scanned) return;
  const chunk = assemble(text, scanned);
  if (!chunk.errors.length) return activeRegion(src, base, chunk, range);
}

function inspect(doc, prev, tr) {
  const src = doc.source;
  if (src.length <= maxSource) {
    try {
      return (prev && regionEdit(doc, prev, tr)) || assemble(src, editorRecords(src));
    } catch (e) {
      console.error(e);
    }
  }
  return assemble(src, {data: new Uint32Array(0), nested: new Map(), limit: true});
}

function assemble(src, {data, cuts, nested, lines, limit = false}) {
  const outline = [], folds = new Map(), errors = [];
  const pairs = data.length > 5000 && data.length > src.length/3
    ? new BracketIndex(src.length) : new Map();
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
  return {src, data, nested, marks:tokenMarks(data,nested), outline, folds, pairs, errors, limit, cuts, lines,
    symbols: outline.filter(item => item.kind !== 'namespace')};
}
// Keep the compact triples returned by Blood. Materialise decorations only
// for visible lines, including any interpolation crossing the window.
function tokenMarks(data,nested) {
  return {
    between(a,b,add) {
      const emit = (tag,start,stop) => {
        if (start < b && stop > a) add(start,stop,styles[tag]);
      };
      for (let i = Math.max(0,wordAt(data,a)-3); i < data.length; i+=3) {
        const tag = data[i], start = data[i+1], stop = data[i+2];
        if (tag >= colourCount) continue;
        if (start >= b) break;
        if (stop <= a) continue;
        const inner = tag === 13 && nested?.get(start);
        if (!inner) emit(tag,start,stop);
        else for (let j = 0;j < inner.length;j+=3) emit(inner[j],inner[j+1],inner[j+2]);
      }
    },
  };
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
  if (!a) return { list: entry ? [entry] : project, kind: packLanguage(path) || webLanguage(path) || 'Plain text' };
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
export function packLanguage(path) {
  return isBlood(path) ? '' : ui('packLanguage',path);
}
// Resolve a scanner once per file or registry change. Selection changes
// retain the same document. The minimap can reuse the editor's scan and
// vice versa, even after scrolling to a different window of the same file.
function packSyntax(file) {
  const path = file.path;
  if (file.binary || isBlood(path)) return;
  const mode = ui('packLanguage',path,true);
  if (!mode) return;
  let last, tokens;
  return (doc,start=0,stop=doc.length) => {
    if (doc === last && tokens.start <= start && tokens.stop >= stop) return tokens;
    if ((mode === 'document' ? stop : stop-start) > maxSource) return;
    const prefix = mode === 'document' && start ? doc.sliceString(0,start) : '';
    const data = JSON.parse(ui('packHighlight',path,doc.sliceString(start,stop),start,prefix));
    tokens = {data,marks:tokenMarks(data),start,stop};
    last = doc;
    return tokens;
  };
}
export function refreshPack(file,view) {
  const state = view?.state || file.state;
  if (!state) return;
  const old = state.pack;
  state.pack = packSyntax(file);
  if (old || state.pack) view?.requestMeasure();
}
export function createState(file, prefs, update, host) {
  const enabled = isBlood(file.path);
  const web = webLanguage(file.path);
  const help = enabled ? languageHelp(file,host,analysis,snippets) : web ? webHelp(file,host,web) : null;
  const state = new Session({file,prefs,help,inspect:enabled ? inspect : null,update,
    debug:enabled && !isManifest(file.path),web});
  state.pack = packSyntax(file);
  return state;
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
