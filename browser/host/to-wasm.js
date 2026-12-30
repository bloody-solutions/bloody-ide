// Standalone subset backend for the offline parser. No host imports, start
// section or JS in the result. For terminal exports, call main(), then read
// memory[stdout .. stdout + stdout_len] as UTF-8. Each call resets the arena.
import { webFrame } from './web-frame.js';

const utf8 = new TextEncoder();
const I32 = 0x7f, I64 = 0x7e, VOID = 0x40;
const OUT = 2 ** 21, MEM = 2 ** 24, STEPS = 500000;
const MAX_NODES = 20000, MAX_FUNCTIONS = 2048;
const integer = (type) => /^[ui](8|16|32|64)$/.test(type);
const wasmType = (type) => integer(type) ? I64 : type && type !== '!' ? I32 : VOID;
const signed = (type) => type[0] === 'i';
const bits = (type) => Number(type.slice(1));
function error(t, message) {
  throw Object.assign(new Error('Wasm export: ' + message), { path: t?.path, line: t?.line });
}
function unsupported(t, feature) {
  error(t, 'unsupported ' + feature + ' in the browser subset. Use the native Blood compiler.');
}

// Unsigned section sizes/indices and signed two's-complement constants.
function u(n) {
  const b = [];
  while (n >= 128) {
    b.push((n & 127) | 128);
    n >>>= 7;
  }
  return [...b, n];
}
function leb(value, width) {
  let n = BigInt.asIntN(width, BigInt(value));
  const b = [];
  while (n < -64n || n >= 64n) {
    b.push(Number(n & 127n) | 128);
    n >>= 7n;
  }
  return [...b, Number(n & 127n)];
}
const i = (v) => [0x41, leb(v, 32)], j = (v) => [0x42, leb(v, 64)];
const get = (n) => [0x20, u(n)], set = (n) => [0x21, u(n)], tee = (n) => [0x22, u(n)];
const call = (n) => [0x10, u(n)], brIf = (n) => [0x0d, u(n)];
const load = (off = 0) => [0x28, 0, u(off)], store = (off = 0) => [0x36, 0, u(off)];
const copy = [0xfc, 10, 0, 0]; // memory.copy
const size = (n) => [get(n), load()], data = (n) => [get(n), i(4), 0x6a];
const vec = (items) => [u(items.length), items];
const sized = (data) => {
  const bytes = data.flat(Infinity);
  return [u(bytes.length), bytes];
};
const section = (id, data) => [id, sized(data)];
const exported = (name, kind, index) => [vec([...utf8.encode(name)]), kind, u(index)];
const global32 = (v, mutable = 1) => [I32, mutable, i(v), 0x0b];

// Trap codes live in a readable global for repeatable diagnostics in a worker.
export const wasmTraps = [
  '', 'Integer overflow', 'Division by zero', 'Shift out of bounds',
  'Assertion failed', 'Precondition failed', 'Index outside collection',
  'Wasm output limit reached', 'Wasm memory limit reached', 'Wasm step limit reached',
];
const trapIf = (code) => [0x04, VOID, i(code), 0x24, 4, 0x00, 0x0b];
const tick = [0x23, 3, 0x45, trapIf(9), 0x23, 3, i(1), 0x6b, 0x24, 3];

