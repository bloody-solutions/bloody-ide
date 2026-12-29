import { isolateHistory } from '@codemirror/commands';
import { applicationSource, isSource } from './source-path.js';
import { sourceIndex } from './symbols.js';
import { namedCalls, records } from './wasm.js';

// Reuse Blood's lexer so names in comments, text and nested declarations
// never count as entry points. Cache only the small index for closed tabs.
const indexes = new WeakMap();
const qualified = /\w+(?:\.\w+)*/y;
function index(file, analysis) {
  const { text } = file;
  const prev = indexes.get(file);
  if (prev?.text === text && prev.path === file.path) return prev;
  const info = { path: file.path, text, functions: [], entry: null };
  const manifest = file.path === 'package.blood';
  const data = analysis?.src === text ? analysis.data : records(text);
  let namespace = '',
    depth = 0;
  for (let i = 0; i < data.length; i += 3) {
    const kind = data[i],
      start = data[i + 1],
      end = data[i + 2];
    if (kind === 11) {
      for (let j = start; j < end; j++) {
        if (text[j] === '{') depth++;
        if (text[j] === '}') depth--;
      }
    } else if (manifest && depth === 1 && kind === 14 && text.slice(start, end) === 'entry') {
      const match = /^\s*:\s*"([\w.]+)"/.exec(text.slice(end));
      if (match) {
        const from = end + match[0].indexOf('"') + 1;
        info.entry = { target: match[1], from, to: from + match[1].length };
      }
    } else if (!depth && (kind === 20 || kind === 29)) {
      qualified.lastIndex = start;
      const name = qualified.exec(text)?.[0];
      if (!name) continue;
      if (kind === 29) namespace = name + '.';
      else {
        const to = start + name.length;
        info.functions.push({
          target: namespace + name,
          from: to - name.split('.').at(-1).length,
          to,
        });
      }
    }
  }
  indexes.set(file, info);
  return info;
}

export function declaredEntry(files) {
  const manifest = files.find((f) => f.path === 'package.blood');
  return manifest && manifest.text.length <= 1500000 ? index(manifest).entry : null;
}

// A unique single insertion, deletion, substitution or transposition is
// useful evidence for a suggestion. Never automatically rename a symbol.
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  if (a.length > b.length) return near(b, a);
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

const lineNumber = (text, from) => text.slice(0, from).split('\n').length;
const callSites = new WeakMap();

