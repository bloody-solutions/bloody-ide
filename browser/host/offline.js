// A deliberately small interpreter for the browser worker. It never evaluates
// source as JavaScript. Blood names resolve through maps and an explicit set
// of built-ins only. Use the native compiler for full type/effect checking.
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
function errorAt(t, message) {
  const { path, line, from } = t;
  const to =
    Number.isInteger(from) && typeof t.value === 'string' && !t.value.startsWith('<')
      ? from + t.value.length
      : undefined;
  return Object.assign(new Error(message), { path, line, from, to });
}
function unsupported(t, feature) {
  throw errorAt(
    t,
    'The offline runner does not support ' + feature + '. Use the native Blood compiler.',
  );
}
const binary = new Map([
  ['=', 1],
  ['+=', 1],
  ['-=', 1],
  ['*=', 1],
  ['/=', 1],
  ['%=', 1],
  ['..', 2],
  ['..=', 2],
  ['??', 3],
  ['||', 4],
  ['&&', 5],
  ['==', 6],
  ['!=', 6],
  ['<', 7],
  ['<=', 7],
  ['>', 7],
  ['>=', 7],
  ['|', 8],
  ['^', 9],
  ['&', 10],
  ['<<', 11],
  ['>>', 11],
  ['+', 12],
  ['-', 12],
  ['*', 13],
  ['/', 13],
  ['%', 13],
]);
const tokPattern =
  /\/\/[^\n]*|\s+|r#*"|b"|["']|(?:r#)?[A-Za-z_]\w*|(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?[\d_]+)?)(?:[iu](?:8|16|32|64)|f(?:32|64))?|\.\.=|\.\.|->|=>|&&|\|\||\?\?|<<|>>|[-+*\/%!=<>]=|./y;

export function tokens(src, path) {
  let i = 0,
    line = 1,
    count = 0;
  function scan(depth = 0) {
    if (depth > 64) throw errorAt({ path, line }, 'Interpolation nesting is too deep.');
    const list = [];
    let braces = 0;
    while (i < src.length) {
      tokPattern.lastIndex = i;
      const value = tokPattern.exec(src)?.[0];
      if (!value) throw errorAt({ path, line }, 'Invalid character');
      const at = { path, line, from: i, value };
      if (++count > 250000) unsupported(at, 'files this large');
      i += value.length;
      if (/^\s|^\/\//.test(value)) {
        line += value.split('\n').length - 1;
        continue;
      }
      if (value === '{') braces++;
      if (value === '}' && --braces < 0 && depth) break;
      if (value.endsWith('"') || value === "'") {
        const raw = value.startsWith('r');
        const end = raw ? '"' + value.slice(1, -1) : value.at(-1);
        if (!raw && src.startsWith('""', i) && end === '"') unsupported(at, 'block strings');
        let text = '';
        const parts = [];
        while (i < src.length && !src.startsWith(end, i)) {
          const ch = src[i++];
          if (ch === '\n') line++;
          if (!raw && ch === '\\') {
            const c = src[i++];
            if (c === 'x' && /^[a-fA-F0-9]{2}$/.test(src.slice(i, i + 2))) {
              text += String.fromCharCode(parseInt(src.slice(i, i + 2), 16));
              i += 2;
            } else {
              const escapes = {
                n: '\n',
                r: '\r',
                t: '\t',
                0: '\0',
                '"': '"',
                "'": "'",
                '\\': '\\',
                $: '$',
              };
              if (!Object.hasOwn(escapes, c)) unsupported(at, 'this escape sequence');
              text += escapes[c];
            }
          } else if (ch === '$' && value === '"') {
            if (src[i] === '$') {
              text += '$';
              i++;
              continue;
            }
            parts.push(text);
            text = '';
            if (src[i] === '{') {
              i++;
              const p = new Parser(scan(depth + 1));
              parts.push(p.expr());
              p.take('<end>');
            } else {
              const word = src.slice(i).match(/^[a-zA-Z_]\w*/)?.[0];
              if (!word) throw errorAt(at, 'Expected an interpolation name');
              parts.push({ kind: 'name', name: word, path, line, from: i, value: word });
              i += word.length;
            }
          } else text += ch;
        }
        if (i >= src.length) throw errorAt(at, 'Unclosed string');
        i += end.length;
        parts.push(text);
        list.push({ ...at, value: '<text>', parts, flavour: value });
      } else list.push(at);
    }
    list.push({ path, line, value: '<end>' });
    return list;
  }
  return scan();
}