// The first 2 MiB contain stdout. Constants and a bounded bump allocator
// follow it. String and array pointers address a u32 length, then payload.
const ALLOC = 0, WRITE = 1, JOIN = 2, DECIMAL = 3;
function runtime() {
  const digit = (value) => [get(2), i(1), 0x6b, tee(2), value, 0x3a, 0, 0];
  return [
    { args: [I32], result: I32, code: [
      0x23, 2, 0x23, 2, get(0), 0x6a, 0x24, 2,
      0x23, 2, i(MEM), 0x4b, trapIf(8),
    ] },
    { args: [I32], result: VOID, code: [
      0x23, 1, size(0), 0x6a, i(OUT), 0x4b, trapIf(7),
      0x23, 1, data(0), size(0), copy, 0x23, 1, size(0), 0x6a, 0x24, 1,
    ] },
    { args: [I32, I32], result: I32, locals: [I32], code: [
      size(0), size(1), 0x6a, i(4), 0x6a, call(ALLOC), tee(2),
      size(0), size(1), 0x6a, store(),
      data(2), data(0), size(0), copy,
      data(2), size(0), 0x6a, data(1), size(1), copy, get(2),
    ] },
    // Work backwards using unsigned magnitude, including i64::MIN.
    { args: [I64, I32], result: I32, locals: [I32, I32], code: [
      i(24), call(ALLOC), i(24), 0x6a, tee(2), set(3),
      get(1), get(0), j(0), 0x53, 0x71, tee(1), 0x04, VOID,
        j(0), get(0), 0x7d, set(0), 0x0b,
      0x03, VOID,
        digit([get(0), j(10), 0x82, 0xa7, i(48), 0x6a]),
        get(0), j(10), 0x80, tee(0), 0x50, 0x45, brIf(0),
      0x0b,
      get(1), 0x04, VOID, digit(i(45)), 0x0b,
      get(2), i(4), 0x6b, get(3), get(2), 0x6b, store(),
      get(2), i(4), 0x6b,
    ] },
  ];
}
function moduleBytes(functions, globals, data, exports, memory = MEM) {
  const signatures = functions.map(({args, result}) =>
    [0x60, vec(args), vec(result === VOID ? [] : [result])]);
  const bodies = functions.map(({locals = [], code}) =>
    sized([vec(locals.map((t) => [1, t])), code, 0x0b]));
  // Keep the potentially large UTF-8 data segment out of the nested code
  // arrays. No spread calls on source-controlled strings or instruction lists.
  const segment = [1, 0, i(OUT), 0x0b, u(data.length)].flat(Infinity);
  const header = [
    0, 97, 115, 109, 1, 0, 0, 0,
    section(1, vec(signatures)),
    section(3, vec(functions.map((_, n) => u(n)))),
    section(5, [1, 1, u(memory >> 16), u(memory >> 16)]),
    section(6, vec(globals)),
    section(7, vec(exports)),
    section(10, vec(bodies)),
    11, u(segment.length + data.length), segment,
  ].flat(Infinity);
  const bytes = new Uint8Array(header.length + data.length);
  bytes.set(header);
  bytes.set(data, header.length);
  return bytes;
}

function path(t) {
  if (t.kind === 'name') return t.name;
  if (t.kind === 'field') {
    const base = path(t.base);
    if (base) return base + '.' + t.key;
  }
  return '';
}
const resolve = (map, ns, name) => ns && map.has(ns + '.' + name) ? ns + '.' + name : name;
const value = (type, ...code) => ({ type, code });
const discard = (v) => [v.code, wasmType(v.type) === VOID ? [] : 0x1a];
const suffix = (t) => t.value.match(/[ui](?:8|16|32|64)$/)?.[0];
const cmp = new Map([['==', 0x51], ['!=', 0x52], ['<', 0x53], ['>', 0x55], ['<=', 0x57], ['>=', 0x59]]);
const shift = (op) => op === '<<' || op === '>>';
function narrow(type) {
  const n = bits(type);
  if (n === 64) return [];
  return signed(type) ? [{8: 0xc2, 16: 0xc3, 32: 0xc4}[n]] : [j((1n << BigInt(n)) - 1n), 0x83];
}
function literal(t, n, type) {
  if (!integer(type)) error(t, 'Expected ' + type + ', found an integer.');
  const fit = signed(type) ? BigInt.asIntN : BigInt.asUintN;
  if (fit(bits(type), n) !== n) error(t, 'Value outside ' + type + ' range.');
  return value(type, j(n));
}

