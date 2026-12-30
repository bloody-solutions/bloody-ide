import { colourBindings, colourCount, drawColour } from './bindings.js';
import { debugExtensions, numberEvents } from './breakpoints.js';
import { languageHelp } from './assistance.js';
import { webHelp } from './web-assistance.js';
import { isBlood, isManifest } from './source-path.js';
import { rememberProjectEdit } from './project-edit.js';
import sources from '../catalogue/sources.json';
import { EditorState, StateField, Compartment } from '@codemirror/state';
import {
  EditorView,
  Decoration,
  keymap,
  drawSelection,
  dropCursor,
  closeHoverTooltips,
  hasHoverTooltips,
  highlightSpecialChars,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
  rectangularSelection,
  highlightTrailingWhitespace,
} from '@codemirror/view';
import {
  history,
  defaultKeymap,
  historyKeymap,
  indentWithTab,
  indentLess,
  indentMore,
  undo,
  redo,
  selectAll,
  toggleComment,
} from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript, javascriptLanguage } from '@codemirror/lang-javascript';
import { tagHighlighter, tags as t } from '@lezer/highlight';
import {
  foldService,
  foldGutter,
  foldKeymap,
  indentService,
  indentUnit,
  getIndentUnit,
  foldAll,
  unfoldAll,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import {
  searchKeymap,
  search,
  openSearchPanel,
  highlightSelectionMatches,
  selectNextOccurrence,
} from '@codemirror/search';
import {
  closeBrackets,
  closeCompletion,
  closeBracketsKeymap,
  completionKeymap,
  acceptCompletion,
  snippet,
} from '@codemirror/autocomplete';
import {
  setDiagnostics,
  setDiagnosticsEffect,
  lintGutter,
  forEachDiagnostic,
  nextDiagnostic,
  previousDiagnostic,
} from '@codemirror/lint';
import { records, parse, unpack } from './wasm.js';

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

const json = javascriptLanguage.configure({ top: 'SingleExpression' }, 'JSON');
const webLanguages = { HTML: html, CSS: css, JavaScript: javascript, JSON: () => json };

// Use the editor's existing theme classes, including inside <style> and style attributes.
const webColours = syntaxHighlighting(
  tagHighlighter([
    { tag: [t.tagName, t.keyword, t.modifier], class: 'tok1' },
    { tag: [t.className, t.labelName, t.typeName], class: 'tok2' },
    { tag: [t.propertyName, t.function(t.variableName)], class: 'tok3' },
    { tag: [t.attributeValue, t.string, t.character], class: 'tok4' },
    { tag: [t.number, t.color, t.bool], class: 'tok5' },
    { tag: [t.comment, t.meta], class: 'tok6' },
    { tag: [t.attributeName, t.unit], class: 'tok8' },
    { tag: [t.operator, t.angleBracket], class: 'tok10' },
    { tag: t.punctuation, class: 'tok11' },
    { tag: [t.atom, t.variableName], class: 'tok14' },
  ]),
);

const guide = Decoration.mark({ class: 'guide' });
const marks = Array.from({ length: colourCount }, (_, i) => Decoration.mark({ class: 'tok' + i }));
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
    from = doc.lineAt(from).from;
    to = doc.lineAt(to).to;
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
  for (let i = 0; i < chunk.length; i += 3) {
    if (chunk[i] >= 40) return;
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
  return { data, from, end, first, last: first + chunk.length };
}
const multiline = /"""|r#*"/;
function inspect(doc, prev, tr) {
  const src = doc.toString(),
    marksList = [],
    outline = [],
    folds = new Map(),
    pairs = new Map(),
    errors = [];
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
  const embedded = colourBindings(src, data, part);
  const addMark = (tag, a, b) => marksList.push(marks[tag].range(a, b));
  const { from = 0, end = src.length, first = 0, last = data.length } = part || {};
  let line = 1,
    next = src.indexOf('\n');
  for (let i = 0; i < data.length; i += 3) {
    const tag = data[i],
      a = data[i + 1],
      b = data[i + 2];
    if (tag < colourCount) {
      if (i >= first && i < last) drawColour(data, i, embedded, addMark);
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
  if (!limit) {
    for (const m of src.slice(from, end).matchAll(/^[ \t]+/gm))
      marksList.push(guide.range(from + m.index, from + m.index + m[0].length));
  }
  const decorations = part
    ? prev.marks.map(tr.changes).update({
        filterFrom: from,
        filterTo: end,
        filter: (a, b) => b <= from || a >= end,
        add: marksList,
        sort: true,
      })
    : Decoration.set(marksList, true);
  return {
    src,
    // Include dependent references when a binding changes.
    changed: part ? { from, end } : null,
    marks: decorations,
    data,
    outline,
    folds,
    pairs,
    errors,
    limit,
    multiline: part ? prev.multiline : multiline.test(src),
  };
}
export const analysis = StateField.define({
  create: (s) => inspect(s.doc),
  update: (prev, tr) => (tr.docChanged ? inspect(tr.newDoc, prev, tr) : prev),
  provide: (f) => EditorView.decorations.from(f, (s) => s.marks),
});
const bracketStyle = Decoration.mark({ class: 'pair' });
const pairs = EditorView.decorations.compute(['doc', 'selection', analysis], (s) => {
  const at = s.selection.main.head,
    map = s.field(analysis).pairs;
  const a = map.has(at) ? at : at - 1,
    b = map.get(a);
  return b === undefined
    ? Decoration.none
    : Decoration.set([bracketStyle.range(a, a + 1), bracketStyle.range(b, b + 1)], true);
});
// Cache results by immutable analysis, but keep the applied list in the
// EditorState. A saved state may predate the first diagnostic dispatch.
const diagnostics = new WeakMap();
const applied = StateField.define({
  create: () => [],
  update: (list, tr) => tr.effects.find((e) => e.is(setDiagnosticsEffect))?.value ?? list,
});
export function getFix(view, pos) {
  let fix;
  forEachDiagnostic(view.state, (d, from, to) => {
    const action = d.actions?.[0];
    if (action && pos >= from && pos <= to)
      fix = { name: action.name, apply: () => action.apply(view, from, to) };
  });
  return fix;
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
  const shown = view.state.field(applied);
  if (shown !== list && (shown.length || list.length)) view.dispatch(setDiagnostics(view.state, list));
  if (!project.length) return cached.result;
  return { kind: cached.result.kind, list: list.concat(project.filter((d) => d.path !== path)) };
}
const folding = foldService.of((s, a) => s.field(analysis).folds.get(a) ?? null);
const indentation = indentService.of((ctx, pos) => {
  const segment = ctx.lineAt(pos, -1),
    line = ctx.state.doc.lineAt(pos);
  if (line.number === 1 && !segment.from) return 0;
  let previous = segment.from ? ctx.lineAt(segment.from - 1, -1) : null;
  if (!previous) return 0;
  let amount = ctx.lineIndent(previous.from),
    step = getIndentUnit(ctx.state);
  if (/[({[]\s*(?:\/\/.*)?$/.test(previous.text)) amount += step;
  if (/^\s*[}\])]/.test(segment.text) && !ctx.simulatedDoubleBreak) amount -= step;
  return Math.max(0, amount);
});
const foldWidget = (expanded) => {
  const el = document.createElement('span');
  el.className = 'triangle' + (expanded ? '' : ' folded');
  el.title = expanded ? 'Fold' : 'Unfold';
  return el;
};
const preferences = new Compartment();
const configurations = new Map();
function settings(p) {
  const key = [p.indent, p.wrap, p.lines].join('/');
  if (!configurations.has(key))
    configurations.set(key, [
      indentUnit.of(' '.repeat(p.indent)),
      EditorState.tabSize.of(p.indent),
      p.wrap ? EditorView.lineWrapping : [],
      p.lines ? [lineNumbers(numberEvents), highlightActiveLineGutter()] : [],
    ]);
  return configurations.get(key);
}
export function hidePopups(view) {
  closeCompletion(view);
  if (hasHoverTooltips(view.state)) view.dispatch({ effects: closeHoverTooltips });
}
export function reconfigure(v, p) {
  const extensions = settings(p);
  if (preferences.get(v.state) !== extensions)
    v.dispatch({ effects: preferences.reconfigure(extensions) });
}
export function createState(file, p, update, host) {
  const enabled = isBlood(file.path);
  const web = webLanguage(file.path);
  const help = enabled ? languageHelp(file, host, analysis, snippets) : web ? webHelp(file, host, web) : null;
  return EditorState.create({
    doc: file.text,
    selection: { anchor: Math.min(file.caret || 0, file.text.length) },
    extensions: [
      file.binary ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [],
      history(),
      rememberProjectEdit,
      preferences.of(settings(p)),
      highlightSpecialChars(),
      drawSelection(),
      dropCursor(),
      rectangularSelection(),
      highlightActiveLine(),
      highlightSelectionMatches({ minSelectionLength: 2 }),
      highlightTrailingWhitespace(),
      search({ top: true }),
      EditorView.updateListener.of(update),
      EditorView.contentAttributes.of({
        'aria-label': 'Source editor',
        spellcheck: 'false',
        autocorrect: 'off',
        autocapitalize: 'off',
      }),
      enabled
        ? [
            analysis,
            isManifest(file.path) ? [] : debugExtensions(file),
            pairs,
            applied,
            lintGutter({ hoverTime: 180 }),
            folding,
            foldGutter({ markerDOM: foldWidget }),
            indentation,
            indentOnInput(),
            EditorState.languageData.of(() => [
              { commentTokens: { line: '//' }, indentOnInput: /^\s*[}\])]/ },
            ]),
            closeBrackets(),
            help.extensions,
          ]
        : web
          ? [
              webLanguages[web](),
              webColours,
              foldGutter({ markerDOM: foldWidget }),
              indentOnInput(),
              closeBrackets(),
              help.extensions,
            ]
          : [],
      keymap.of([
        ...(help?.commands || []),
        { key: 'F8', run: nextDiagnostic, shift: previousDiagnostic },
        { key: 'Tab', run: acceptCompletion },
        { key: 'Mod-d', run: selectNextOccurrence },
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
        ...foldKeymap,
        ...completionKeymap,
        indentWithTab,
      ]),
    ],
  });
}
export {
  EditorView,
  openSearchPanel,
  undo,
  redo,
  selectAll,
  toggleComment as toggleLineComment,
  foldAll,
  unfoldAll,
  indentMore,
  indentLess,
};

// Standard library files are read-only, embedded and decompressed on demand.
// These documents never enter the workspace, its autosave or its ZIP export.
export function openReference(parent, item) {
  const packed = sources[item.path] || (typeof WEB_SOURCES !== 'undefined' && WEB_SOURCES[item.path]);
  if (!packed) return;
  const doc = new TextDecoder().decode(unpack(packed));
  const state = EditorState.create({
    doc,
    extensions: [
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      EditorView.contentAttributes.of({ tabindex: '0' }),
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      analysis,
      search({ top: true }),
      keymap.of(searchKeymap),
    ],
  });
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