const paired = { '(': ')', '{': '}', '[': ']' };
const someConstructor = /^(?:std\.)?Option\.Some$/;
class Parser {
  constructor(ts) {
    this.ts = ts;
    this.pos = 0;
  }
  get t() {
    return this.ts[this.pos];
  }
  get v() {
    return this.t.value;
  }
  get same() {
    return this.ts[this.pos - 1]?.line === this.t.line;
  }
  eat(v) {
    if (this.v !== v) return false;
    this.pos++;
    return true;
  }
  take(v) {
    const t = this.t;
    if (!t || (v && t.value !== v) || (!v && t.value === '<end>'))
      throw errorAt(
        t || this.ts.at(-1),
        'Expected ' + (v || 'a value') + ', found ' + (t?.value || 'end of file'),
      );
    this.pos++;
    return t;
  }
  ident() {
    const t = this.take();
    if (!/^(?:r#)?[A-Za-z_]\w*$/.test(t.value)) throw errorAt(t, 'Expected a name');
    return t.value.replace(/^r#/, '');
  }
  name() {
    let name = this.ident();
    while (this.eat('.')) name += '.' + this.ident();
    return name;
  }
  skipGroup() {
    const start = this.take();
    const close = paired[start.value];
    if (!close) throw errorAt(start, 'Expected a group');
    while (!this.eat(close)) {
      if (Object.hasOwn(paired, this.v)) this.skipGroup();
      else this.take();
    }
  }
  parameters() {
    const names = [];
    if (!this.eat('<')) return names;
    do {
      const t = this.t;
      const name = this.ident();
      if (names.length >= 128) unsupported(t, 'more than 128 type parameters');
      if (names.includes(name)) throw errorAt(t, 'Duplicate type parameter ' + name);
      names.push(name);
      if (this.eat(':')) {
        this.eat('?');
        const bound = this.name().replace(/^std\./, '');
        if (!['Discard', 'Copy', 'Clone', 'Eq', 'Ord', 'Show'].includes(bound))
          unsupported(t, 'user-defined trait bounds');
      }
    } while (this.eat(',') && this.v !== '>');
    this.take('>');
    return names;
  }
  // Read nested angle lists without changing the lexer's >> shift token.
  // In an expression, commit only when followed by a call or constructor.
  typeArgs(optional = false) {
    const start = this.t;
    const args = [];
    let arg = '',
      depth = 1;
    for (let i = this.pos + 1; i < this.ts.length; i++) {
      const v = this.ts[i].value;
      if (v === ',' && depth === 1) {
        if (!arg) break;
        args.push(arg);
        arg = '';
        continue;
      }
      if (v === '<') {
        if (++depth > 64) throw errorAt(start, 'Type nesting is too deep.');
      } else if (!optional && depth === 1 && v === '>=' && arg) {
        // In a declaration such as let n: Option<i32>=… the '=' starts the initializer.
        this.ts[i] = { ...this.ts[i], value: '=', from: this.ts[i].from + 1 };
        this.pos = i;
        return [...args, arg];
      } else if (v === '>' || v === '>>') {
        depth -= v.length;
        if (depth < 0) break;
        if (depth === 0) {
          if (optional && !['(', '.', '{'].includes(this.ts[i + 1]?.value)) return;
          if (v === '>>') arg += '>';
          if (arg) args.push(arg);
          if (!args.length) break;
          this.pos = i + 1;
          return args;
        }
      } else if (!/^(?:[\w#]+|[.,;\[\]])$/.test(v)) break;
      arg += v;
    }
    if (!optional) throw errorAt(start, 'Expected a type argument list');
  }
  annotation() {
    this.eat('view');
    if (this.v === '[' || this.v === '(') {
      this.skipGroup();
      return '';
    }
    const name = this.name();
    return this.v === '<' ? name + '<' + this.typeArgs().join(',') + '>' : name;
  }
  parse(db) {
    let ns = '';
    let skip = false;
    const qualify = (s) => (ns ? ns + '.' + s : s);
    while (this.v !== '<end>') {
      if (this.eat(';') || this.eat('pub') || this.eat('priv')) continue;
      if (this.eat('@')) {
        const t = this.t,
          attr = this.name();
        if (attr === 'skip') skip = true;
        else if (!['derive', 'inline', 'tag'].includes(attr)) unsupported(t, '@' + attr);
        if (this.v === '(') this.skipGroup();
        continue;
      }
      const t = this.take();
      if (t.value === 'namespace') {
        ns = this.name();
        continue;
      }
      if (t.value === 'struct') {
        const name = this.ident();
        const params = this.parameters();
        this.take('{');
        const fields = [];
        while (!this.eat('}')) {
          this.eat('pub') || this.eat('priv');
          const key = this.ident();
          this.take(':');
          const type = this.annotation();
          const value = this.eat('=') ? this.expr() : null;
          fields.push({ key, type, value });
          this.eat(',');
        }
        db.types.set(qualify(name), fields);
        if (params.length) db.typeParams.set(qualify(name), params);
        continue;
      }
      if (t.value === 'const') {
        const name = this.ident();
        const type = this.eat(':') ? this.annotation() : '';
        this.take('=');
        db.constants.set(qualify(name), { ...t, ns, type, expr: this.expr() });
        continue;
      }
      const test = t.value === 'test';
      if (!test && t.value !== 'fn') unsupported(t, 'the declaration ' + t.value);
      const name = test ? this.take('<text>').parts.join('') : this.name();
      const params = test ? [] : this.parameters();
      const args = [];
      if (!test || this.v === '(') {
        if (test) unsupported(t, 'parameterised tests');
        this.take('(');
        while (!this.eat(')')) {
          if (this.v === 'mut') unsupported(this.t, 'mutable user function parameters');
          this.eat('move');
          const binding = this.t;
          const key = this.ident();
          this.take(':');
          args.push({ key, binding, type: this.annotation() });
          if (!this.eat(',')) {
            this.take(')');
            break;
          }
        }
      }
      const result = this.eat('->') ? this.annotation() : '';
      const requirements = [];
      while (this.v !== '{') {
        if (this.eat('requires')) requirements.push(this.expr(0, false));
        else if (this.eat('needs') || this.eat('fails')) this.skipGroup();
        else unsupported(this.t, 'this function signature');
      }
      const f = { ...t, ns, name, params, args, result, requirements, body: this.block(), skip };
      if (test) db.tests.push(f);
      else {
        const key = qualify(name);
        if (db.fns.has(key)) throw errorAt(t, 'Duplicate function ' + key);
        db.fns.set(key, f);
      }
      skip = false;
    }
  }
  block() {
    const t = this.take('{'),
      statements = [];
    while (!this.eat('}')) {
      if (this.eat(';')) continue;
      statements.push(this.expr());
      if (!this.eat(';') && this.same && this.v !== '}')
        throw errorAt(this.t, 'Expected a new line or }');
    }
    return { ...t, kind: 'block', statements };
  }
  items(stop) {
    const args = [];
    while (!this.eat(stop)) {
      this.eat('mut') || this.eat('move');
      args.push(this.expr());
      if (!this.eat(',')) {
        this.take(stop);
        break;
      }
    }
    return args;
  }
  optionMatch(t) {
    const subject = this.expr(0, false);
    this.take('{');
    const arms = [];
    const covered = new Set();
    while (!this.eat('}')) {
      const at = this.t;
      const pattern = this.eat('.') ? this.ident() : this.name().replace(/^(?:std\.)?Option\./, '');
      if (!['Some', 'None', '_'].includes(pattern)) unsupported(at, 'this match pattern');
      let binding;
      if (pattern === 'Some' && (this.v === '(' || this.v === '{')) {
        const open = this.take().value;
        binding = this.t;
        const name = this.ident();
        if (open === '{') {
          if (name !== 'value') throw errorAt(binding, 'Expected the Option field value');
          if (this.eat(':')) {
            binding = this.t;
            this.ident();
          }
          this.eat(',');
        }
        this.take(paired[open]);
      }
      const guard = this.eat('if') ? this.expr() : null;
      this.take('=>');
      const body = this.expr();
      arms.push({ ...at, pattern, binding, guard, body });
      if (!guard) covered.add(pattern);
      if (!this.eat(',') && this.same && this.v !== '}')
        throw errorAt(this.t, 'Expected a comma or a new line between match arms');
    }
    if (!covered.has('_') && (!covered.has('Some') || !covered.has('None')))
      throw errorAt(t, 'Match must cover both .Some and .None');
    return { ...t, kind: 'match', subject, arms };
  }
  prefix(construct) {
    const t = this.take(),
      op = t.value;
    const node = (kind, props = {}) => ({ ...t, kind, ...props });
    if (op === '<text>') return node('text');
    if (/^\d/.test(op)) {
      const clean = op.replaceAll('_', '');
      const hex = /^0[xoObBX]/.test(clean);
      const numeric = clean.replace(hex ? /[ui]\d+$/ : /[uif]\d+$/, '');
      if (numeric.length > 256) unsupported(t, 'very long number literals');
      const n = !hex && /[.eE]|f(?:32|64)$/.test(clean) ? Number(numeric) : BigInt(numeric);
      return node('literal', { literal: n });
    }
    if (op === 'true' || op === 'false') return node('literal', { literal: op === 'true' });
    if (op === '(') {
      if (this.eat(')')) return node('literal', { literal: null });
      const expr = this.expr();
      this.take(')');
      return expr;
    }
    if (op === '[') return node('array', { args: this.items(']') });
    if (op === '{') {
      this.pos--;
      return this.block();
    }
    if (['!', '-', '~', 'move'].includes(op))
      return node('unary', { op, arg: this.expr(14, construct) });
    if (op === 'let') {
      const binding = this.t;
      const name = this.ident();
      if (name === 'mut') unsupported(t, 'the retired let mut syntax');
      const type = this.eat(':') ? this.annotation() : '';
      this.take('=');
      return node('let', { name, binding, type, expr: this.expr() });
    }
    if (op === 'if') {
      const cond = this.expr(0, false),
        yes = this.block();
      const no = this.eat('else') ? (this.v === 'if' ? this.prefix(true) : this.block()) : null;
      return node('if', { cond, yes, no });
    }
    if (op === 'match') return this.optionMatch(t);
    if (op === '.' && (this.v === 'Some' || this.v === 'None'))
      return node('name', { name: 'Option.' + this.ident() });
    if (op === 'for') {
      const binding = this.t;
      const name = this.ident();
      this.take('in');
      const iter = this.expr(0, false);
      return node('for', { name, binding, iter, body: this.block() });
    }
    if (op === 'while' || op === 'loop') {
      if (op === 'loop' && this.v === '(') unsupported(t, 'stateful loops');
      const cond = op === 'while' ? this.expr(0, false) : null;
      return node('while', { cond, body: this.block() });
    }
    if (['return', 'break', 'continue', 'assert', 'fail'].includes(op)) {
      const arg = this.same && this.v !== '}' && this.v !== ';' ? this.expr() : null;
      return node(op, { arg });
    }
    if (op === 'provide') {
      this.take('{');
      const supplied = this.name();
      if (supplied !== 'std.sys.Host') unsupported(t, 'custom service layers');
      this.eat(',');
      this.take('}');
      return this.block();
    }
    if (
      ['defer', 'errdefer', 'try', 'scope', 'fork', 'quote', 'all', 'race', 'race_ok'].includes(op)
    )
      unsupported(t, op);
    if (!/^(?:r#)?[A-Za-z_]\w*$/.test(op)) throw errorAt(t, 'Expected an expression, found ' + op);
    return node('name', { name: op.replace(/^r#/, '') });
  }
  expr(min = 0, construct = true) {
    let a = this.prefix(construct);
    while (true) {
      const t = this.t;
      // A variant on the next line starts the next arm, not a field access.
      if (!this.same && this.v === '.' && ['Some', 'None'].includes(this.ts[this.pos + 1]?.value))
        break;
      if (this.v === '<' && this.same && ['name', 'field'].includes(a.kind)) {
        const types = this.typeArgs(true);
        if (types) {
          a.types = types;
          continue;
        }
      }
      if (this.same && this.eat('(')) {
        a = { ...t, kind: 'call', callee: a, args: this.items(')') };
      } else if (construct && this.v === '{' && someConstructor.test(pathOf(a))) {
        this.take('{');
        const key = this.take('value');
        const value = this.eat(':') ? this.expr() : { ...key, kind: 'name', name: 'value' };
        this.eat(',');
        this.take('}');
        a = { ...t, kind: 'call', callee: a, args: [value] };
      } else if (construct && a.kind === 'name' && /^[A-Z]/.test(a.name) && this.eat('{')) {
        const fields = [];
        while (!this.eat('}')) {
          const field = this.t;
          const key = this.ident();
          const val = this.eat(':') ? this.expr() : { ...field, kind: 'name', name: key };
          fields.push({ key, val });
          this.eat(',');
        }
        a = { ...a, kind: 'struct', fields };
      } else if (this.same && this.eat('[')) {
        const key = this.expr();
        this.take(']');
        a = { ...t, kind: 'index', base: a, key };
      } else if (this.eat('.')) {
        a = { ...t, kind: 'field', base: a, key: this.ident() };
      } else if (this.same && this.eat('?')) {
        // Supported I/O routines throw on failure, so propagation is automatic.
        continue;
      } else {
        const n = binary.get(this.v);
        if (!n || n < min || (!this.same && this.v === '-')) break;
        const op = this.take().value;
        if (op === '??') unsupported(t, 'failure defaults');
        const b = this.expr(n === 1 ? n : n + 1, construct);
        a = { ...t, kind: 'binary', a, op, b };
      }
    }
    return a;
  }
}

class Flow {
  constructor(kind, value) {
    this.kind = kind;
    this.value = value;
  }
}
class Bytes {
  constructor() {
    this.bytes = [];
  }
}
class Range {
  constructor(lo, hi, inclusive) {
    this.lo = lo;
    this.hi = inclusive ? hi + 1n : hi;
  }
  *[Symbol.iterator]() {
    for (let i = this.lo; i < this.hi; i++) yield i;
  }
}
class RecordValue {
  constructor(name) {
    this.name = name;
    this.fields = new Map();
  }
}
class OptionValue extends RecordValue {
  constructor(variant, item, type) {
    super('Option.' + variant);
    this.variant = variant;
    this.type = type;
    if (variant === 'Some') this.fields.set('value', item);
  }
}
function show(v, inspect = false, depth = 0) {
  if (v === null || v === undefined) return '()';
  if (depth > 4) return '…';
  if (typeof v === 'string') return inspect ? JSON.stringify(v.slice(0, 320)) : v;
  const fmt = (value) => show(value, true, depth + 1);
  if (Array.isArray(v))
    return '[' + v.slice(0, 16).map(fmt).join(', ') + (v.length > 16 ? ', …' : '') + ']';
  if (v instanceof Bytes) return 'Bytes(' + v.bytes.length + ')';
  if (v instanceof Range) return v.lo + '..' + v.hi;
  if (v instanceof RecordValue)
    return v.name + ' { ' + [...v.fields].map(([k, val]) => k + ': ' + fmt(val)).join(', ') + ' }';
  return String(v);
}

// Keep pause messages independent of the live heap. Build the Locals preview
// and the hover tree together, bounding the walk even for cyclic collections.
function snapshot(name, v, budget, depth = 0) {
  const record = v instanceof RecordValue;
  const bytes = v instanceof Bytes;
  if (!record && !bytes && !Array.isArray(v)) return { name, value: show(v, true).slice(0, 800) };
  if (depth >= 4) return { name, value: '…' };
  const entries = record ? v.fields : (bytes ? v.bytes : v).entries();
  const children = [];
  const parts = [];
  let truncated = false;
  for (const [key, field] of entries) {
    if (!budget.children || children.length >= (record ? 32 : 16)) {
      parts.push('…');
      truncated = true;
      break;
    }
    budget.children--;
    const child = snapshot(String(key), field, budget, depth + 1);
    children.push(child);
    if (!bytes) parts.push(record ? key + ': ' + child.value : child.value);
  }
  const preview = bytes
    ? show(v, true)
    : record
      ? v.name + ' { ' + parts.join(', ') + ' }'
      : '[' + parts.join(', ') + ']';
  return { name, value: preview.slice(0, 800), children, ...(truncated ? { truncated } : {}) };
}
const optionItem = (type) => type?.match(/^(?:std\.)?Option<(.+)>$/)?.[1];
const noBindings = new Map();
const maxTypeSize = 8192;
// Keep the parser's string type names for the standalone exporter. Only the
// interpreter needs to compare type arguments, including nested applications.
function appliedType(type) {
  const open = type?.indexOf('<') ?? -1;
  if (open < 0 || !type.endsWith('>')) return;
  const args = [];
  let start = open + 1,
    depth = 0;
  for (let i = start; i < type.length - 1; i++) {
    if (type[i] === '<') depth++;
    if (type[i] === '>') depth--;
    if (type[i] === ',' && !depth) {
      args.push(type.slice(start, i));
      start = i + 1;
    }
  }
  args.push(type.slice(start, -1));
  return { name: type.slice(0, open).replace(/^std\./, ''), args };
}
function typeBindings(node, name, params, outer) {
  if (node?.types && node.types.length !== params.length)
    throw errorAt(node, 'Expected ' + params.length + ' type arguments for ' + name);
  if (!params.length) return noBindings;
  return new Map(params.map((key, i) => [key, substitute(node?.types?.[i], outer)]));
}
function substitute(type, types) {
  if (type?.length > maxTypeSize) throw new Error('Offline type expansion limit reached.');
  if (!type || !types?.size) return type;
  let budget = maxTypeSize;
  return type.replace(/[A-Za-z_]\w*/g, (key) => {
    const value = types.get(key) || key;
    budget -= value.length;
    if (budget < 0) throw new Error('Offline type expansion limit reached.');
    return value;
  });
}
function valueType(x, node) {
  if (x instanceof OptionValue) return x.type ? 'Option<' + x.type + '>' : 'Option';
  if (x instanceof RecordValue) return x.specialisation || x.name;
  if (Array.isArray(x)) return 'Vec';
  const literal = node?.kind === 'literal' ? node.value : '';
  if (typeof x === 'bigint') return literal.match(/[ui](?:8|16|32|64)$/)?.[0] || 'integer';
  if (typeof x === 'number') return literal.match(/f(?:32|64)$/)?.[0] || 'float';
  if (typeof x === 'string') return 'str';
  if (typeof x === 'boolean') return 'bool';
  return '';
}
function typed(t, x, type) {
  if (!type) return x;
  const item = optionItem(type);
  if (item && x instanceof OptionValue && x.variant === 'Some')
    typed(t, x.fields.get('value'), item);
  if (
    (type.includes('<') &&
      !item &&
      !/^(?:std\.)?Vec</.test(type) &&
      (!(x instanceof RecordValue) ||
        !x.specialisation ||
        (!specialises(type, x.specialisation) && !specialises(x.specialisation, type)))) ||
    ((item || type === 'Option') && !(x instanceof OptionValue)) ||
    (type === 'str' && typeof x !== 'string') ||
    (type === 'bool' && typeof x !== 'boolean') ||
    (type === 'integer' && typeof x !== 'bigint') ||
    (type === 'float' && typeof x !== 'number')
  )
    throw errorAt(t, 'Expected ' + type + ', found ' + valueType(x));
  if (/^f(32|64)$/.test(type)) return Number(x);
  if (/^[iu](8|16|32|64)$/.test(type)) {
    const width = BigInt(type.slice(1)),
      signed = type[0] === 'i';
    const limit = 1n << (width - (signed ? 1n : 0n));
    if (typeof x !== 'bigint' || x >= limit || x < (signed ? -limit : 0n))
      throw errorAt(t, 'Value outside ' + type + ' range');
  }
  return x;
}

function specialises(actual, general) {
  if (actual === general) return true;
  if (general === 'integer') return /^[iu]\d+$/.test(actual);
  if (general === 'float') return /^f\d+$/.test(actual);
  if (general === 'Vec') return /^(?:std\.)?Vec<.+>$/.test(actual);
  if (general === 'Option') return !!optionItem(actual);
  const a = appliedType(actual),
    b = appliedType(general);
  return (
    a &&
    b &&
    a.name === b.name &&
    a.args.length === b.args.length &&
    a.args.every((arg, i) => specialises(arg, b.args[i]))
  );
}

// Each invocation has its own substitutions. A None without an explicit
// payload type leaves the parameter free for a later argument to determine.
function bindType(t, type, actual, types) {
  if (!actual) return;
  const formal = appliedType(type);
  if (formal) {
    const concrete = appliedType(actual);
    if (concrete && concrete.name === formal.name && concrete.args.length === formal.args.length)
      formal.args.forEach((arg, i) => bindType(t, arg, concrete.args[i], types));
    return;
  }
  if (!types.has(type)) return;
  const previous = types.get(type);
  if (!previous || specialises(actual, previous)) types.set(type, actual);
  else if (!specialises(previous, actual))
    throw errorAt(t, 'Expected ' + previous + ' for ' + type + ', found ' + actual);
}
function calculate(t, op, a, b) {
  if (
    (typeof a === 'number' && typeof b === 'bigint') ||
    (typeof b === 'number' && typeof a === 'bigint')
  ) {
    a = Number(a);
    b = Number(b);
  }
  if (op === '==' || op === '!=') {
    if (typeof a === 'object' && a !== null) unsupported(t, 'object equality');
    return op === '==' ? a === b : a !== b;
  }
  if (op === '..' || op === '..=') {
    if (typeof a !== 'bigint' || typeof b !== 'bigint') unsupported(t, 'non-integer ranges');
    return new Range(a, b, op === '..=');
  }
  if (op === '<') return a < b;
  if (op === '>') return a > b;
  if (op === '>=') return a >= b;
  if (op === '<=') return a <= b;
  if (!['bigint', 'number'].includes(typeof a) || typeof a !== typeof b)
    throw errorAt(t, 'Expected numbers for ' + op);
  if ((op === '/' || op === '%') && b === 0n) throw errorAt(t, 'Division by zero');
  if ((op === '<<' || op === '>>') && (b < 0n || b >= 64n)) throw errorAt(t, 'Invalid shift count');
  let answer;
  switch (op) {
    case '+':
      answer = a + b;
      break;
    case '-':
      answer = a - b;
      break;
    case '*':
      answer = a * b;
      break;
    case '/':
      answer = a / b;
      break;
    case '%':
      answer = a % b;
      break;
    case '&':
      answer = a & b;
      break;
    case '^':
      answer = a ^ b;
      break;
    case '|':
      answer = a | b;
      break;
    case '<<':
      answer = a << b;
      break;
    case '>>':
      answer = a >> b;
      break;
    default:
      unsupported(t, 'operator ' + op);
  }
  if (typeof answer === 'bigint' && (answer >= 1n << 64n || answer < -(1n << 63n)))
    throw errorAt(t, 'Integer overflow');
  return answer;
}
function pathOf(a) {
  if (a.kind === 'name') return a.name;
  if (a.kind === 'field') {
    const base = pathOf(a.base);
    if (base) return base + '.' + a.key;
  }
  return '';
}
function lookup(table, ns, name) {
  return table.get(ns ? ns + '.' + name : name) ?? table.get(name);
}
const maxBytes = 2_000_000;
function byteText(t, x) {
  if (typeof x === 'string') return x;
  if (x instanceof Bytes) x = x.bytes;
  if (!Array.isArray(x)) throw errorAt(t, 'Expected text or bytes');
  try {
    return decoder.decode(Uint8Array.from(x, Number));
  } catch {
    throw errorAt(t, 'Invalid UTF-8 bytes');
  }
}

class Machine {
  constructor(db, host, debug, breakpoints) {
    this.db = db;
    this.host = host;
    this.stack = [];
    this.steps = 0;
    this.outputSize = 0;
    this.debug = debug;
    this.setBreakpoints(breakpoints);
    this.command = this.stops.size ? 'continue' : 'step';
  }
  setBreakpoints(items) {
    this.stops = new Set(items.map(({ path, line }) => path + ':' + line));
  }
  output(s, stream = 'stdout') {
    this.outputSize += s.length + 1;
    if (this.outputSize > maxBytes)
      throw new Error('Offline output limit reached. Use the native Blood compiler.');
    this.host.output(s, stream);
  }
  async point(t, f) {
    f.line = t.line;
    if (++this.steps > 500000)
      throw errorAt(
        t,
        'Offline step limit reached. Use the native Blood compiler for longer runs.',
      );
    if (!this.debug) return;
    const depth = this.stack.length;
    const stop =
      this.stops.has(t.path + ':' + t.line) ||
      this.command === 'step' ||
      (this.command === 'over' && depth <= this.depth) ||
      (this.command === 'out' && depth < this.depth);
    if (!stop) return;
    const budget = { locals: 512, children: 1024 };
    const frames = [...this.stack].reverse().map((frame) => {
      const visible = new Map();
      for (const scope of frame.scopes) for (const [name, slot] of scope) visible.set(name, slot);
      const locals = [];
      for (const [name, { value, binding }] of visible) {
        if (!budget.locals) break;
        budget.locals--;
        const { line, from } = binding;
        locals.push({ ...snapshot(name, value, budget), line, from });
      }
      return {
        name: frame.name,
        path: frame.path,
        line: frame.line,
        locals,
      };
    });
    const response = await this.host.pause({ path: t.path, line: t.line, frames });
    if (response?.breakpoints) this.setBreakpoints(response.breakpoints);
    this.command = response?.command || 'continue';
    this.depth = depth;
  }
  async invoke(fn, args, caller) {
    if (this.stack.length >= 160) throw errorAt(caller, 'Offline call depth limit reached.');
    if (fn.args.length !== args.length)
      throw errorAt(caller, 'Expected ' + fn.args.length + ' arguments for ' + fn.name);
    const outer = this.stack.at(-1);
    const types = typeBindings(caller.callee, fn.name, fn.params, outer?.types);
    if (types.size) {
      for (const [i, arg] of fn.args.entries()) {
        // A dot call prepends the receiver to its source arguments.
        const node =
          caller.args.length === args.length
            ? caller.args[i]
            : i
              ? caller.args[i - 1]
              : caller.callee.base;
        const actual = node?.kind === 'name' && this.local(outer, node.name)?.type;
        bindType(node || caller, arg.type, actual || valueType(args[i], node), types);
      }
    }
    const locals = new Map();
    for (const [i, { key, binding, type: declared }] of fn.args.entries()) {
      const type = substitute(declared, types);
      locals.set(key, { value: typed(caller, args[i], type), type, declared, binding });
    }
    const f = {
      name: fn.name,
      path: fn.path,
      ns: fn.ns,
      line: fn.line,
      scopes: [locals],
      types,
      result: fn.result,
    };
    this.stack.push(f);
    try {
      // Honour explicit stops on the function header without adding an
      // extra step on every call or stopping twice on a one-line body.
      const first = fn.requirements[0] ?? fn.body.statements[0];
      if (this.debug && this.stops.has(fn.path + ':' + fn.line) && fn.line !== first?.line)
        await this.point(fn, f);
      for (const req of fn.requirements) {
        await this.point(req, f);
        if (!(await this.visit(req, f))) throw errorAt(req, 'Precondition failed in ' + fn.name);
      }
      let result;
      try {
        result = await this.block(fn.body, f, new Map(), true);
      } catch (e) {
        if (!(e instanceof Flow)) throw e;
        if (e.kind !== 'return') throw errorAt(f, e.kind + ' outside loop');
        result = e.value;
      }
      return typed(f, result, substitute(fn.result, types));
    } catch (e) {
      if (e.path !== undefined) throw e;
      throw errorAt(f, e.message || 'Offline runtime error');
    } finally {
      this.stack.pop();
    }
  }
  local(f, name) {
    for (let i = f.scopes.length - 1; i >= 0; i--) {
      const slot = f.scopes[i].get(name);
      if (slot) return slot;
    }
  }
  async block(a, f, scope = new Map(), tail = false) {
    f.scopes.push(scope);
    let result = null,
      previous = 0;
    try {
      for (const t of a.statements) {
        if (t.line !== previous) await this.point(t, f);
        previous = t.line;
        result = await this.visit(t, f, tail && t === a.statements.at(-1));
      }
      return result;
    } finally {
      f.scopes.pop();
    }
  }
  async place(t, f) {
    if (t.kind === 'name') {
      const slot = this.local(f, t.name);
      if (!slot) throw errorAt(t, 'Unknown variable ' + t.name);
      return {
        read: () => slot.value,
        write: (v) => {
          slot.value = typed(t, v, slot.type);
        },
      };
    }
    const base = await this.visit(t.base, f);
    if (t.kind === 'field' && base instanceof RecordValue && base.fields.has(t.key)) {
      return {
        read: () => base.fields.get(t.key),
        write: (v) => base.fields.set(t.key, typed(t, v, base.fieldTypes?.get(t.key))),
      };
    }
    if (t.kind === 'index' && Array.isArray(base)) {
      const key = Number(await this.visit(t.key, f));
      if (!Number.isInteger(key) || key < 0 || key >= base.length)
        throw errorAt(t, 'Index outside collection');
      return {
        read: () => base[key],
        write: (v) => {
          base[key] = v;
        },
      };
    }
    unsupported(t, 'this field or index');
  }
  async visit(a, f, tail = false) {
    if (!a) return null;
    const run = (x) => this.visit(x, f);
    switch (a.kind) {
      case 'literal':
        return a.literal;
      case 'text': {
        let text = '';
        for (const x of a.parts) {
          text += typeof x === 'string' ? x : show(await run(x));
          if (text.length > maxBytes) throw errorAt(a, 'Offline string limit reached');
        }
        if (a.flavour === "'") return BigInt(text.codePointAt(0));
        return a.flavour === 'b"' ? Array.from(encoder.encode(text), BigInt) : text;
      }
      case 'name': {
        if (a.name === 'Option.None') return this.option(a, f, 'None', []);
        const slot = this.local(f, a.name);
        if (slot) {
          if (tail && f.result && slot.declared !== f.result && f.types.has(slot.declared))
            throw errorAt(a, 'Expected ' + f.result + ', found type parameter ' + slot.declared);
          return slot.value;
        }
        const c = lookup(this.db.constants, f.ns, a.name);
        if (!c) throw errorAt(a, 'Unknown name ' + a.name);
        if (c.busy) throw errorAt(a, 'Circular constant ' + a.name);
        if (!Object.hasOwn(c, 'cached')) {
          c.busy = true;
          try {
            c.cached = typed(
              c,
              await this.visit(c.expr, { ...f, ns: c.ns, scopes: [new Map()] }),
              c.type,
            );
          } finally {
            c.busy = false;
          }
        }
        return c.cached;
      }
      case 'let': {
        const type = substitute(a.type, f.types);
        const value = typed(a, await run(a.expr), type);
        if (a.name !== '_')
          f.scopes.at(-1).set(a.name, { value, type, declared: a.type, binding: a.binding });
        return null;
      }
      case 'unary': {
        const x = await run(a.arg);
        return a.op === '!' ? !x : a.op === '-' ? -x : a.op === '~' ? ~x : x;
      }
      case 'binary': {
        if (binary.get(a.op) === 1) {
          const ref = await this.place(a.a, f);
          const b = await run(a.b);
          ref.write(a.op === '=' ? b : calculate(a, a.op[0], ref.read(), b));
          return null;
        }
        const left = await run(a.a);
        if (a.op === '&&') return left && (await run(a.b));
        if (a.op === '||') return left || (await run(a.b));
        return calculate(a, a.op, left, await run(a.b));
      }
      case 'if':
        return this.visit((await run(a.cond)) ? a.yes : a.no, f, tail);
      case 'block':
        return this.block(a, f, new Map(), tail);
      case 'match': {
        const subject = await run(a.subject);
        if (!(subject instanceof OptionValue)) unsupported(a, 'matching values other than Option');
        const arg = a.subject.kind === 'call' && a.subject.args[0];
        const declared =
          a.subject.kind === 'name'
            ? optionItem(this.local(f, a.subject.name)?.declared)
            : arg?.kind === 'name' && someConstructor.test(pathOf(a.subject.callee))
              ? this.local(f, arg.name)?.declared
              : '';
        for (const arm of a.arms) {
          if (arm.pattern !== '_' && arm.pattern !== subject.variant) continue;
          const scope = new Map();
          const binding = arm.binding;
          if (binding && binding.value !== '_')
            scope.set(binding.value, {
              binding,
              value: subject.fields.get('value'),
              type: subject.type,
              declared,
            });
          f.scopes.push(scope);
          try {
            if (arm.guard && !(await run(arm.guard))) continue;
            if (arm.line !== a.line) await this.point(arm, f);
            return await this.visit(arm.body, f, tail);
          } finally {
            f.scopes.pop();
          }
        }
        throw errorAt(a, 'No matching Option arm');
      }
      case 'for':
      case 'while': {
        const values = a.kind === 'for' ? await run(a.iter) : null;
        if (a.kind === 'for' && !(values instanceof Range) && !Array.isArray(values))
          unsupported(a, 'this iterator');
        const iterator = values?.[Symbol.iterator]();
        let first = true;
        while (true) {
          const scope = new Map();
          if (iterator) {
            const item = iterator.next();
            if (item.done) break;
            if (a.name !== '_') scope.set(a.name, { value: item.value, binding: a.binding });
          } else if (a.cond && !(await run(a.cond))) break;
          if (!first) await this.point(a, f);
          first = false;
          try {
            await this.block(a.body, f, scope);
          } catch (e) {
            if (!(e instanceof Flow) || e.kind === 'return') throw e;
            if (e.kind === 'break') return e.value;
          }
        }
        return null;
      }
      case 'assert':
        if (!(await run(a.arg))) throw errorAt(a, 'Assertion failed');
        return null;
      case 'fail':
        throw errorAt(a, 'Blood failure: ' + show(await run(a.arg)));
      case 'return':
      case 'break':
      case 'continue':
        throw new Flow(a.kind, await this.visit(a.arg, f, a.kind === 'return'));
      case 'array': {
        const values = [];
        for (const x of a.args) values.push(await run(x));
        return values;
      }
      case 'struct': {
        const fields = lookup(this.db.types, f.ns, a.name);
        if (!fields) throw errorAt(a, 'Unknown struct ' + a.name);
        const params = lookup(this.db.typeParams, f.ns, a.name) || [];
        const types = typeBindings(a, a.name, params, f.types);
        const r = new RecordValue(a.name);
        for (const { key, val } of a.fields) {
          const field = fields.find((field) => field.key === key);
          if (!field) throw errorAt(a, 'Unknown field ' + key);
          const value = await run(val);
          if (types.size) {
            const actual = val.kind === 'name' && this.local(f, val.name)?.type;
            bindType(val, field.type, actual || valueType(value, val), types);
          }
          r.fields.set(key, value);
        }
        for (const field of fields) {
          if (!r.fields.has(field.key)) {
            if (!field.value) throw errorAt(a, 'Missing field ' + field.key);
            const value = await run(field.value);
            if (types.size) bindType(field.value, field.type, valueType(value, field.value), types);
            r.fields.set(field.key, value);
          }
        }
        if (types.size) {
          r.specialisation = a.name + '<' + [...types.values()].join(',') + '>';
          if (r.specialisation.length > maxTypeSize)
            throw errorAt(a, 'Offline type expansion limit reached.');
          r.fieldTypes = new Map();
        }
        for (const field of fields) {
          const type = substitute(field.type, types);
          r.fieldTypes?.set(field.key, type);
          r.fields.set(field.key, typed(a, r.fields.get(field.key), type));
        }
        return r;
      }
      case 'index':
      case 'field':
        if (a.key === 'None' && /^(?:std\.)?Option$/.test(pathOf(a.base)))
          return this.option(a.base, f, 'None', []);
        return (await this.place(a, f)).read();
      case 'call': {
        const args = [];
        for (const x of a.args) args.push(await run(x));
        const name = pathOf(a.callee);
        const fn = lookup(this.db.fns, f.ns, name);
        if (fn) return this.invoke(fn, args, a);
        if (someConstructor.test(name))
          return this.option(a.callee.base || a.callee, f, 'Some', args, a.args[0]);
        if (name === 'Some')
          throw errorAt(
            a.callee,
            'Unbound name Some. Use Option.Some(...) to construct an Option.',
          );
        if (a.callee.kind === 'field' && (!name || this.local(f, name.split('.')[0]))) {
          const value = await run(a.callee.base),
            method = a.callee.key;
          if (value instanceof RecordValue) {
            const impl = lookup(this.db.fns, f.ns, value.name + '.' + method);
            if (impl) return this.invoke(impl, [value, ...args], a);
          }
          return this.method(a, f, value, method, args);
        }
        return this.builtin(a, name, args);
      }
      default:
        unsupported(a, a.kind);
    }
  }

  option(t, f, variant, args, node) {
    if (t.types && t.types.length !== 1) throw errorAt(t, 'Expected one type argument for Option');
    if (args.length !== (variant === 'Some' ? 1 : 0))
      throw errorAt(t, 'Option.Some expects one argument');
    const explicit = substitute(t.types?.[0], f.types);
    if (variant === 'None') return new OptionValue(variant, undefined, explicit);
    const actual = node.kind === 'name' && this.local(f, node.name)?.type;
    const type = explicit || actual || valueType(args[0], node);
    if (type.length > maxTypeSize) throw errorAt(t, 'Offline type expansion limit reached.');
    return new OptionValue(variant, typed(t, args[0], type), type);
  }

  async method(t, f, value, method, args) {
    const x = args[0],
      y = args[1];
    if (method === 'len' || method === 'is_empty') {
      const length =
        typeof value === 'string'
          ? encoder.encode(value).length
          : value instanceof Bytes
            ? value.bytes.length
            : Array.isArray(value)
              ? value.length
              : null;
      if (length !== null) return method === 'len' ? BigInt(length) : length === 0;
    }
    if (typeof value === 'string') {
      switch (method) {
        case 'trim':
          return value.trim();
        case 'contains':
          return value.includes(x);
        case 'starts_with':
          return value.startsWith(x);
        case 'ends_with':
          return value.endsWith(x);
        case 'split':
          return value.split(x);
        case 'byte': {
          const n = encoder.encode(value)[Number(x)];
          if (n === undefined) throw errorAt(t, 'Index outside string');
          return BigInt(n);
        }
        case 'push': {
          const ref = await this.place(t.callee.base, f);
          if (typeof x !== 'string' || value.length + x.length > maxBytes)
            throw errorAt(t, 'Invalid string append');
          ref.write(value + x);
          return null;
        }
      }
    }
    if (value instanceof Bytes) {
      switch (method) {
        case 'clear':
          value.bytes = [];
          return null;
        case 'to_str':
          return byteText(t, value);
        case 'push_str':
          for (const b of encoder.encode(x)) value.bytes.push(b);
          return null;
        case 'push_byte':
          value.bytes.push(Number(x));
          return null;
        case 'view_of':
          return value.bytes.map(BigInt);
      }
    }
    if (Array.isArray(value)) {
      switch (method) {
        case 'push':
          if (value.length > 100000) throw errorAt(t, 'Offline collection limit reached');
          value.push(x);
          return null;
        case 'clear':
          value.length = 0;
          return null;
        case 'pop':
          if (!value.length) throw errorAt(t, 'Empty vector');
          return value.pop();
        case 'contains':
          return value.includes(x);
        case 'to_str':
          return byteText(t, value);
        case 'slice':
          return value.slice(Number(x), Number(y));
        case 'view_of':
          return value;
      }
    }
    if (typeof value === 'bigint' || typeof value === 'number') {
      if (/^to_[ui](8|16|32|64)$/.test(method))
        return typed(
          t,
          typeof value === 'bigint' ? value : BigInt(Math.trunc(value)),
          method.slice(3),
        );
      if (/^to_f(32|64)$/.test(method)) return Number(value);
    }
    if (method === 'clone' && (typeof value !== 'object' || Array.isArray(value)))
      return Array.isArray(value) ? [...value] : value;
    unsupported(t, 'the method ' + method);
  }
  async builtin(t, name, args) {
    const [x, y, z] = args;
    switch (name) {
      case 'std.sys.Stdio.write_out':
        this.output(byteText(t, x));
        return null;
      case 'std.sys.Stdio.write_err_bytes':
        this.output(byteText(t, x), 'stderr');
        return null;
      case 'std.sys.Stdio.eprintln':
        this.output(show(x) + '\n', 'stderr');
        return null;
      case 'dbg':
        this.output(show(x, true) + '\n', 'stderr');
        return x;
      case 'std.sys.Stdio.read_in':
      case 'std.sys.Stdio.read_all_bytes': {
        if (!this.host.input) unsupported(t, 'reading stdin');
        const all = name.endsWith('all_bytes');
        const bytes = all ? [] : x?.bytes;
        if (!bytes) throw errorAt(t, 'Expected a mutable bytes buffer');
        const before = bytes.length;
        do {
          const s = await this.host.input();
          if (s == null || s === '') break;
          const line = encoder.encode(s);
          if (
            bytes.length + line.length > maxBytes ||
            (all && bytes.length + line.length > Number(x))
          )
            throw errorAt(t, 'Input too long');
          for (const b of line) bytes.push(b);
        } while (all);
        return all ? bytes.map(BigInt) : BigInt(bytes.length - before);
      }
      case 'std.bytes.Bytes.new':
        return new Bytes();
      case 'std.bytes.of_str':
        return Array.from(encoder.encode(x), BigInt);
      case 'std.text.from_utf8':
      case 'std.text.from_utf8_slice':
        return byteText(t, x);
      case 'std.text.show':
        return show(x);
      case 'std.text.join': {
        if (!Array.isArray(x) || typeof y !== 'string' || x.some((s) => typeof s !== 'string'))
          throw errorAt(t, 'Expected a vector of strings and separator');
        if (x.reduce((n, s) => n + s.length + y.length, 0) > maxBytes)
          throw errorAt(t, 'Offline string limit reached');
        return x.join(y);
      }
      case 'Vec.new':
      case 'std.Vec.new':
        return [];
      case 'std.num.min':
        return x < y ? x : y;
      case 'std.num.max':
        return x > y ? x : y;
      case 'std.num.clamp':
        return x < y ? y : x > z ? z : x;
      case 'std.num.parse_u64':
      case 'std.num.parse_i64': {
        if (typeof x !== 'string' || !/^-?\d+$/.test(x)) throw errorAt(t, 'Expected an integer');
        return typed(t, BigInt(x), name.slice(-3));
      }
      default:
        unsupported(t, 'the function ' + (name || 'at this location'));
    }
  }
}

export function parseProject(files, mode = 'run') {
  const db = {
    tests: [],
    constants: new Map(),
    types: new Map(),
    typeParams: new Map(),
    fns: new Map(),
  };
  for (const { path, text } of files) {
    if (!/\.blood$/i.test(path) || /(^|\/)(package|workspace)\.blood$/i.test(path)) continue;
    if (
      mode !== 'test' &&
      files.length > 1 &&
      (/(?:_tests|_spec|\/tests|^tests)\.blood$/i.test(path) || /(^|\/)tests\//i.test(path))
    )
      continue;
    try {
      new Parser(tokens(text, path)).parse(db);
    } catch (e) {
      if (e.path !== undefined) throw e;
      throw errorAt(
        { path, line: 1 },
        'Unable to parse offline: ' + e.message + '. Use the native Blood compiler.',
      );
    }
  }
  return db;
}

export async function execute({ files, mode = 'run', entry = '', breakpoints = [] }, host) {
  const db = parseProject(files, mode);
  const machine = new Machine(db, host, mode === 'debug', breakpoints);
  if (mode === 'test') {
    let passed = 0,
      failed = 0,
      skipped = 0;
    for (const test of db.tests) {
      if (test.skip) {
        machine.output('skip  ' + test.name + '\n');
        skipped++;
        continue;
      }
      try {
        await machine.invoke(test, [], test);
        passed++;
        machine.output('pass  ' + test.name + '\n');
      } catch (e) {
        failed++;
        machine.output(
          'fail  ' + test.name + '\n  ' + e.path + ':' + e.line + '  ' + e.message + '\n',
          'stderr',
        );
      }
    }
    machine.output(passed + ' passed, ' + failed + ' failed, ' + skipped + ' skipped\n');
    return failed ? 1 : passed ? 0 : 2;
  }
  const main =
    db.fns.get(entry || 'main') ||
    (!entry ? [...db.fns.values()].find((fn) => fn.name === 'main') : null);
  if (!main)
    throw Object.assign(new Error('Entry point ' + (entry || 'main') + ' was not found.'), {
      missingEntry: entry || 'main',
    });
  const result = await machine.invoke(main, [], main);
  return main.result === 'u8' ? Number(result) : 0;
}