class FunctionBody {
  constructor(program, fn) {
    this.p = program;
    this.fn = fn;
    this.ns = fn.ns;
    this.scope = new Map();
    this.locals = [];
    this.depth = 0;
    this.nesting = 0;
    this.constants = new Set();
    if (fn.args.length > 512) unsupported(fn, 'more than 512 parameters');
    for (const {key, type} of fn.args) {
      if (this.scope.has(key)) error(fn, 'Duplicate parameter ' + key);
      this.scope.set(key, {n: this.scope.size, type: this.type(type, fn), param: true});
    }
    this.result = this.returnType(fn);
  }
  type(name, t, ns = this.ns) {
    if (integer(name) || name === 'str' || name === 'bool') return name;
    const type = resolve(this.p.db.types, ns, name);
    if (!this.p.db.types.has(type)) unsupported(t, name || 'aggregate annotation');
    return type;
  }
  returnType(fn) {
    if (fn.result) return this.type(fn.result, fn, fn.ns);
    // The parser elides aggregate annotations. Only infer literal arrays
    // whose elements have a statically identifiable type.
    const last = fn.body.statements.at(-1);
    if (last?.kind === 'array') {
      const first = last.args[0];
      if (first?.kind === 'struct') return '[' + this.type(first.name, first, fn.ns);
      if (first?.kind === 'literal' && typeof first.literal === 'bigint' && suffix(first))
        return '[' + suffix(first);
      unsupported(last, 'untyped array return');
    }
    return '';
  }
  temp(type) {
    return this.fn.args.length + this.locals.push(wasmType(type)) - 1;
  }
  bind(name, type) {
    const n = this.temp(type);
    if (name !== '_') this.scope.set(name, { n, type });
    return n;
  }
  local(name) {
    for (let frame = this.scope; frame; frame = frame.outer) {
      if (frame.has(name)) return frame.get(name);
    }
  }
  lookup(table, name) {
    return table.get(resolve(table, this.ns, name));
  }
  field(type, t) {
    if (!this.p.layouts.has(type)) {
      const fields = this.p.db.types.get(type);
      if (!fields) unsupported(t, 'field ' + t.key + ' on ' + type);
      const ns = type.slice(0, Math.max(type.lastIndexOf('.'), 0));
      const layout = new Map();
      for (const [k, field] of fields.entries()) {
        if (layout.has(field.key)) error(t, 'Duplicate field ' + field.key);
        layout.set(field.key, { type: this.type(field.type, t, ns), offset: k * 8 });
      }
      this.p.layouts.set(type, layout);
    }
    const field = this.p.layouts.get(type).get(t.key);
    if (!field) unsupported(t, 'field ' + t.key + ' on ' + type);
    return field;
  }
  // Propagate fixed operand types to unsuffixed literals on either side.
  hint(t) {
    switch (t.kind) {
      case 'literal': return typeof t.literal === 'boolean' ? 'bool' : suffix(t);
      case 'text': return 'str';
      case 'name': return this.local(t.name)?.type || this.lookup(this.p.db.constants, t.name)?.type;
      case 'field': {
        const base = this.hint(t.base);
        return base && this.field(base, t).type;
      }
      case 'index': return this.hint(t.base)?.slice(1);
      case 'call': {
        const f = this.lookup(this.p.db.fns, path(t.callee));
        if (f) return this.returnType(f);
        return t.callee.key?.match(/^to_([iu](?:8|16|32|64))$/)?.[1];
      }
      case 'unary': return this.hint(t.arg);
      case 'binary': return cmp.has(t.op) ? 'bool' : this.hint(t.a) || this.hint(t.b);
    }
  }
  expect(t, type) {
    const v = this.expr(t, type);
    if (v.type !== type && v.type !== '!')
      error(t, 'Expected ' + (type || '()') + ', found ' + (v.type || '()') + '.');
    return v;
  }
  number(t, hint) {
    const v = this.expr(t, hint);
    if (!integer(v.type)) error(t, 'Expected an integer.');
    return v;
  }
  // All integer locals use i64. Narrow arithmetic checks by comparing
  // against its truncated result. At full width check carry/sign, or
  // reverse a non-zero multiplication with division.
  arithmetic(t, op, left, right) {
    const type = left.type, s = signed(type), n = bits(type);
    const x = this.temp(type), y = this.temp(type), z = this.temp(type);
    const args = [left.code, set(x), right.code, set(y)];
    const a = get(x), b = get(y), r = get(z);
    if (cmp.has(op)) return value('bool', args, a, b, cmp.get(op) + (!s && cmp.get(op) > 0x52 ? 1 : 0));
    const code = [args];
    if (shift(op)) {
      code.push(b, j(n), 0x5a, trapIf(3));
      return value(type, code, a, b, op === '<<' ? 0x86 : s ? 0x87 : 0x88, narrow(type));
    }
    if (op === '/' || op === '%') {
      code.push(b, 0x50, trapIf(2));
      // Blood checks MIN % -1 as well as MIN / -1. Wasm rem_s alone would give zero.
      if (s) code.push(a, j(-(1n << BigInt(n - 1))), 0x51, b, j(-1), 0x51, 0x71, trapIf(1));
      return value(type, code, a, b, (op === '/' ? 0x7f : 0x81) + (s ? 0 : 1));
    }
    const opcode = {'+': 0x7c, '-': 0x7d, '*': 0x7e, '&': 0x83, '|': 0x84, '^': 0x85}[op];
    if (!opcode) unsupported(t, 'operator ' + op);
    code.push(a, b, opcode, set(z));
    if (n < 64) code.push(r, narrow(type), r, 0x52, trapIf(1));
    else if (op === '*') {
      code.push(a, 0x50, 0x04, VOID, 0x05);
      if (s) code.push(a, j(-1), 0x51, b, j(-(1n << 63n)), 0x51, 0x71, trapIf(1));
      code.push(r, a, s ? 0x7f : 0x80, b, 0x52, trapIf(1), 0x0b);
    } else if (op === '+' || op === '-') {
      if (s) code.push(r, a, 0x85, op === '+' ? r : a, b, 0x85, 0x83, j(0), 0x53, trapIf(1));
      else code.push(op === '+' ? r : a, op === '+' ? a : b, 0x54, trapIf(1));
    }
    return value(type, code, r);
  }
  binary(t, hint) {
    const {a, op, b} = t;
    if (/^[-+*/%]?=$/.test(op)) {
      const slot = a.kind === 'name' && this.local(a.name);
      if (!slot || slot.param) unsupported(t, 'assignment outside local variables');
      let v = this.expect(b, slot.type);
      if (op !== '=') {
        if (!integer(slot.type)) unsupported(t, 'non-integer compound assignment');
        v = this.arithmetic(t, op[0], value(slot.type, get(slot.n)), v);
      }
      return value('', v.code, set(slot.n));
    }
    if (op === '&&' || op === '||') {
      const x = this.expect(a, 'bool');
      this.depth++;
      const y = this.expect(b, 'bool');
      this.depth--;
      return value('bool', x.code, 0x04, I32, op === '&&' ? y.code : i(1),
        0x05, op === '||' ? y.code : i(0), 0x0b);
    }
    const type = this.hint(a) || (!shift(op) && this.hint(b)) || (!cmp.has(op) && hint);
    const x = this.expr(a, type || '');
    if (x.type === 'bool' && ['==', '!='].includes(op))
      return value('bool', x.code, this.expect(b, 'bool').code, op === '==' ? 0x46 : 0x47);
    if (!integer(x.type)) unsupported(t, op + ' on ' + (x.type || '()'));
    return this.arithmetic(t, op, x, shift(op) ? this.number(b, x.type) : this.expect(b, x.type));
  }
  block(t, hint) {
    const before = this.scope;
    this.scope = new Map();
    this.scope.outer = before;
    const code = [];
    let type = '';
    for (const [k, item] of t.statements.entries()) {
      const last = k === t.statements.length - 1;
      const v = this.expr(item, last ? hint : '');
      code.push(last ? v.code : discard(v));
      type = v.type;
    }
    this.scope = before;
    return value(type, code);
  }
  branch(t, hint) {
    const cond = this.expect(t.cond, 'bool');
    this.depth++;
    const yes = this.expr(t.yes, hint);
    const no = t.no && this.expr(t.no, hint || (yes.type !== '!' ? yes.type : ''));
    this.depth--;
    if (!no) return value('', cond.code, 0x04, VOID, discard(yes), 0x0b);
    const type = yes.type === '!' ? no.type : yes.type;
    if (no.type !== '!' && no.type !== type) error(t, 'The branches have different types.');
    return value(type, cond.code, 0x04, wasmType(type), yes.code, 0x05, no.code, 0x0b,
      type === '!' ? 0x00 : []);
  }
  loop(t) {
    const before = this.scope, outer = this.loopDepth;
    const init = [], check = [], step = [], item = [];
    this.scope = new Map();
    this.scope.outer = before;
    if (t.cond) check.push(this.expect(t.cond, 'bool').code, 0x45, brIf(1));
    if (t.iter) {
      const it = t.iter;
      if (it.kind === 'binary' && ['..', '..='].includes(it.op)) {
        const a = this.number(it.a, this.hint(it.b));
        const type = a.type, b = this.expect(it.b, type);
        const x = this.temp(type), end = this.temp(type);
        init.push(a.code, set(x), b.code, set(end));
        check.push(get(x), get(end), (it.op === '..' ? 0x59 : 0x55) + (signed(type) ? 0 : 1), brIf(1));
        item.push(get(x), set(this.bind(t.name, type)));
        // Check before increment so an inclusive maximum never wraps.
        if (it.op === '..=') step.push(get(x), get(end), 0x51, brIf(1));
        step.push(get(x), j(1), 0x7c, set(x));
      } else {
        const xs = this.expr(it);
        if (!xs.type.startsWith('[')) unsupported(it, 'iterator ' + xs.type);
        const type = xs.type.slice(1), ptr = this.temp('ptr'), x = this.temp('ptr');
        init.push(xs.code, set(ptr), i(0), set(x));
        check.push(get(x), size(ptr), 0x4f, brIf(1));
        item.push(data(ptr), get(x), i(8), 0x6c, 0x6a,
          integer(type) ? [0x29, 0, 0] : load(), set(this.bind(t.name, type)));
        step.push(get(x), i(1), 0x6a, set(x));
      }
    }
    // block $exit / loop $again / block $continue. A continue jumps
    // to the increment, including when nested in a conditional.
    this.depth += 3;
    this.loopDepth = this.depth;
    const body = this.block(t.body);
    this.depth -= 3;
    this.loopDepth = outer;
    this.scope = before;
    return value('', init, 0x02, VOID, 0x03, VOID, check, tick, item, 0x02, VOID,
      discard(body), 0x0b, step, 0x0c, 0, 0x0b, 0x0b);
  }
  text(t) {
    if (t.flavour === "'" || t.flavour === 'b"') unsupported(t, 'byte or character literal');
    const code = [];
    let count = 0;
    for (const part of t.parts) {
      if (part === '') continue;
      if (typeof part === 'string') code.push(this.p.string(part));
      else {
        const v = this.expr(part);
        if (integer(v.type)) code.push(v.code, i(+signed(v.type)), call(DECIMAL));
        else if (v.type === 'str') code.push(v.code);
        else if (v.type === 'bool') code.push(this.p.string('true'), this.p.string('false'), v.code, 0x1b);
        else unsupported(part, 'interpolation of ' + (v.type || '()'));
      }
      if (count++) code.push(call(JOIN));
    }
    return value('str', count ? code : this.p.string(''));
  }
  aggregate(t, hint) {
    const array = t.kind === 'array', fields = array ? t.args : t.fields;
    const ptr = this.temp('ptr'), code = [i(fields.length * 8 + (array ? 4 : 0)), call(ALLOC), set(ptr)];
    let type;
    if (array) {
      if (!t.args.length) unsupported(t, 'untyped empty array');
      code.push(get(ptr), i(fields.length), store());
      type = hint?.startsWith('[') ? hint : '';
    } else {
      type = this.type(t.name, t);
      if (this.p.db.types.get(type)?.length !== fields.length ||
          fields.length !== new Set(fields.map((f) => f.key)).size)
        error(t, 'Specify each field of ' + type + ' exactly once.');
    }
    for (const [k, f] of fields.entries()) {
      let v, offset;
      if (array) {
        v = type ? this.expect(f, type.slice(1)) : this.expr(f);
        if (wasmType(v.type) === VOID) unsupported(f, 'empty array element');
        type ||= '[' + v.type;
        offset = 4 + k * 8;
      } else {
        const field = this.field(type, {...t, key: f.key});
        offset = field.offset;
        v = this.expect(f.val, field.type);
      }
      code.push(get(ptr), v.code, integer(v.type) ? [0x37, 0, u(offset)] : store(offset));
    }
    return value(type, code, get(ptr));
  }
  invoke(t) {
    const name = path(t.callee), f = this.lookup(this.p.db.fns, name);
    const count = (n) => {
      if (t.args.length !== n) error(t, 'Expected ' + n + ' arguments to ' + (name || t.callee.key));
    };
    if (f) {
      count(f.args.length);
      const args = t.args.map((a, k) => this.expect(a, this.type(f.args[k].type, f, f.ns)).code);
      return value(this.returnType(f), args, call(this.p.link(f)));
    }
    if (name === 'std.sys.Stdio.write_out') {
      count(1);
      return value('', this.expect(t.args[0], 'str').code, call(WRITE));
    }
    if (t.callee.kind === 'field') {
      const cast = t.callee.key.match(/^to_([ui](?:8|16|32|64))$/);
      if (cast) {
        count(0);
        return value(cast[1], this.number(t.callee.base).code, narrow(cast[1]));
      }
      if (['len', 'is_empty'].includes(t.callee.key)) {
        count(0);
        const v = this.expr(t.callee.base);
        if (v.type === 'str' || v.type.startsWith('[')) return t.callee.key === 'len'
          ? value('u64', v.code, load(), 0xad) : value('bool', v.code, load(), 0x45);
      }
    }
    unsupported(t, 'call to ' + (name || t.callee.key || 'computed function'));
  }
  expr(t, hint = '') {
    if (!t) return value('');
    if (--this.p.budget < 0) error(t, 'Program is too large.');
    if (++this.nesting > 256) error(t, 'Expression nesting is too deep.');
    const result = this.lower(t, hint);
    this.nesting--;
    return result;
  }
  lower(t, hint) {
    if (this.constants.size && !['name', 'binary', 'literal', 'text', 'unary'].includes(t.kind))
      unsupported(t, 'non-scalar constant expression');
    switch (t.kind) {
      case 'literal':
        if (t.literal === null) return value('');
        if (typeof t.literal === 'boolean') return value('bool', i(+t.literal));
        if (typeof t.literal !== 'bigint') unsupported(t, 'floating-point arithmetic');
        return literal(t, t.literal, suffix(t) || hint || 'u64');
      case 'name': {
        const slot = this.local(t.name);
        if (slot) return value(slot.type, get(slot.n));
        const c = this.lookup(this.p.db.constants, t.name);
        if (!c) error(t, 'Unknown name ' + t.name + '.');
        if (this.constants.has(c)) error(t, 'Circular constant ' + t.name + '.');
        this.constants.add(c);
        const {scope, ns} = this;
        this.scope = new Map();
        this.ns = c.ns;
        const v = c.type ? this.expect(c.expr, this.type(c.type, c)) : this.expr(c.expr);
        this.constants.delete(c);
        this.scope = scope;
        this.ns = ns;
        return v;
      }
      case 'let': {
        const v = t.type ? this.expect(t.expr, this.type(t.type, t)) : this.expr(t.expr);
        if (t.name === '_') return value('', discard(v));
        if (wasmType(v.type) === VOID) unsupported(t, 'empty local value');
        return value('', v.code, set(this.bind(t.name, v.type)));
      }
      case 'unary': {
        if (t.op === '!') return value('bool', this.expect(t.arg, 'bool').code, 0x45);
        if (t.op === 'move') return this.expr(t.arg, hint);
        if (t.op === '-' && t.arg.kind === 'literal' && typeof t.arg.literal === 'bigint')
          return literal(t, -t.arg.literal, suffix(t.arg) || hint || 'i64');
        const x = this.number(t.arg, hint);
        if (t.op === '~') return value(x.type, x.code, j(-1), 0x85, narrow(x.type));
        if (t.op === '-' && signed(x.type)) return this.arithmetic(t, '-', value(x.type, j(0)), x);
        unsupported(t, t.op + ' on ' + x.type);
        break;
      }
      case 'binary': return this.binary(t, hint);
      case 'if': return this.branch(t, hint);
      case 'while':
      case 'for': return this.loop(t);
      case 'block': return this.block(t, hint);
      case 'assert': return value('', this.expect(t.arg, 'bool').code, 0x45, trapIf(4));
      case 'return':
        if (!t.arg && this.result) error(t, 'Missing return value of type ' + this.result + '.');
        return value('!', this.expect(t.arg, this.result).code, 0x0f);
      case 'continue':
      case 'break':
        if (this.loopDepth === undefined) error(t, t.kind + ' outside a loop.');
        if (t.arg) unsupported(t, t.kind + ' with value');
        return value('!', 0x0c, u(this.depth - this.loopDepth + (t.kind === 'break' ? 2 : 0)));
      case 'call': return this.invoke(t);
      case 'text': return this.text(t);
      case 'struct':
      case 'array': return this.aggregate(t, hint);
      case 'field': {
        const base = this.expr(t.base);
        const {type, offset} = this.field(base.type, t);
        return value(type, base.code, integer(type) ? [0x29, 0, u(offset)] : load(offset));
      }
      case 'index': {
        const base = this.expr(t.base);
        if (!base.type.startsWith('[')) unsupported(t, 'indexing ' + base.type);
        const type = base.type.slice(1), ptr = this.temp('ptr'), key = this.temp('u64');
        return value(type, base.code, set(ptr), this.number(t.key).code, tee(key),
          size(ptr), 0xad, 0x5a, trapIf(6), data(ptr), get(key), 0xa7, i(8), 0x6c, 0x6a,
          integer(type) ? [0x29, 0, 0] : load());
      }
      default: unsupported(t, t.kind);
    }
  }
  compile() {
    const args = [...this.scope.values()].map(({type}) => wasmType(type));
    const checks = this.fn.requirements.map((t) => [this.expect(t, 'bool').code, 0x45, trapIf(5)]);
    const body = this.expect(this.fn.body, this.result);
    return { args, result: wasmType(this.result), locals: this.locals, code: [tick, checks, body.code] };
  }
}

