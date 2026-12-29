import { records } from './wasm.js';

// Blood supplies UTF-16 ranges for genuine identifiers. Resolve their role
// across lines without matching text in strings, comments or member names.
const parameter = 8,
  interpolation = 13,
  variable = 14,
  field = 15;
export const colourCount = field + 1;

// The lexer sees a variable or member before '<'. Require an adjacent type
// list followed by a call so ordinary comparisons keep their normal colours.
function genericCall(src, end) {
  return src[end] === '<' && /^<[\w.,<>; \t\[\]]+>[ \t]*\(/.test(src.slice(end, end + 500));
}

// Keep the lexer's original interpolation span for navigation and edits.
// Only its visible colours need the tokens inside $name or ${expression}.
function expressionColours(src, a, b, params, cache) {
  const braces = src[a + 1] === '{',
    from = a + (braces ? 2 : 1),
    to = b - (braces ? 1 : 0),
    text = src.slice(from, to);
  let tokens = cache.get(text);
  if (!tokens) {
    tokens = records(text);
    if (cache.size < 128) cache.set(text, tokens);
  }
  const parts = [interpolation, a, from];
  for (let i = 0; i < tokens.length; i += 3) {
    let tag = tokens[i];
    if (tag >= colourCount) continue;
    const start = tokens[i + 1],
      end = tokens[i + 2];
    if ((tag === variable || tag === 7) && genericCall(text, end)) tag = 3;
    else if (tag === variable && params.has(text.slice(start, end))) tag = parameter;
    parts.push(tag, from + start, from + end);
  }
  if (braces) parts.push(interpolation, to, b);
  return parts;
}

export function drawColour(data, i, embedded, add) {
  const parts = data[i] === interpolation && embedded?.get(i);
  if (!parts) return add(data[i], data[i + 1], data[i + 2]);
  for (let j = 0; j < parts.length; j += 3) add(parts[j], parts[j + 1], parts[j + 2]);
}

export function colourBindings(src, data, patch) {
  // A line edit may rename a parameter used further down the same function.
  // Stop at the next function and only invalidate spans whose role changed.
  const first = patch?.first ?? 0,
    last = patch?.last ?? data.length;
  let start = first;
  while (start && data[start] !== 20) start -= 3;
  const params = new Set(),
    shadows = [];
  let embedded,
    cache,
    signature = false,
    parens = 0,
    depth = 0,
    effects = 0,
    keyword = '';
  for (let i = start; i < data.length; i += 3) {
    const tag = data[i],
      a = data[i + 1],
      b = data[i + 2];
    if (tag === 20) {
      if (i >= last) break;
      params.clear();
      shadows.length = 0;
      signature = true;
      depth = effects = parens = 0;
      keyword = '';
    } else if (tag === 1) {
      const word = src.slice(a, b);
      if (word !== 'mut' && word !== 'view' && word !== 'move') keyword = word;
    } else if (tag === 11) {
      const c = src[a];
      if (signature && c === '(') parens++;
      if (signature && c === ')' && --parens <= 0) signature = false;
      if (c === '{') {
        if (effects || (!depth && (keyword === 'needs' || keyword === 'fails'))) effects++;
        else depth++;
      } else if (c === '}') {
        if (effects) effects--;
        else if (depth) {
          while (shadows.length && shadows.at(-1).depth >= depth) params.add(shadows.pop().name);
          if (!--depth) params.clear();
        }
      }
      keyword = '';
    } else if (tag === interpolation && i >= first) {
      embedded ??= new Map();
      cache ??= new Map();
      embedded.set(i, expressionColours(src, a, b, params, cache));
      // Earlier edits can change which parameter a later expression sees.
      if (i >= last) {
        patch.last = i + 3;
        patch.end = Math.max(patch.end, b);
      }
      keyword = '';
    } else if ((tag === variable || tag === 7) && genericCall(src, b)) {
      data[i] = 3;
      keyword = '';
    } else if (tag === variable || tag === parameter || tag === field) {
      const name = src.slice(a, b);
      const typed = data[i + 3] === 11 && src[data[i + 4]] === ':';
      let role = variable;
      if (signature && parens === 1 && typed) {
        params.add(name);
        role = parameter;
      } else if (keyword === 'let' || keyword === 'for') {
        if (params.delete(name)) shadows.push({ name, depth: depth + (keyword === 'for' ? 1 : 0) });
      } else if (typed) role = field;
      else if (params.has(name)) role = parameter;
      keyword = '';
      if (role === tag) continue;
      data[i] = role;
      if (i < first) {
        patch.first = Math.min(patch.first, i);
        patch.from = Math.min(patch.from, a);
      } else if (i >= last) {
        patch.last = i + 3;
        patch.end = Math.max(patch.end, b);
      }
    } else if (tag !== 6) keyword = '';
  }
  return embedded;
}
