// Tolerant symbol index for incomplete files. Source coordinates in this
// module are UTF-16 offsets. The WASM lexer has already converted byte offsets.
import { records, unpack } from './wasm.js';
import { isSource } from './source-path.js';
import { reference } from './reference.js';

const cache = new WeakMap();
const last = (s) => s?.split('.').pop();
const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
const shortType = (s) =>
  last(
    norm(s)
      .replace(/^(?:view|mut|move) /, '')
      .split(/[<\s]/)[0],
  );
const id = '[A-Za-z_][a-zA-Z0-9_]*';
const typedName = new RegExp(
  '(?:^|[,;\\n])\\s*(?:(?:pub|priv|mut|move|view|@ptr)\\s+)*(' + id + ')\\s*:\\s*',
  'g',
);
const defaults = new Map(),
  methods = new Map(),
  children = new Map();
let loaded = false;

function child(key, label, symbol) {
  if (!children.has(key)) children.set(key, new Map());
  children.get(key).set(label, symbol);
}
function init() {
  if (loaded) return;
  loaded = true;
  const read = (index) => JSON.parse(new TextDecoder().decode(unpack(index)));
  const rows = read(STD_INDEX);
  if (typeof WEB_CATALOGUE !== 'undefined') {
    rows.push({ name: 'web', kind: 'namespace', signature: 'namespace web' }, ...read(WEB_CATALOGUE));
  }
  for (const entry of rows) {
    const path = entry.name,
      name = last(path);
    const web = path === 'web' || path.startsWith('web.');
    const item = {
      ...entry,
      name,
      qualified: path,
      library: true,
      web,
      returns: web ? entry.returns : resultType(entry.signature),
    };
    defaults.set(path, item);
    if (entry.receiver) {
      const receiver = web ? entry.receiver : shortType(entry.receiver);
      if (!methods.has(receiver)) methods.set(receiver, new Map());
      methods.get(receiver).set(name, { ...item, instance: true });
    }
    const parts = path.split('.');
    for (let i = 1; i < parts.length; i++) {
      const group = parts.slice(0, i).join('.'),
        key = parts.slice(0, i + 1).join('.');
      if (i + 1 === parts.length) child(group, name, item);
      else if (!children.get(group)?.has(parts[i])) {
        child(group, parts[i], {
          name: parts[i],
          qualified: key,
          signature: key,
          description: web ? nsDescriptions[key] : 'Blood standard library namespace. Type a dot to see its members.',
          web,
          kind: 'namespace',
          library: true,
        });
      }
    }
  }
  for (const items of children.values())
    for (const e of items.values()) if (!defaults.has(e.qualified)) defaults.set(e.qualified, e);
  // A prelude type also has an actual declaration in the standard library.
  for (const b of builtins) {
    const type = defaults.get('std.' + b.name);
    if (type && b.kind === 'type' && tags.has(type.kind)) {
      Object.assign(b, { ...type, description: b.description });
    }
  }
}
function resultType(signature = '') {
  return norm(
    signature.match(/\)\s*->\s*(.+?)(?=\s+(?:needs|fails|requires|ensures|where)\b|\s*\{|$)/)?.[1],
  );
}
function lineEnd(s, i) {
  const n = s.indexOf('\n', i);
  return n < 0 ? s.length : n;
}
function docs(s, at, nested = false) {
  let start = s.lastIndexOf('\n', at - 1),
    lines = [];
  if (nested && !/^\s*(?:(?:pub|priv|mut|move|view|@ptr)\s+)*$/.test(s.slice(start + 1, at))) return '';
  while (start >= 0 && lines.length < 12) {
    const prev = s.lastIndexOf('\n', start - 1);
    const text = s.slice(prev + 1, start).trim();
    if (text.startsWith('//')) lines.unshift(text.replace(/^\/+\s*/, ''));
    else if (!text.startsWith('@')) break;
    if (prev >= start) break;
    start = prev;
  }
  return norm(lines.join(' '));
}
// Split only on top-level separators. Vec<Map<str, u64>> stays one type.
function endOfType(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (!depth && ',;\n=){}'.includes(c)) return i;
    if ('<[('.includes(c)) depth++;
    if ('>])'.includes(c) && depth && text[i - 1] !== '-') depth--;
  }
  return text.length;
}
// Keep nested types together, including constraints such as T: Into<Pair<A, B>>.
function typeArgs(text, start) {
  if (text[start] !== '<') return;
  const args = [];
  let from = start + 1,
    depth = 0;
  for (let i = from; i < text.length && i < start + 500; i++) {
    const c = text[i];
    if (c === '{' || c === '}') return;
    if (c === '>' && text[i - 1] === '-') continue;
    if (!depth && (c === ',' || c === '>')) {
      const piece = text.slice(from, i);
      if (piece.trim()) args.push({ pos: from + piece.search(/\S/), text: norm(piece) });
      if (c === '>') return { args, end: i + 1 };
      from = i + 1;
    } else if ('(<['.includes(c)) depth++;
    else if (')>]'.includes(c)) depth--;
  }
}
function substitute(type, params, args) {
  return type.replace(/\b[A-Za-z_]\w*\b/g, (name) => args[params.indexOf(name)]?.text || name);
}
export function argNames(signature, instance) {
  const first = signature.indexOf('(');
  if (first < 0) return [];
  let depth = 0,
    from = first + 1;
  const list = [];
  for (let i = from; i < signature.length; i++) {
    const c = signature[i];
    if (!depth && (c === ',' || c === ')')) {
      const m = signature.slice(from, i).match(/(\w+)\s*:/);
      if (m) list.push(m[1]);
      if (c === ')') break;
      from = i + 1;
    } else if ('(<['.includes(c)) depth++;
    else if (')>]'.includes(c) && signature[i - 1] !== '-') depth--;
  }
  return list.slice(instance ? 1 : 0);
}
export function sourceIndex(file, src, tokens, local = false) {
  const saved = cache.get(file);
  if (saved && saved.src === src && saved.path === file.path && (!local || saved.local)) return saved;
  const out = {
    src,
    local,
    path: file.path,
    globals: [],
    locals: [],
    members: [],
    spans: [],
    namespace: '',
  };
  cache.set(file, out);
  if (src.length > 1500000) return out;
  const data = tokens || records(src);
  const fragments = [],
    scopes = [],
    closing = new Map();
  let start = 0;
  for (let i = 0; i < data.length; i += 3) {
    const t = data[i],
      a = data[i + 1],
      b = data[i + 2];
    if ([4, 6, 12, 13].includes(t) && !(t === 12 && src[a] === '@')) {
      fragments.push(src.slice(start, a), ' '.repeat(b - a));
      start = b;
      if (local) out.spans.push({ a, b, t });
    } else if (t === 30 || t === 31) closing.set(a, b - 1);
    else if (t === 42) closing.set(a, src.length);
  }
  fragments.push(src.slice(start));
  const code = fragments.join('');
  const offsets = [0];
  for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) offsets.push(i + 1);
  function symbol(name, kind, pos, signature, description, extra = {}, relation) {
    let lo = 0,
      hi = offsets.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid] <= pos) lo = mid;
      else hi = mid;
    }
    return {
      name,
      kind,
      pos,
      path: file.path,
      file,
      line: lo + 1,
      signature: norm(signature),
      description: description || (relation ? relation.label + relation.name + '.' : ''),
      relation: description ? undefined : relation,
      ...extra,
    };
  }
  function collectFields(a, b, owner, scope) {
    const text = code.slice(a, b);
    for (const m of text.matchAll(typedName)) {
      const pos = a + m.index + m[0].indexOf(m[1], m[0].search(/\w+\s*:/)),
        name = m[1];
      const begin = m.index + m[0].length;
      const type = norm(text.slice(begin, endOfType(text, begin)));
      if (!type) continue;
      if (scope) {
        out.locals.push(
          symbol(
            name,
            'parameter',
            pos,
            name + ': ' + type,
            docs(src, pos, true),
            { type, from: scope[0], to: scope[1] },
            { label: 'Parameter of ', name: owner, kind: 'function' },
          ),
        );
      } else {
        out.members.push(
          symbol(
            name,
            'property',
            pos,
            owner + '.' + name + ': ' + type,
            docs(src, pos, true),
            { type, owner },
            { label: 'Field of ', name: owner, kind: 'type' },
          ),
        );
      }
    }
  }
  const decl =
    /\b(namespace|fn|struct|enum|trait|service|const|type|layer|bundle)\s+((?:r#)?[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*)/g;
  for (const m of code.matchAll(decl)) {
    const [full, k, qualified] = m,
      name = last(qualified),
      pos = m.index + full.length - name.length,
      after = pos + name.length;
    const prefix = code.slice(offsets[0] + code.lastIndexOf('\n', m.index - 1) + 1, m.index);
    const access = prefix.match(/\b(pub|priv)\s*$/)?.[1];
    const head = access ? m.index - access.length - 1 : m.index;
    const owner = qualified.includes('.') ? qualified.split('.').slice(0, -1).join('.') : '';
    const extra = { private: access === 'priv', qualified, owner };
    const generic = typeArgs(code, after);
    let scopeEnd;
    let end = lineEnd(code, after),
      kind = k;
    if (k === 'namespace') {
      out.namespace = qualified;
      out.namespaceStart = after - qualified.length;
      continue;
    }
    if (k === 'fn') {
      kind = owner ? 'method' : 'function';
      const open = code.indexOf('(', generic?.end ?? after);
      if (open < 0 || open > after + 500 || code.slice(after, open).includes('{')) continue;
      const close = closing.get(open);
      if (close == null || close >= src.length) continue;
      const tail = code.slice(close + 1, close + 1501);
      const nextItem = tail.search(
        /\n\s*(?:(?:pub|priv)\s+)?(?:fn|struct|service|enum|const|test|namespace)\b/,
      );
      const boundary = nextItem < 0 ? tail.length : nextItem;
      let body = -1;
      for (const br of tail.slice(0, boundary).matchAll(/\{/g)) {
        if (/\b(?:needs|fails|ensures|requires|where)\s*$/.test(tail.slice(0, br.index))) continue;
        body = close + 1 + br.index;
        break;
      }
      end = body >= 0 ? body : lineEnd(code, close);
      extra.returns = resultType(norm(src.slice(head, end)));
      scopeEnd = body >= 0 ? (closing.get(body) ?? src.length) : end;
      if (local) collectFields(open + 1, close, qualified, [open + 1, scopeEnd]);
    } else if (k === 'struct' || k === 'enum') {
      const open = code.indexOf('{', after);
      if (open >= after && open < after + 400) {
        end = open;
        const close = closing.get(open) ?? lineEnd(code, open);
        scopeEnd = close;
        if (k === 'struct') collectFields(open + 1, close, name);
        else {
          const body = code.slice(open + 1, close);
          for (const variant of body.matchAll(/(?:^|[,\n])\s*([A-Z]\w*)\b/g)) {
            const label = variant[1],
              at = open + 1 + variant.index + variant[0].lastIndexOf(label);
            const argStart = at + label.length;
            const finish = code[argStart] === '(' ? (closing.get(argStart) ?? argStart) + 1 : argStart;
            out.members.push(
              symbol(
                label,
                'enum',
                at,
                name + '.' + src.slice(at, finish),
                docs(src, at, true),
                { owner: name, type: name },
                { label: 'Variant of ', name, kind: 'type' },
              ),
            );
          }
        }
      }
    } else if (k === 'const') {
      kind = 'constant';
      extra.type = norm(code.slice(after, end).match(/:\s*([^=]+)/)?.[1]);
    } else if (k !== 'type') end = after;
    if (generic && scopeEnd != null) {
      extra.typeParams = [];
      for (const arg of generic.args) {
        const param = arg.text.match(/^([A-Za-z_]\w*)\s*(?::|$)/)?.[1];
        if (!param) continue;
        extra.typeParams.push(param);
        if (local)
          out.locals.push(
            symbol(
              param,
              'type',
              arg.pos,
              arg.text,
              '',
              { typeParameter: true, from: after, to: scopeEnd },
              { label: 'Type parameter of ', name: qualified, kind: k === 'fn' ? 'function' : 'type' },
            ),
          );
      }
    }
    const item = symbol(
      name,
      kind,
      pos,
      src.slice(head, Math.min(end, head + 700)),
      docs(src, pos),
      extra,
    );
    if (owner && k === 'fn') out.members.push(item);
    else out.globals.push(item);
  }
  // External files only contribute their declarations. For local bindings
  // advance one scope stack in source order instead of searching every block.
  if (!local) return out;
  out.code = code;
  for (const [a, b] of closing) if (src[a] === '{') scopes.push([a, b]);
  scopes.sort((a, b) => a[0] - b[0]);
  const ends = [];
  let scope = 0;
  for (const m of code.matchAll(/\b(let|for)\s+([A-Za-z_]\w*)\b/g)) {
    const name = m[2],
      pos = m.index + m[0].length - name.length,
      after = pos + name.length;
    const end = lineEnd(code, after),
      line = src.slice(after, end).split('//')[0].trim();
    const isLoop = m[1] === 'for',
      type = norm(line.match(/^:\s*([^=;]+)/)?.[1]);
    const value = norm(line.match(isLoop ? /^in\s+([^\{]+)/ : /^[^=]*=\s*([^;]+)/)?.[1]);
    while (scope < scopes.length && scopes[scope][0] < pos) {
      const [a, b] = scopes[scope++];
      while (ends.length && ends.at(-1) < a) ends.pop();
      ends.push(b);
    }
    while (ends.length && ends.at(-1) < pos) ends.pop();
    // The right hand side of a shadowing binding still sees the outer name.
    let until = ends.at(-1);
    const separator = code.slice(after, end).indexOf(';');
    let visible = separator >= 0 ? after + separator : end;
    if (isLoop) {
      const loop = code.indexOf('{', after);
      if (loop < 0) continue;
      visible = loop;
      until = closing.get(loop);
    }
    if (!line && !type && !value) continue;
    out.locals.push(
      symbol(name, 'variable', pos, src.slice(m.index, Math.min(end, m.index + 150)), docs(src, pos), {
        type,
        value,
        isLoop,
        from: visible,
        to: until ?? src.length,
      }),
    );
  }
  return out;
}

const nsDescriptions = {
  web: 'Blood web framework for static sites, server rendering and interactive WASM islands.',
  'web.host': 'Export a bw_call entry point and dispatch browser events to one app or several islands.',
  'web.slots': 'Render reusable HTML templates and update dynamic slots directly.',
  'web.build': 'Build a static site with hashed assets and the runtime required by each page.',
  'web.dev': 'Run a local development server with hot reload for WASM, CSS and server code.',
  'web.http': 'Serve HTML, compressed assets and event streams from a native Blood server.',
  'web.worker': 'Handle requests and build responses for Cloudflare Workers.',
  'web.sync': 'Synchronise client state using HTTP requests, event streams and retries.',
  std: 'Blood standard library.',
  'std.sys': 'System services for files, time, processes and input/output.',
  'std.text': 'UTF-8 text, character and string operations.',
  'std.num': 'Numeric conversions, parsing and arithmetic.',
  'std.os': 'Operating system interfaces.',
  'std.bytes': 'Byte buffers, slices and byte-level operations.',
};
const docFor = (name) => (Object.hasOwn(reference, name) ? reference[name] : '');
const libKey = (s) => (defaults.has(s) || children.has(s) ? s : 'std.' + s);
const libItem = (s) => defaults.get(libKey(s));
const optionVariant = (name) =>
  name === 'Some' || name === 'None' ? defaults.get('std.Option.' + name) : null;
const tags = new Set(['type', 'struct', 'enum', 'trait', 'service', 'layer']);
const fnKinds = new Set(['function', 'method']);
const commonTypes = new Set(
  'bool str i8 i16 i32 i64 u8 u16 u32 u64 f16 f32 f64 buf simd Vec Box Option Map Result Set Some None Ok Err Copy Eq Ord Show Discard'.split(
    ' ',
  ),
);
const builtins = Object.entries(reference).map(([name, description]) => ({
  name,
  kind:
    name === 'std'
      ? 'namespace'
      : commonTypes.has(name)
        ? 'type'
        : name.startsWith('@')
          ? 'attribute'
          : 'keyword',
  signature: name,
  description,
}));
const bare = new Map(builtins.map((x) => [x.name, x]));

function inSpan(index, pos) {
  let low = 0,
    high = index.spans.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (index.spans[mid].b <= pos) low = mid + 1;
    else high = mid;
  }
  const hit = index.spans[low];
  return hit && hit.a <= pos ? hit : null;
}

function declarations(indexes, namespace, local) {
  const globals = new Map(),
    members = new Map(),
    namespaces = new Map();
  for (const index of indexes) {
    const same = !index.namespace || !namespace || index.namespace === namespace;
    for (const item of index.globals) {
      if (item.private && !local) continue;
      if (same && !globals.has(item.name)) globals.set(item.name, item);
      if (index.namespace) {
        if (!namespaces.has(index.namespace)) namespaces.set(index.namespace, new Map());
        namespaces.get(index.namespace).set(item.name, item);
      }
    }
    if (same)
      for (const item of index.members) {
        if (item.private && !local) continue;
        if (!members.has(item.owner)) members.set(item.owner, new Map());
        members.get(item.owner).set(item.name, item);
      }
  }
  return { globals, members, namespaces };
}

// Index the other files once, independently of edits to the active one.
// Tabs can keep their views while another tab edits or renames a file.
// Validate the lightweight snapshot before reusing its declarations.
const workspaces = new WeakMap();
function otherFiles(files, file, namespace, analysis) {
  const saved = workspaces.get(files);
  if (
    saved?.file === file &&
    saved.namespace === namespace &&
    saved.snapshot.length === files.length &&
    saved.snapshot.every((entry, i) => {
      const current = files[i];
      return (
        current === entry.file &&
        (current === file || (current.path === entry.path && current.text === entry.text))
      );
    })
  )
    return saved.names;
  const indexes = [];
  const snapshot = files.map((f) => {
    if (f !== file && isSource(f.path)) {
      const previous = analysis && f.state?.field(analysis, false);
      indexes.push(sourceIndex(f, f.text, previous?.src === f.text ? previous.data : null));
    }
    return f === file ? { file } : { file: f, path: f.path, text: f.text };
  });
  const names = declarations(indexes, namespace, false);
  workspaces.set(files, { file, namespace, snapshot, names });
  return names;
}

export function context(file, files, src, tokens, pos, analysis) {
  const here = sourceIndex(file, src, tokens, true);
  const own = (here.names ??= declarations([here], here.namespace, true));
  let external;
  const others = () => (external ??= otherFiles(files, file, here.namespace, analysis));
  const global = (name) => own.globals.get(name) || others().globals.get(name);
  function combine(table, name) {
    const a = own[table].get(name),
      b = others()[table].get(name);
    if (!a || !b) return a || b;
    return new Map([...a, ...b]);
  }
  const locals = new Map();
  for (const item of here.locals) {
    if ((pos < item.from || pos > item.to) && !(pos >= item.pos && pos <= item.pos + item.name.length))
      continue;
    if ((locals.get(item.name)?.pos ?? -1) < item.pos) locals.set(item.name, item);
  }
  function resolveType(s, depth = 0) {
    if (!s || depth > 5) return '';
    if (s.resolved) return s.resolved;
    if (s.type) return s.type;
    if (s.returns) return s.returns;
    if (tags.has(s.kind)) return s.web ? s.qualified : s.name;
    const v = s.value || '';
    if (!v) return '';
    if (/^(?:r#*)?"/.test(v)) return 'str';
    if (/^(true|false)\b/.test(v)) return 'bool';
    if (/^\d/.test(v)) return v.match(/\d([iuf]\d+)\b/)?.[1] || '';
    const first = v.match(/^([\w.]+)/)?.[1] || '';
    if (!first) return '';
    const symbol = resolve(first, depth + 1);
    let type = resolveType(symbol, depth + 1);
    const generic = typeArgs(v, first.length);
    if (generic) {
      if (first.endsWith('.new')) type = first.slice(0, -4) + v.slice(first.length, generic.end);
      else if (symbol?.typeParams?.length && symbol.returns)
        type = substitute(symbol.returns, symbol.typeParams, generic.args);
      else if (tags.has(symbol?.kind)) type = v.slice(0, generic.end);
    } else if (symbol?.qualified === 'std.Option.Some' || symbol?.typeParams?.length) {
      // Infer the type of simple identity/wrapper calls. Avoid guessing the
      // result of an arbitrary expression or treating an outer T as concrete.
      const arg = v.slice(first.length).match(/^\(\s*([\w.]+|"[^"]*")\s*\)/)?.[1];
      const actual = arg && resolveType({ value: arg }, depth + 1);
      if (actual && symbol.qualified === 'std.Option.Some') type = 'Option<' + actual + '>';
      else if (actual && symbol.returns && symbol.typeParams.length === 1) {
        const param = symbol.signature.match(
          /\(\s*(?:(?:view|move|mut)\s+)?\w+\s*:\s*(\w+)\s*\)/,
        )?.[1];
        if (param === symbol.typeParams[0])
          type = substitute(type, symbol.typeParams, [{ text: actual }]);
      }
    }
    if (/^(?:\([^()]*\))?\s*\[/.test(v.slice(first.length)))
      type = type.match(/^\[([\w.]+)/)?.[1] || type.match(/^Vec<([\w.]+)/)?.[1] || type;
    if (s.isLoop) type = type.match(/^\[([\w.]+)/)?.[1] || type.match(/^Vec<([\w.]+)/)?.[1] || '';
    if (!type && /^[A-Z]\w*\.new/.test(first)) return first.split('.')[0];
    return type;
  }
  function membersFor(path, depth = 0) {
    if (depth > 5) return [];
    if (path === 'std' || path.startsWith('std.')) {
      if (children.has(path)) return [...children.get(path).values()];
    }
    const namespace = combine('namespaces', path);
    if (namespace) return [...namespace.values()];
    if (!locals.has(path) && !global(path) && children.has(libKey(path)))
      return [...children.get(libKey(path)).values()];
    const target = resolve(path, depth + 1);
    const fullType = path === '"' ? 'str' : resolveType(target, depth + 1);
    const webType = fullType.match(/^(?:(?:view|mut|move) )?(web\.[\w.]+)/)?.[1];
    if (webType) return [...(methods.get(webType)?.values() || [])];
    const type = shortType(fullType);
    if (!type) return [];
    const items = new Map(methods.get(type) || []);
    // Exclude specialised overloads such as Vec<u8>.push_byte on Vec<str>.
    // Preserve general methods when the element type is still unknown.
    if (['Map', 'Vec', 'Set'].includes(type)) {
      const element = fullType.match(/<\s*(\w+)\s*[,>]/)?.[1];
      if (element && !/^[A-Z]$/.test(element)) {
        for (const [name, method] of items) {
          const expected = method.signature
            .split('(')[1]
            ?.match(/(?:Vec|Map|Set)<\s*(u8|u64|str)\s*[,>]/)?.[1];
          if (expected && expected !== element) items.delete(name);
        }
      }
    }
    const params = global(type)?.typeParams;
    const args = params && typeArgs(fullType, fullType.indexOf('<'))?.args;
    for (const m of combine('members', type)?.values() || []) {
      if (m.kind === 'method') items.set(m.name, { ...m, instance: path !== type });
      else if (args && m.kind === 'property') {
        const actual = substitute(m.type, params, args);
        items.set(m.name, {
          ...m,
          type: actual,
          signature: m.owner + '.' + m.name + ': ' + actual,
        });
      } else items.set(m.name, m);
    }
    return [...items.values()];
  }
  function resolve(path, depth = 0) {
    if (!path || depth > 6) return;
    const dot = path.lastIndexOf('.');
    if (dot >= 0) {
      const group = path.slice(0, dot),
        label = path.slice(dot + 1);
      if (!locals.has(group) && !global(group) && libItem(path)) return libItem(path);
      return membersFor(group, depth + 1).find((x) => x.name === label);
    }
    return locals.get(path) || global(path) || bare.get(path) || libItem(path);
  }
  function receiver(at) {
    if (src[at - 1] !== '.') return null;
    let left = src.slice(Math.max(0, at - 500), at - 1);
    if (left.endsWith('"')) return '"';
    // A qualified variant can follow explicit arguments, e.g. Option<Vec<T>>.Some.
    if (left.endsWith('>')) {
      let depth = 0;
      for (let i = left.length - 1; i >= 0; i--) {
        if (left[i] === '>' && left[i - 1] !== '-') depth++;
        if (left[i] === '<' && !--depth) {
          left = left.slice(0, i);
          break;
        }
      }
    }
    const chain = left.match(/([A-Za-z_]\w*(?:\.\w+)*(?:\([^()]*\))?)$/)?.[1] || '';
    return chain.replace(/\(.*$/, '');
  }
  // Blood expands the final default options struct into named arguments.
  // Use only labels still available inside this call or struct literal.
  function webOptions(start) {
    const before = here.code.slice(Math.max(0, start - 1500), start);
    if (!/[(,{]\s*$/.test(before)) return;
    const call = before.match(/\b([\w.]+)\s*([({])([^(){}]*)$/);
    if (!call) return;
    const owner = call[2] === '{' ? call[1] : call[1].includes('.') && resolve(call[1])?.options;
    if (!owner || !owner.startsWith('web.')) return;
    const used = new Set([...call[3].matchAll(/\b(\w+)\s*:/g)].map((m) => m[1]));
    return [...(methods.get(owner)?.values() || [])]
      .filter((m) => m.kind === 'property' && !used.has(m.name));
  }
  function fieldAt(word, start, shorthand) {
    const found = here.members.find((x) => x.pos === start);
    if (found) return found;
    if (!shorthand && !/^\s*:/.test(src.slice(start + word.length, start + word.length + 12))) return;
    const option = webOptions(start)?.find((item) => item.name === word);
    if (option) return option;
    const owner = here.code
      .slice(Math.max(0, start - 2000), start)
      .match(/\b([A-Z]\w*)\s*\{[^{}]*$/)?.[1];
    return owner && combine('members', owner)?.get(word);
  }
  function describe(item) {
    if (!item) return;
    let type = resolveType(item);
    let signature = item.signature,
      description = nsDescriptions[item.qualified] || item.description || (!item.web && docFor(item.name));
    if (item.kind === 'variable') {
      signature = 'let ' + item.name + (type ? ': ' + type : '');
      if (!description)
        description = item.isLoop
          ? 'Current element of ' + item.value + '.'
          : item.value
            ? 'Initial value: ' + item.value.slice(0, 140)
            : 'Local binding.';
    }
    if (!description) {
      if (fnKinds.has(item.kind))
        description =
          'Takes ' +
          (argNames(signature, item.instance).join(', ') || 'no arguments') +
          (type ? ' and returns ' + type : '') +
          '.';
      else if (item.web)
        description = 'Declared in ' + item.path + '.';
      else if (item.kind === 'struct')
        description = 'Fields: ' + [...(combine('members', item.name)?.keys() || [])].join(', ');
      else description = 'Declared in ' + (item.path || 'the Blood standard library') + '.';
    }
    return { ...item, type, signature, description };
  }
  function at(offset, details = true) {
    let a = offset,
      b = offset;
    while (a > 0 && /[\w]/.test(src[a - 1])) a--;
    if (a > 0 && src[a - 1] === '@') a--;
    while (b < src.length && /\w/.test(src[b])) b++;
    const token = src.slice(a, b);
    if (!token || !/^@?[A-Za-z_]\w*$/.test(token)) return null;
    if (a >= here.namespaceStart && a < here.namespaceStart + here.namespace.length) return null;
    const span = inSpan(here, a);
    if (span && span.t !== 13) return null;
    init();
    const group = receiver(a);
    // A leading dot may select a variant without an explicit receiver.
    // Avoid binding it to an unrelated local or global of the same name.
    if (group === '' && src[a - 2] !== '.') {
      const variants = [];
      const owners = new Set([...own.members.keys(), ...others().members.keys()]);
      for (const owner of owners) {
        const candidate = combine('members', owner)?.get(token);
        if (candidate?.kind === 'enum') variants.push(candidate);
      }
      const variant =
        variants.length === 1
          ? variants[0]
          : optionVariant(token) || builtins.find((x) => x.name === token);
      return variant ? { from: a, to: b, item: details ? describe(variant) : variant } : null;
    }
    const bare = !span && !group;
    const label = bare && /^\s*:/.test(src.slice(b, b + 40));
    // A shorthand field is both a read of a binding and a constructor label.
    // Keep both identities so refactoring either can expand it to a pair.
    const short =
      bare &&
      /^[ \t]*(?:[,}\n]|$)/.test(here.code.slice(b, b + 80)) &&
      /[{,]\s*$/.test(here.code.slice(Math.max(0, a - 120), a));
    const declaredLocal = locals.get(token)?.pos === a;
    const field = bare && !declaredLocal && fieldAt(token, a, short);
    let item = group ? resolve(group + '.' + token) : (!short && field) || resolve(token);
    if (label && !field && !declaredLocal && /[({,]\s*$/.test(here.code.slice(Math.max(0, a - 120), a)))
      return null;
    if (!item && short) item = field;
    if (!item) return null;
    const hit = { from: a, to: b, item: details ? describe(item) : item };
    if (short && field && (field.pos !== a || field.file !== file) && field.kind === 'property')
      hit.shorthand = field;
    if (!details) return hit;
    // Keep the receiver's declaration separate from the field's definition.
    // Only read stored fields. Never invoke methods to service a hover.
    if (item.kind === 'variable' || item.kind === 'parameter') {
      hit.binding = item;
    } else if (item.kind === 'property' && group && src.slice(a - group.length - 1, a - 1) === group) {
      const [root, ...keys] = group.split('.');
      hit.binding = locals.get(root);
      hit.fields = [...keys, token];
    }
    return hit;
  }
  function suggest(start, prefix, explicit) {
    const span = inSpan(here, Math.max(0, pos - 1));
    if (span && span.t !== 13 && !(span.t === 4 && src[pos - 1] === '"' && explicit)) return [];
    const group = receiver(start);
    if (group) {
      init();
      return membersFor(group);
    }
    const previous = src.slice(Math.max(0, start - 250), start);
    if (!explicit && !prefix && group === null) return [];
    if (!explicit && /\b(?:let|fn|struct|enum|const|namespace)\s+$/.test(previous)) return [];
    init();
    if (group === '') {
      if (/\.\.$/.test(previous)) return [];
      const variants = builtins
        .filter((e) => ['Some', 'None', 'Ok', 'Err'].includes(e.name))
        .map((e) => optionVariant(e.name) || e);
      const owners = new Set([...own.members.keys(), ...others().members.keys()]);
      for (const name of owners)
        for (const item of combine('members', name).values())
          if (item.kind === 'enum') variants.push(item);
      return variants;
    }
    const options = new Map();
    const labels = webOptions(start);
    for (const b of builtins) {
      if (
        [
          'region',
          'copy',
          'recur',
          'as',
          'main',
          'write_out',
          'Stdio',
          'IoError',
          'Package',
          'Workspace',
        ].includes(b.name)
      )
        continue;
      if (b.name.startsWith('@') !== prefix.startsWith('@')) continue;
      const variant = optionVariant(b.name);
      options.set(b.name, variant ? { ...variant, insertName: 'Option.' + b.name } : b);
    }
    if (!prefix.startsWith('@')) {
      if (defaults.has('web')) options.set('web', defaults.get('web'));
      for (const name of [...own.namespaces.keys(), ...others().namespaces.keys()])
        if (name !== here.namespace)
          options.set(name, {
            name,
            signature: 'namespace ' + name,
            kind: 'namespace',
            description: 'Project namespace.',
          });
      for (const [name, item] of own.globals) options.set(name, item);
      for (const [name, item] of others().globals) if (!own.globals.has(name)) options.set(name, item);
      for (const [name, item] of locals) if (item.pos !== start) options.set(name, item);
      if (labels?.length && !/^\s*:/.test(src.slice(start + prefix.length)))
        for (const item of labels) options.set(item.name, { ...item, insertName: item.name + ': ', named: true });
      if (/(?:->|:)\s*$/.test(previous))
        return [...options.values()].filter((x) => tags.has(x.kind) || x.name === 'std' || x.name === 'web');
    }
    return [...options.values()];
  }
  return { at, suggest, receiver, describe, resolveType };
}