function compileFunctions(db, roots) {
  const [main] = roots;
  const functions = runtime(), indices = new Map(), strings = new Map(), data = [];
  const program = {
    db, budget: MAX_NODES, layouts: new Map(),
    link(f) {
      if (!indices.has(f)) {
        if (indices.size >= MAX_FUNCTIONS) error(f, 'Too many functions.');
        indices.set(f, functions.length + indices.size);
      }
      return indices.get(f);
    },
    string(text) {
      if (!strings.has(text)) {
        if (text.length > OUT) error(main, 'String constants exceed 2 MiB.');
        const bytes = utf8.encode(text), n = bytes.length;
        if (n + 4 + data.length > OUT) error(main, 'String constants exceed 2 MiB.');
        strings.set(text, OUT + data.length);
        data.push(n & 255, (n >> 8) & 255, (n >> 16) & 255, 0);
        for (const b of bytes) data.push(b);
      }
      return i(strings.get(text));
    },
  };
  const entries = roots.map((f) => program.link(f)), user = [];
  // Map iteration appends newly reached functions, allowing mutual recursion.
  for (const f of indices.keys()) {
    try {
      user.push(new FunctionBody(program, f).compile());
    } catch (e) {
      if (e instanceof RangeError) error(f, 'Expression nesting is too deep.');
      throw e;
    }
  }
  for (const fn of user) functions.push(fn);
  return { entries, functions, data };
}

