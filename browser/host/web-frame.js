// Fixed part of a blood-web v4 patch for one statically authored island.
// BWOP references strings in UTF-16 code units within one UTF-8 byte arena.
// Two values vary per render: the signed decimal state and draw(state).
const utf8 = new TextEncoder();
const ACTION = /^[+-]?\d{1,19}$/;
const STATE_WIDTH = 20; // including the sign of i64::MIN

function actionId(value) {
  const id = ACTION.test(value) ? BigInt(value) : null;
  if (id === null || BigInt.asIntN(64, id) !== id)
    throw Error('data-bw-action must be a signed 64-bit integer.');
  return id;
}

export function webFrame(bindings, adopt) {
  if (!Array.isArray(bindings) || bindings.length > 4096)
    throw Error('A web island supports up to 4096 elements.');
  const ops = [], lengths = [], strings = new Map();
  let count = 0, arena = '';
  function op(code, handle) {
    count++;
    ops.push(code);
    word(handle);
  }
  function word(n) {
    ops.push(n, n >>> 8, n >>> 16, n >>> 24);
  }
  function variable(n) {
    while (n >= 128) {
      ops.push((n & 127) | 128);
      n >>>= 7;
    }
    ops.push(n);
  }
  function string(s) {
    if (!strings.has(s)) {
      strings.set(s, arena.length);
      arena += s;
    }
    variable(strings.get(s));
    variable(s.length);
  }

  if (adopt) {
    for (const [k, item] of bindings.entries()) {
      const {parent, index, tag, action} = item;
      if (!Number.isInteger(parent) || parent < 0 || parent > k ||
          !Number.isInteger(index) || index < 0 || index > 0xffffffff ||
          typeof tag !== 'string' || !tag.length || tag.length > 256)
        throw Error('Invalid element in web island.');
      op(13, k + 1); // ADOPT_EL, handle 0 is the island root
      word(parent);
      word(index);
      string(tag);
      word(0);
      word(0);
      if (action != null) {
        const id = actionId(action);
        op(12, k + 1); // SET_HANDLERS: one click, prevent default
        ops.push(1, 0, 1, 1);
        word(Number(BigInt.asUintN(32, id)));
        word(Number(id >> 32n));
      }
    }
  }

  const stateName = 'data-bw-state', prop = 'textContent';
  op(8, 0); // SET_ATTR
  string(stateName);
  strings.set(prop, arena.length);
  arena += prop;
  variable(arena.length);
  const stateLength = 24 + ops.length;
  ops.push(0);
  for (const [k, item] of bindings.entries()) {
    if (!item.output) continue;
    op(10, k + 1); // SET_PROP_STR
    string(prop);
    variable(arena.length + STATE_WIDTH);
    // Reserve four bytes for the v32 length, patched after draw.
    lengths.push(24 + ops.length);
    word(0);
  }
  const staticText = utf8.encode(arena);
  const stateOffset = 24 + ops.length + staticText.length;
  const bytes = new Uint8Array(stateOffset + STATE_WIDTH);
  const view = new DataView(bytes.buffer);
  [0x504f5742, 0x00010004, 1, count, ops.length, staticText.length + STATE_WIDTH]
    .forEach((value, k) => view.setUint32(k * 4, value, true));
  bytes.set(ops, 24);
  bytes.set(staticText, 24 + ops.length);
  return {bytes, lengths, stateOffset, stateLength};
}
