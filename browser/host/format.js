import { parse, records } from './wasm.js';

// The colour lexer combines neighbouring punctuation (for example "(){").
// Keep actual operators intact and treat every literal, including its holes,
// as opaque. An unknown piece of source makes the whole edit unsafe.
function tokens(src) {
  const data = records(src),
    list = [];
  let cursor = 0,
    angles = 0;
  function add(tag, from, to) {
    const text = src.slice(from, to);
    const prev = list.at(-1);
    const token = { tag, from, to, text };
    if (
      tag === 10 &&
      text === '<' &&
      (prev?.tag === 2 ||
        list.at(-2)?.text === 'fn' ||
        angles ||
        /^<[^;(){}=+|&]{1,256}>\s*\(/.test(src.slice(from, from + 280)))
    ) {
      token.tightStart = token.tightNext = true;
      angles++;
    } else if (tag === 10 && angles && /^>+=?$/.test(text)) {
      // A colour span may group the end of Vec<Vec<T>> with assignment.
      let i = from;
      while (angles && i < to && src[i] === '>') {
        list.push({ tag, from: i, to: i + 1, text: '>', tightStart: true, tightEnd: true });
        angles--;
        i++;
      }
      if (i < to) add(tag, i, to);
      return;
    } else if ([';', '{', '}'].includes(text)) angles = 0;
    list.push(token);
  }
  function openString(text) {
    if (text.startsWith('"""')) return text.length < 6 || !text.endsWith('"""');
    const raw = text.match(/^r(#*)"/);
    return raw && (text.length < raw[0].length * 2 - 1 || !text.endsWith('"' + raw[1]));
  }
  for (let i = 0; i < data.length; i += 3) {
    const tag = data[i],
      a = data[i + 1],
      b = data[i + 2];
    if (tag >= 20) continue;
    if (a < cursor || /[^ \t\n]/.test(src.slice(cursor, a))) return;
    const prev = list.at(-1),
      text = src.slice(a, b);
    const literal = tag === 4 || tag === 13 || (tag === 12 && src[a] !== '@');
    if (literal && prev?.tag === 4 && (prev.to === a || openString(prev.text))) {
      prev.to = b;
      prev.text = src.slice(prev.from, b);
    } else if (tag === 11) {
      for (let j = a; j < b;) {
        const end = src[j] === '.' && j + 1 < b && src[j + 1] === '.' ? j + 2 : j + 1;
        add(tag, j, end);
        j = end;
      }
    } else if (tag === 10 && /^[=+*/%-][-!]$/.test(text)) {
      add(10, a, a + 1);
      add(10, a + 1, b);
    } else {
      add(literal ? 4 : tag, a, b);
    }
    cursor = b;
  }
  if (/[^ \t\n]/.test(src.slice(cursor))) return;
  return list;
}

const opens = new Set(['(', '[', '{']);
const closes = new Set([')', ']', '}']);
const effects = new Set(['needs', 'fails', 'requires', 'ensures', 'where']);
const clauses = new Set([
  'fn',
  'if',
  'else',
  'for',
  'while',
  'loop',
  'test',
  'match',
  'struct',
  'enum',
  'trait',
  'impl',
  'service',
]);
const beforeValue = new Set([
  'return',
  'break',
  'let',
  'if',
  'while',
  'for',
  'in',
  'assert',
  'match',
  'move',
  'view',
  'mut',
  'fail',
  'requires',
  'ensures',
  'else',
  'try',
  'catch',
]);
const prefixPosition = (t) =>
  !t ||
  opens.has(t.text) ||
  [',', ':', ';'].includes(t.text) ||
  (t.tag === 10 && !t.tightEnd) ||
  beforeValue.has(t.text);
function space(left, right) {
  const a = left.text,
    b = right.text;
  if (right.tag === 6) return ' ';
  if ([',', ':', ';', ')', ']', '?'].includes(b) || a === '(' || a === '[') return '';
  if (a === '{' || b === '}') return a === '{' && b === '}' ? '' : ' ';
  if (b === '{') return ' ';
  if (b === '.' || b === '..') return prefixPosition(left) ? ' ' : '';
  if (a === '.' || a === '..' || right.tightStart || left.tightNext) return '';
  if (b === '(' || b === '[') return prefixPosition(left) ? ' ' : '';
  return ' ';
}

function layout(src, ts, width, manifest) {
  const edits = [],
    stack = [];
  const indent = ' '.repeat(width);
  let pending = manifest,
    cursor = 0;
  function gap(end, want) {
    if (src.slice(cursor, end) !== want) edits.push({ from: cursor, to: end, insert: want });
  }
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i],
      s = t.text,
      left = ts[i - 1],
      a = left?.text,
      next = ts[i + 1];
    const raw = src.slice(cursor, t.from);
    const closing = closes.has(s) ? stack.pop() : null;
    if (s === '-' || s === '!' || s === '~' || s === '+') {
      t.tightNext = prefixPosition(left);
    } else if (s === '=' && a === '..') t.tightNext = true;
    const enclosing = stack.at(-1);
    const split =
      closing?.expand ||
      (enclosing?.expand && (a === '{' || (a === ';' && s !== '}' && t.tag !== 6)));
    if (!left) gap(t.from, '');
    else if (raw.includes('\n') || split) {
      const blank = /\n[ \t]*\n/.test(raw);
      const extra =
        effects.has(s) ||
        (s === '.' && !enclosing?.match) ||
        s === '->' ||
        (left.tag === 10 && !left.tightEnd && a !== '?' && !closing && enclosing?.expand);
      gap(t.from, (blank ? '\n\n' : '\n') + indent.repeat(stack.length + Number(extra)));
    } else gap(t.from, space(left, t));
    if (clauses.has(s)) pending = s;
    if (opens.has(s)) {
      const block = s === '{' && pending && !effects.has(a);
      stack.push({ expand: block && next?.text !== '}', pending, match: block && pending === 'match' });
      pending = false;
    } else if (closing) pending = closing.pending && s !== '}';
    if (s === '{' && effects.has(a)) stack.at(-1).effect = true;
    if (closing?.effect) pending = closing.pending;
    cursor = t.to;
  }
  gap(src.length, ts.length ? '\n' : '');
  return edits;
}

function apply(src, edits) {
  let out = '',
    pos = 0;
  for (const { from, to, insert } of edits) {
    out += src.slice(pos, from) + insert;
    pos = to;
  }
  return out + src.slice(pos);
}

// Compute layout in the whole file so a fragment inherits its enclosing
// indentation. The gap before a line can straddle the start of a selection.
function withinSelection(src, edits, ranges) {
  const selected = [];
  for (const edit of edits) {
    const { from, to, insert } = edit;
    for (const range of ranges) {
      if (from >= range.to || to < range.from || to >= range.to) continue;
      const lineStart = from + src.slice(from, to).lastIndexOf('\n') + 1;
      const offset = insert.lastIndexOf('\n');
      if (lineStart >= range.from && lineStart > from && offset >= 0) {
        const spaces = insert.slice(offset + 1);
        if (spaces !== src.slice(lineStart, to))
          selected.push({ from: lineStart, to, insert: spaces });
        break;
      }
      if (from > range.from || (from === range.from && (!from || src[from - 1] === '\n'))) {
        selected.push(edit);
        break;
      }
    }
  }
  return selected;
}

// Edit whitespace in original UTF-16 coordinates so selections and breakpoints
// map normally. A null result means the file could not be formatted safely.
export function formatEdits(src, indent = 4, manifest = false, ranges = null) {
  if (!src.trim()) return [];
  if (src.length > 1500000 || src.includes('\r')) return null;
  try {
    if (parse(src, manifest)?.length !== 0) return null;
    const ts = tokens(src);
    if (!ts?.length) return null;
    const width = Number.isInteger(indent) && indent >= 1 && indent <= 16 ? indent : 4;
    const all = layout(src, ts, width, manifest);
    const edits = ranges ? withinSelection(src, all, ranges) : all;
    if (!edits.length) return [];
    const formatted = apply(src, edits);
    if (parse(formatted, manifest)?.length !== 0) return null;
    const check = tokens(formatted);
    if (check?.length !== ts.length || ts.some((token, i) => token.text !== check[i].text))
      return null;
    return edits;
  } catch {
    return null;
  }
}

export function formatBlood(src, indent = 4, manifest = false) {
  return apply(src, formatEdits(src, indent, manifest) || []);
}