function arena(heap) {
  return [global32(0, 0), global32(0), global32(heap), global32(STEPS), global32(0)];
}

function replenish(heap) {
  return [i(0), 0x24, 1, i(heap), 0x24, 2, i(STEPS), 0x24, 3, i(0), 0x24, 4];
}

export function compileWasm(db, entry = '') {
  const main = db.fns.get(entry || 'main') ||
    (!entry && [...db.fns.values()].find((f) => f.name === 'main'));
  if (!main) error(null, 'Missing entry point ' + (entry || 'main') + '.');
  if (main.args.length || (main.result && main.result !== 'u8'))
    error(main, 'Entry must take no arguments and return () or u8.');
  const {entries: [entryIndex], functions, data} = compileFunctions(db, [main]);
  if (!main.result && functions[entryIndex].result !== VOID) error(main, 'Entry cannot return an array.');
  const heap = OUT + data.length;
  functions.push({args: [], result: I32, code: [
    replenish(heap),
    call(entryIndex), main.result ? 0xa7 : i(0),
  ]});
  const bytes = moduleBytes(functions, arena(heap), data, [
    exported('main', 0, functions.length - 1), exported('memory', 2, 0),
    exported('stdout', 3, 0), exported('stdout_len', 3, 1), exported('trap', 3, 4),
  ]);
  if (!WebAssembly.validate(bytes)) error(main, 'Cannot represent this program as valid WebAssembly.');
  return { bytes };
}