// Use the surface tree, not text matches. In "match Some(a) { .Some(x) => x }"
// only the first Some is a call. A pattern can even omit its leading dot.
export function optionProblems(file, files, analysis) {
  const { text, path } = file;
  if (!isSource(path) || text.length > 1500000 || !/(?:^|[^.#\w])Some\b/.test(text)) return [];
  let cached = callSites.get(file);
  if (cached?.text !== text) {
    const calls = namedCalls(text, 'Some') || [];
    calls.sort((a, b) => a.from - b.from);
    callSites.set(file, (cached = { text, calls }));
  }
  if (!cached.calls.length) return [];
  const here = sourceIndex(file, text, analysis?.data, true);
  const application = applicationSource(path);
  let ownsOption = false;
  for (const other of files) {
    if (!isSource(other.path) || (application && !applicationSource(other.path))) continue;
    if (!/\b(?:Some|Option)\b/.test(other.text)) continue;
    const index = other === file ? here : sourceIndex(other, other.text);
    if (index.namespace && here.namespace && index.namespace !== here.namespace) continue;
    for (const item of index.globals) {
      if (item.private && other !== file) continue;
      if (item.name === 'Some') return [];
      if (item.name === 'Option') ownsOption = true;
    }
  }
  const locals = here.locals.filter((s) => s.name === 'Some' || s.name === 'Option');
  const issues = [];
  let line = 1,
    start = 0;
  for (const { from, to } of cached.calls) {
    if (text.slice(from, to) !== 'Some') continue;
    const bound = (name) => locals.some((s) => s.name === name && s.from <= from && from <= s.to);
    if (bound('Some')) continue;
    const replacement = ownsOption || bound('Option') ? 'std.Option.Some' : 'Option.Some';
    line += text.slice(start, from).split('\n').length - 1;
    start = from;
    issues.push({
      path,
      line,
      from,
      to,
      severity: 'error',
      source: 'Blood',
      message: 'Unbound name Some. Use ' + replacement + ' to construct an Option.',
      actions: [
        {
          name: 'Qualify as ' + replacement,
          apply(view, a, b) {
            if (a !== from || b !== to || view.state.doc.toString() !== text) return;
            view.dispatch({
              changes: { from, to, insert: replacement },
              selection: { anchor: from + replacement.length },
              annotations: isolateHistory.of('full'),
              userEvent: 'input.complete',
            });
            view.focus();
          },
        },
      ],
    });
  }
  return issues;
}

export function entryProblem(files, analysis, missing = '') {
  const declared = declaredEntry(files);
  const target = missing || declared?.target;
  if (!target) return;
  const split = target.lastIndexOf('.') + 1;
  const expected = target.slice(split);
  let candidate,
    ambiguous = false,
    size = 0;
  for (const file of files) {
    const { path, text } = file;
    if (!applicationSource(path)) continue;
    if ((size += text.length) > 1500000) return;
    for (const fn of index(file, analysis).functions) {
      const prefix = fn.target.lastIndexOf('.') + 1;
      if ((declared || split) && fn.target.slice(0, prefix) !== target.slice(0, split)) continue;
      const name = fn.target.slice(prefix);
      if (name === expected) return;
      if (!near(name, expected) || !/^\s*\(\s*\)/.test(text.slice(fn.to, fn.to + 100))) continue;
      if (candidate) ambiguous = true;
      candidate = { ...fn, name, file };
    }
  }
  const message = 'Entry point ' + target + ' was not found.';
  if (candidate && !ambiguous) {
    const { file, from, to, name } = candidate;
    return {
      path: file.path,
      line: lineNumber(file.text, from),
      from,
      to,
      severity: 'error',
      source: declared ? 'package.blood' : 'Blood',
      message: message + ' Did you mean ' + expected + ' instead of ' + name + '?',
      actions: [
        {
          name: 'Rename to ' + expected,
          apply(view, a, b) {
            if (view.state.sliceDoc(a, b) !== name) return;
            view.dispatch({
              changes: { from: a, to: b, insert: expected },
              selection: { anchor: a + expected.length },
              userEvent: 'input.complete',
            });
            view.focus();
          },
        },
      ],
    };
  }
  if (declared?.target === target) {
    const { from, to } = declared;
    const file = files.find((f) => f.path === 'package.blood');
    return {
      path: file.path,
      line: lineNumber(file.text, from),
      from,
      to,
      severity: 'error',
      source: 'Blood',
      message: message + ' Check the namespace and function name.',
    };
  }
}

// Ranges from the worker use CodeMirror's UTF-16 offsets. For errors that
// only have a line (e.g. the interpreter), mark its non-whitespace content.
export function failureProblem(data, files) {
  if (data.missingEntry) return entryProblem(files, null, data.missingEntry);
  if (data.unbound === 'Some') {
    // The compiler sometimes supplies only a name, without a source unit.
    for (const source of files) {
      if (!applicationSource(source.path)) continue;
      const problem = optionProblems(source, files)[0];
      if (problem) return problem;
    }
  }
  const file = files.find((f) => f.path === data.path);
  if (!file || !Number.isInteger(data.line) || data.line < 1) return;
  const { text } = file;
  let { from, to } = data;
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to <= from ||
    to > text.length
  ) {
    let start = 0;
    for (let i = 1; i < data.line; i++) {
      start = text.indexOf('\n', start) + 1;
      if (!start) return;
    }
    const end = text.indexOf('\n', start);
    const line = text.slice(start, end < 0 ? text.length : end);
    from = start + line.search(/\S|$/);
    to = Math.max(from, start + line.trimEnd().length);
  }
  const issue = {
    path: file.path,
    line: data.line,
    from,
    to,
    severity: 'error',
    message: data.text,
  };
  if (data.mismatch) {
    issue.renderMessage = () => mismatchCard(data.mismatch);
    const fix = data.mismatch.correction;
    if (fix && file.text.slice(from, to) === fix.before) {
      issue.actions = [
        {
          name: 'Use length ' + fix.after,
          apply(view, a, b) {
            if (view.state.sliceDoc(a, b) !== fix.before) return;
            view.dispatch({
              changes: { from: a, to: b, insert: fix.after },
              selection: { anchor: a + fix.after.length },
              userEvent: 'input.complete',
            });
            view.focus();
          },
        },
      ];
    }
  }
  return issue;
}

// Keep compiler strings as plain text, including names from user code.
function mismatchCard({ owner, expected, found, hint }) {
  const box = document.createElement('span');
  box.className = 'type-report';
  function add(tag, text, cls) {
    const node = document.createElement(tag);
    node.className = cls;
    node.textContent = text;
    box.append(node);
    return node;
  }
  add('strong', 'Type mismatch', 'type-title');
  if (owner) add('code', owner, 'type-owner');
  for (const [label, value] of [
    ['Expected', expected],
    ['Found', found],
  ]) {
    if (!value) continue;
    add('span', label, 'type-label');
    add('code', value, label === 'Expected' ? 'type-expected' : 'type-found');
  }
  if (hint) add('span', hint, 'type-hint');
  return box;
}
