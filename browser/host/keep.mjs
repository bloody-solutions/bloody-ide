// Original pixel art for Bloide. All sprites and tiles are drawn on an integer
// grid at build time. The editor only paints the finished transparent PNGs.
import { pixels } from './pixels.mjs';

function random(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((n * seed) / 4294967296);
  };
}
const ink = 0x07040d,
  black = 0x020107,
  garnet = 0x96102b,
  ruby = 0xfd2140,
  cream = 0xffe6a3;
const stone = [0x0c0816, 0x191129, 0x281936, 0x422649, 0x624560, 0x947088];

function castle() {
  const { put, box, line, circle, finish } = pixels(256, 256);
  const r = random(938);
  const band = [
    0, 0x03010a, 0x0b0517, 0x190820, 0x2a0a25, 0x470e29, 0x690824, 0x930e27, 0xc21b2b, 0xea392c,
  ];
  const moon = [0xe43a52, 0xd32d44, 0xca203a, 0xba1734, 0xa11231, 0x8c122a, 0x730d26];
  // Dither at the boundaries of colour bands.
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const d = Math.hypot((x - 184) * 0.86, y - 121);
      const fall = Math.max(0, 10.1 - d / 12);
      const step = Math.floor(fall + ((x ^ y) & 1) * 0.38 + r(8) * 0.04);
      put(x, y, band[Math.min(step, 9)]);
    }
  for (let i = 0; i < 240; i++) {
    const x = r(255),
      y = r(144) + 8;
    put(x, y, [0x400a28, 0x92213d, 0x691937][r(3)]);
    if (i % 27 === 0) {
      line(x - 1, y, x + 1, y, 0x812d41);
      line(x, y - 2, x, y + 2, 0x812d41);
      put(x, y, cream);
    }
  }
  const mx = 184,
    my = 102,
    rad = 46;
  circle(mx, my, rad + 1, 0xc41c38);
  for (let y = -rad; y <= rad; y++)
    for (let x = -rad; x <= rad; x++) {
      const d = Math.hypot(x, y);
      if (d > rad) continue;
      const i = Math.min(6, Math.floor((y + rad) / 16 + r(10) * 0.03));
      put(mx + x, my + y, d > rad - 1.6 ? (y < -6 ? 0xfa5162 : 0xda1b35) : moon[i]);
    }
  for (let i = 0; i < 65; i++) {
    const x = r(74) - 37,
      y = r(75) - 37,
      sz = r(8) + 1;
    if (Math.hypot(x, y) > rad - sz) continue;
    for (let j = 0; j < sz * 3; j++)
      put(mx + x + r(sz), my + y + r(sz), moon[Math.min(6, 1 + Math.floor((y + rad) / 16))]);
  }
  function cloud(x, y, w, c, rim) {
    for (let i = 0; i < 24; i++) {
      const left = r(w),
        height = r(4) + 1;
      box(x + left, y - r(3), 2 + r(w / 2), height, c);
      if (i % 4 === 0) box(x + left, y + height, 2 + r(w / 2), 1, rim);
    }
  }
  cloud(57, 79, 64, 0x410d29, 0x690c29);
  cloud(211, 82, 42, 0x54091f, 0x9c1124);
  cloud(115, 112, 41, 0x670724, 0xbc1228);
  cloud(211, 101, 39, 0x96102b, 0xbb1329);
  cloud(82, 135, 94, 0x590c31, 0xb6222f);
  cloud(69, 147, 123, 0x34132a, 0x8c1837);
  for (let i = 0; i < 18; i++) box(102 + r(165), 111 + r(42), 10 + r(35), 1, 0x811124);

  // The valley behind the aqueduct.
  for (let k = 0; k < 3; k++) {
    const c = [0x4a1334, 0x2c112c, 0x150d23][k];
    for (let x = 0; x < 256; x++) {
      let y = Math.round(
        145 + k * 15 + 11 * Math.sin(x * 0.085 + k * 3) + 8 * Math.cos(x * 0.17) + r(5),
      );
      box(x, y, 1, 256 - y, c);
      if (r(14) === 0) {
        box(x - 1, y - 6, 3, 7, c);
        box(x, y - r(7) - 6, 1, 8, c);
      }
    }
  }
  function arch(x, y, w, h) {
    const c = ink;
    box(x, y, w, 4, c);
    box(x, y, w, 1, stone[4]);
    for (let i = 0; i < w; i++) {
      const a = i % 18,
        edge = Math.min(a, 17 - a);
      const n = edge <= 1 ? h : Math.floor(10 / edge) + 2;
      if (a % 3 === 0) put(x + i, y - 1, c);
      box(x + i, y + 3, 1, n, c);
      if (a === 2) box(x + i, y + 5, 1, h - 3, stone[2]);
    }
  }
  arch(80, 161, 96, 60);
  arch(183, 139, 83, 60);
  function pennon(x, y, n) {
    for (let i = 0; i < n; i++) {
      const dy = Math.round(1.7 * Math.sin(i / 3));
      const len = Math.max(1, 6 - Math.floor((i * 5) / n) - r(2));
      box(x - i, y + dy, 1, len, i % 9 < 3 ? 0x790420 : 0xcc001e);
      put(x - i, y + dy, 0xff4350);
    }
  }
  function windowAt(x, y, w = 2, h = 5) {
    box(x - 1, y - 1, w + 2, h + 2, black);
    box(x + 1, y - 2, 1, 1, black);
    if (r(5) === 0) return;
    const bright = r(4) !== 0;
    box(x, y, w, h, bright ? 0xeb2120 : 0x660d28);
    if (bright) {
      box(x, y + 1, w, h - 2, 0xfa542a);
      box(x, y, w, 1, 0xff9d42);
      if (w > 2) {
        box(x + 1, y, 1, h, black);
        box(x, y + 2, w, 1, black);
      }
    }
  }
  function tower(x, base, half, height, roof, flag = false) {
    const left = x - half,
      right = x + half,
      y = base - height,
      tip = y - roof;
    // Violet masonry with a thin edge of moonlight.
    for (let i = left; i <= right; i++) {
      for (let j = y; j <= base; j++) {
        const d = Math.min(right - i, i - left);
        const row = Math.floor(j / 3);
        const light = i < left + 4;
        const colour =
          d === 0
            ? black
            : light && d === 1
              ? 0x993047
              : j % 3 === 0 || ((i + row * 3) % 6 === 0 && d > 2)
                ? stone[0]
                : stone[(light ? 2 : 0) + r(2)];
        put(i, j, colour);
      }
    }
    box(left + 2, y, 1, height, stone[3]);
    box(right - 2, y, 1, height, stone[2]);
    for (let at = y + 6; at < base - 4; at += 13) {
      for (let dx = -(half > 7 ? 4 : half > 5 ? 2 : 0); dx < half - 1; dx += 5)
        windowAt(x + dx - 1, at, half > 6 ? 3 : 2, half > 6 ? 7 : 4);
      box(left - 1, at + 9, half * 2 + 3, 1, black);
      box(left, at + 8, half * 2 + 1, 1, stone[3]);
    }
    for (let i = -2; i < 3; i++) {
      const len = half + (i === 0 ? 3 : i < 0 ? 2 : 1);
      box(x - len, y + i, len * 2 + 1, 1, [0x8d3c55, stone[3], black, stone[2], ink][i + 2]);
    }
    for (let j = 0; j < roof - 1; j++) {
      const k = Math.round((half + 2) * Math.pow(j / roof, 1.4));
      box(x - k, tip + j, k * 2 + 1, 1, ink);
      box(x - k, tip + j, Math.ceil(k * 0.75), 1, j % 4 === 1 ? stone[2] : stone[3]);
      put(x - k, tip + j, j % 3 === 1 ? 0x7d3649 : 0xba3b4a);
      if (k > 3) put(x + k - 1, tip + j, stone[2]);
    }
    box(x, tip - 6, 1, 10, black);
    if (flag) pennon(x - 1, tip - 5, 18);
    else box(x - 2, tip - 4, 5, 1, black);
    put(x, tip - 7, 0xff6a4b);
  }
  tower(245, 174, 6, 44, 21);
  tower(220, 172, 7, 40, 33);
  tower(152, 176, 5, 37, 30);
  tower(172, 174, 7, 49, 23);
  tower(196, 162, 9, 65, 41, true);
  tower(185, 165, 5, 48, 29);
  tower(207, 163, 6, 39, 22);
  tower(163, 165, 5, 19, 21);
  tower(123, 189, 6, 37, 17);
  box(149, 158, 86, 35, ink);
  for (let x = 149; x < 236; x += 5) {
    box(x, 155, 3, 5, black);
    box(x, 155, 3, 1, stone[4]);
    windowAt(x + 1, 164, 1, 4);
  }
  tower(227, 185, 7, 35, 33);
  tower(192, 190, 13, 44, 25);
  tower(174, 184, 6, 28, 21);
  tower(213, 176, 6, 18, 19);
  tower(150, 195, 6, 27, 19);
  // A ragged rock face and distant violet belfries.
  let edge = 183;
  for (let x = 0; x < 256; x++) {
    edge += r(5) - 2;
    edge = Math.min(192, Math.max(177, edge));
    const top = edge + Math.max(0, Math.floor((151 - x) * 0.52));
    for (let y = top; y < 256; y++) {
      const ridge = (x + Math.round(y * 0.22)) % 8;
      put(x, y, y - top < 9 && ridge < 2 ? stone[2] : y - top < 32 && ridge < 3 ? stone[1] : ink);
    }
  }
  for (let i = 0; i < 60; i++) {
    const x = r(256),
      y = 202 + r(32),
      h = 10 + r(27);
    line(x, y, x, y - h, black);
    for (let j = 3; j < h; j += 3) {
      const k = Math.round(j * 0.23);
      line(x - k, y - h + j, x, y - h + j - 5, black);
      line(x + k, y - h + j, x, y - h + j - 5, black);
    }
  }
  // Foreground cemetery, ironwork and a crumbling causeway.
  for (let x = 0; x < 256; x += 6) {
    const y = 217 + Math.floor(Math.sin(x / 17) * 5);
    box(x, y, 1, 22, black);
    put(x, y - 1, 0x712339);
    box(x - 1, y + 1, 3, 2, black);
    box(x, y + 6, 7, 1, black);
    box(x, y + 10, 7, 1, black);
  }
  for (const [x, y] of [
    [121, 210],
    [223, 207],
    [245, 195],
    [90, 201],
  ]) {
    box(x - 2, y, 5, 37, black);
    box(x - 8, y + 5, 17, 5, black);
    box(x - 2, y, 5, 1, stone[3]);
    box(x - 8, y + 5, 6, 1, stone[3]);
    box(x + 3, y + 5, 6, 1, stone[2]);
    box(x - 2, y, 1, 22, stone[1]);
  }
  box(0, 232, 256, 24, black);
  for (let i = 0; i < 3; i++)
    for (let x = -9 * (i % 2); x < 256; x += 18) {
      const y = 232 + i * 7;
      box(x, y, 17, 6, stone[1]);
      box(x, y, 16, 1, stone[3]);
      box(x + 1, y + 1, 15, 2, stone[2]);
      put(x + 1, y + 1, stone[4]);
      for (let j = 0; j < 8; j++) put(x + r(17), y + r(6), stone[r(3)]);
    }
  return finish();
}

function vial() {
  const { put, finish } = pixels(11, 14);
  const rows = [
    '     r',
    '    rr',
    '    rrR',
    '   rrRR',
    '   rRRRr',
    '  rrWRRrr',
    '  rWWRRRr',
    ' rRWRRRRRr',
    ' rRWRRRRrr',
    ' rWRRRRrrr',
    ' drRRRrrrd',
    '  drrrrrd',
    '   drrrd',
    '    ddd',
  ];
  rows.forEach((s, y) =>
    [...s].forEach((a, x) => {
      if (a !== ' ') put(x, y, { r: garnet, R: ruby, W: 0xffb7a1, d: 0x62051e }[a]);
    }),
  );
  return finish();
}
export const keep = { fortress: castle(), vial: vial() };