// Compile one editable HTML island to the blood-web v4 ABI. The template owns
// the DOM, Blood owns the model and the runtime owns event delegation and HMR.
export function compileWebWasm(db, bindings) {
  const starts = [...db.fns.values()].filter((f) => f.name === 'init');
  if (starts.length !== 1) error(starts[1], 'Web App needs exactly one init() -> i64.');
  const first = starts[0];
  function method(name, arity, result) {
    const fn = db.fns.get(first.ns ? first.ns + '.' + name : name);
    if (!fn || fn.params.length || fn.args.length !== arity ||
        fn.args.some((arg) => arg.type !== 'i64') || fn.result !== result)
      error(fn || first, 'Web App needs ' + name + '(' + Array(arity).fill('i64').join(', ') +
        ') -> ' + result + ' in the same namespace as init.');
    return fn;
  }
  const roots = [method('init', 0, 'i64'), method('update', 2, 'i64'), method('draw', 1, 'str')];
  const {entries: [init, update, draw], functions, data: segment} = compileFunctions(db, roots);
  const patches = [webFrame(bindings, true), webFrame(bindings, false)];
  for (const patch of patches) {
    patch.ptr = OUT + segment.length;
    for (const b of patch.bytes) segment.push(b);
  }
  const heap = OUT + segment.length;
  const globals = arena(heap);
  // Wasm memory: a 2 MiB reply buffer, constants and transient Blood heap,
  // then host buffers that live across renders. blood-core grows them at
  // least geometrically. Combined allocation is bounded for a 2 MiB reply.
  const MODEL = globals.length, NEXT = MODEL + 1, REPLY = MODEL + 2;
  const memory = MEM + 8 * 1024 * 1024;
  globals.push([I64, 1, j(0), 0x0b], global32(MEM), global32(0));
  const exports = [exported('memory', 2, 0), exported('trap', 3, 4), exported('state', 3, MODEL)];
  function expose(name, args, result, locals, code) {
    exports.push(exported(name, 0, functions.length));
    functions.push({args, result, locals, code});
  }
  expose('blood_alloc', [I32, I32], I32, [], [
    get(0), i(memory - MEM), 0x4b, trapIf(8),
    0x23, NEXT, 0x23, NEXT, get(0), 0x6a, i(15), 0x6a, i(-16), 0x71, 0x24, NEXT,
    0x23, NEXT, i(memory), 0x4b, trapIf(8),
  ]);
  expose('blood_free', [I32, I32], VOID, [], []);

  // Convert the subset's trap codes to the public blood-core error names.
  // Reuse reply bytes 16..31 after a trap, when no response is pending.
  const trapKinds = [0, 1, 2, 3, 9, 5, 4, 7, 11, 8];
  expose('__blood_last_trap_ptr', [], I32, [], [
    0x23, 4, 0x45, 0x04, VOID, i(0), 0x0f, 0x0b,
    i(20), i(-1), store(),
    trapKinds.map((kind, n) =>
      [0x23, 4, i(n), 0x46, 0x04, VOID, i(16), i(kind), store(), 0x0b]),
    i(16),
  ]);

  // bw_call(op, handle, islandId, input, length, output, capacity) -> u64
  const OP = 0, INPUT = 3, LENGTH = 4, OUTPUT = 5, CAP = 6;
  const PTR = 7, LABEL = 8, COUNT = 9, DIGITS = 10, PACKED = 11, STATE = 12;
  const when = (op, ...code) => [get(OP), i(op), 0x46, 0x04, VOID, code, 0x0b];
  const done = (n = 0) => [j(n), 0x0f];
  const read64 = (offset = 0) => [0x29, 0, u(offset)];
  const send = [
    0x23, REPLY, get(CAP), 0x4d, 0x04, VOID,
      get(OUTPUT), i(0), 0x23, REPLY, copy,
    0x0b,
    0x23, REPLY, 0xad, 0x0f,
  ];
  function frame({ptr, bytes, lengths, stateOffset, stateLength}) {
    const n = bytes.length;
    // The string arena stores a single copy, but each output element
    // receives its own text. Bound the total DOM write per event as well.
    const maxLabel = Math.min(OUT - n, Math.floor(OUT / Math.max(1, lengths.length)));
    return [
      size(LABEL), i(maxLabel), 0x4b, trapIf(7),
      i(0), i(ptr), i(n), copy,
      i(20), i(20), load(), size(LABEL), 0x6a, store(), // string arena byte length
      i(stateLength), size(DIGITS), 0x3a, 0, 0,
      i(stateOffset), data(DIGITS), size(DIGITS), copy,
      lengths.map((offset) => [i(offset), get(PACKED), store()]),
      i(n), data(LABEL), size(LABEL), copy,
      i(n), size(LABEL), 0x6a, 0x24, REPLY,
      get(STATE), 0x24, MODEL,
      send,
    ];
  }
  // OPEN carries a part name, reduced motion byte and optional 8-byte
  // model. RESTORE appends the previous island's length-prefixed snapshot.
  const readProps = [
    get(LENGTH), i(9), 0x49, trapIf(6),
    get(INPUT), load(), get(LENGTH), i(9), 0x6b, 0x4b, trapIf(6),
    get(INPUT), get(INPUT), load(), 0x6a, i(5), 0x6a, set(PTR),
  ];
  const readState = [
    get(PTR), i(12), 0x6a, get(INPUT), get(LENGTH), 0x6a, 0x4b, trapIf(6),
    get(PTR), load(), i(8), 0x47, trapIf(6),
    get(PTR), read64(4),
  ];
  expose('bw_call', [I32, I64, I32, I32, I32, I32, I32], I64,
    [I32, I32, I32, I32, I32, I64], [
      when(0, done(1)), // INIT
      when(10, send), // READ a large reply after host reallocation
      replenish(heap),
      when(1, readProps, get(PTR), load(), 0x04, I64,
        readState, 0x05, call(init), 0x0b, 0x24, MODEL, done()),
      when(7, // SNAPSHOT
        i(0), 0x23, MODEL, 0x37, 0, 0, i(8), 0x24, REPLY, send),
      when(8, // RESTORE
        readProps, get(PTR), load(), get(LENGTH), 0x4b, trapIf(6),
        get(PTR), get(PTR), load(), 0x6a, i(4), 0x6a, set(PTR),
        readState, 0x24, MODEL, i(0), i(0), 0x3a, 0, 0, i(1), 0x24, REPLY, send),
      0x23, MODEL, set(STATE),
      when(2, // EVENT: kind, epoch, event code and signed action
        get(LENGTH), i(14), 0x49, trapIf(6),
        get(STATE), get(INPUT), read64(6), call(update), set(STATE)),
      // Other than EVENT, only ADOPT and COMMIT request a draw.
      get(OP), i(2), 0x47, get(OP), i(3), 0x47, 0x71, get(OP), i(6), 0x47, 0x71,
      0x04, VOID, done(), 0x0b,
      get(STATE), call(draw), set(LABEL),
      get(STATE), i(1), call(DECIMAL), set(DIGITS),
      // Count UTF-16 code units: skip UTF-8 continuations, count 4-byte
      // scalar leaders twice. Reserve four LEB bytes for every label length.
      data(LABEL), set(PTR),
      0x02, VOID, 0x03, VOID,
        get(PTR), data(LABEL), size(LABEL), 0x6a, 0x4f, brIf(1),
        get(COUNT), get(PTR), 0x2d, 0, 0, i(192), 0x71, i(128), 0x47, 0x6a,
        get(PTR), 0x2d, 0, 0, i(240), 0x4f, 0x6a, set(COUNT),
        get(PTR), i(1), 0x6a, set(PTR), 0x0c, 0,
      0x0b, 0x0b,
      i(0x808080),
      [0, 1, 2, 3].map((k) =>
        [get(COUNT), i(7 * k), 0x76, i(127), 0x71, i(8 * k), 0x74, 0x72]),
      set(PACKED),
      when(6, frame(patches[0])), // ADOPT
      frame(patches[1]), // EVENT or COMMIT during a hot swap
    ]);
  const bytes = moduleBytes(functions, globals, segment, exports, memory);
  if (!WebAssembly.validate(bytes)) error(first, 'Cannot represent this app as valid WebAssembly.');
  return { bytes };
}
