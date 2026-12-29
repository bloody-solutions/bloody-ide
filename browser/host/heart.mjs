// Original pixel sprites for Bloide. All drawing uses the integer pixel grid.
// The ventricle walls, veins, valve stems and drops move on independent beats.
import { readFileSync } from 'node:fs';
import { pixels } from './pixels.mjs';

const colours = [
  '200719',
  '420822',
  '690823',
  '94091f',
  'bf0b20',
  'ea1326',
  'ff3842',
  'ff7974',
  'ffceaa',
  'fff2dc',
  '2b1036',
  '4d184a',
  '772865',
  'b54482',
  'ea75ad',
  'ffc1cd',
  'cc2550',
  'fc923c',
].map((c) => Buffer.from(c + 'ff', 'hex'));

function canvas(size) {
  const data = Buffer.alloc(size * size * 4);
  function pixel(c, x, y) {
    if (x >= 0 && y >= 0 && x < size && y < size) colours[c].copy(data, (y * size + x) * 4);
  }
  function line(c, points, radius = 0) {
    for (let n = 2; n < points.length; n += 2) {
      const x = points[n - 2],
        y = points[n - 1];
      const dx = points[n] - x,
        dy = points[n + 1] - y;
      const len = Math.max(1, Math.abs(dx), Math.abs(dy));
      for (let i = 0; i <= len; ++i) {
        const a = Math.round(x + (dx * i) / len),
          b = Math.round(y + (dy * i) / len);
        for (let j = -radius; j <= radius; j++)
          for (let k = -radius; k <= radius; k++)
            if (j * j + k * k <= radius * radius + radius / 2) pixel(c, a + j, b + k);
      }
    }
  }
  function fill(c, points) {
    for (let y = 0; y < size; y++) {
      const hits = [];
      for (let n = 0, m = points.length - 2; n < points.length; m = n, n += 2) {
        const a = points[m + 1],
          b = points[n + 1];
        if (a <= y !== b <= y) hits.push(points[m] + ((y - a) * (points[n] - points[m])) / (b - a));
      }
      hits.sort((a, b) => a - b);
      for (let i = 0; i < hits.length; i += 2)
        for (let x = Math.ceil(hits[i]); x < hits[i + 1]; x++) pixel(c, x, y);
    }
    line(c, points.concat(points.slice(0, 2)));
  }
  return { data, pixel, line, fill };
}

function sprite(pump, lift, drop) {
  const { data, pixel: dot, line: l, fill: f } = canvas(56);
  // Raised arteries, cut ends and branching vessels.
  const shift = (p, x, y) => p.map((a, i) => a + (i % 2 ? y : x));
  function tube(p, r, violet = false) {
    const [rim, dark, mid, light, gleam] = violet ? [10, 11, 12, 13, 14] : [1, 2, 4, 5, 7];
    l(rim, p, r + 1);
    l(dark, p, r);
    l(mid, shift(p, -1, 0), r - 1);
    l(light, shift(p, -1, -1), Math.max(0, r - 2));
    l(gleam, shift(p, -2, -1));
  }
  function end(x, y, w, violet = false) {
    f(violet ? 13 : 6, [
      x - w,
      y,
      x - w + 1,
      y - 1,
      x + w - 1,
      y - 1,
      x + w,
      y,
      x + w - 1,
      y + 1,
      x - w + 1,
      y + 1,
    ]);
    l(0, [x - w + 1, y, x + w - 1, y]);
    dot(violet ? 15 : 8, x - w + 1, y - 1);
  }
  const b = lift,
    a = pump,
    h = 47 - a;
  const left = 9 - a,
    right = 46 + a,
    tip = 37 + a;
  // The main aortic arch sits behind the pulmonary trunk.
  tube([34, 19, 36, 14 - b, 41, 12 - b], 2);
  tube([36, 21, 43, 17, 48, 17], 2);
  end(48, 17, 2);
  tube([24, 12, 22, 6 - b, 20, 5 - b], 2);
  tube([28, 11, 28, 4 - b], 2);
  tube([32, 11, 34, 6 - b], 2);
  end(20, 5 - b, 2);
  end(28, 4 - b, 2);
  end(34, 6 - b, 2);
  tube([21, 21, 21, 15 - b, 23, 11 - b, 26, 10 - b, 31, 10 - b, 34, 13 - b, 34, 20], 4);
  l(6, [18, 15 - b, 20, 11 - b, 24, 8 - b, 30, 8 - b, 33, 10 - b, 35, 13 - b], 1);
  l(7, [19, 13 - b, 21, 10 - b, 25, 8 - b, 28, 8 - b]);
  l(9, [23, 9 - b, 25, 8 - b]);
  dot(8, 31, 9 - b);
  l(3, [24, 14 - b, 28, 12 - b, 31, 14 - b, 32, 18]);
  tube([17, 21, 16, 15, 12, 10 - b], 3, true);
  end(12, 9 - b, 3, true);
  tube([14, 22, 8, 18 - b], 2);
  end(8, 18 - b, 2);

  // The dark outer wall narrows as the apex lifts.
  f(0, [
    left,
    22,
    15,
    16,
    24,
    18,
    33,
    17,
    right - 5,
    16,
    right,
    23,
    right + 1,
    31,
    right - 1,
    39,
    tip + 5,
    h - 2,
    tip + 2,
    h + 1,
    tip - 4,
    h + 1,
    23,
    h - 3,
    14,
    39,
    left,
    34,
    left - 2,
    27,
  ]);
  f(1, [
    left,
    23,
    19,
    17,
    31,
    18,
    40,
    17,
    right - 1,
    22,
    right,
    32,
    right - 2,
    39,
    tip + 3,
    h - 1,
    tip,
    h,
    tip - 5,
    h,
    23,
    h - 4,
    14,
    38,
    left,
    32,
    left - 1,
    28,
  ]);
  f(3, [
    left,
    25,
    17,
    19,
    26,
    20,
    34,
    19,
    40,
    19,
    right - 2,
    24,
    right,
    30,
    right - 3,
    39,
    tip + 1,
    h - 2,
    tip - 4,
    h - 1,
    24,
    h - 5,
    15,
    37,
    left + 1,
    32,
  ]);
  // Left ventricle, in three bands of saturated scarlet.
  f(4, [
    28,
    25,
    32,
    21,
    40,
    20,
    right - 2,
    24,
    right - 2,
    33,
    right - 5,
    40,
    tip,
    h - 3,
    32,
    h - 3,
    28,
    h - 7,
    25,
    32,
  ]);
  f(5, [30, 25, 36, 21, 40, 21, right - 3, 25, right - 4, 31, 39, 35, 37, 40 - a, 33, 39 - a, 29, 32]);
  f(6, [32, 25, 36, 22, 40, 22, 42, 25, 40, 28, 38, 27, 34, 32, 31, 29]);
  f(7, [34, 24, 37, 22, 39, 22, 41, 25, 38, 24, 36, 26, 33, 27]);
  l(8, [35, 24, 38, 23]);
  dot(9, 36, 24);
  dot(9, 34, 26);
  l(6, [39, 29, 38, 32, 36, 34]);
  dot(7, 40, 28);
  l(2, [right, 28, right - 1, 33, right - 3, 38, tip + 2, h - 5, tip, h - 2]);
  l(6, [right, 26, right, 31, right - 1, 34]);
  dot(8, right, 29);
  l(4, [right - 3, 36, right - 6, 41, tip, h - 2]);
  l(5, [tip - 5, h - 2, tip - 1, h - 1, tip + 2, h - 2]);
  l(2, [28, 36, 31, 40 - a, 36, h - 3, tip + 1, h - 4]);
  // Right ventricle, wrapping round the front.
  f(4, [left + 1, 25, 16, 22, 25, 24, 28, 30, 25, 36 - a, 28, h - 6, 22, h - 6, 14, 36, left + 1, 31]);
  f(5, [left + 2, 29, 16, 24, 25, 26, 23, 30, 24, 35, 19, 37 - a, 14, 34]);
  f(6, [left + 3, 28, 17, 26, 21, 26, 19, 30, 17, 32, 13, 31]);
  l(7, [13, 29, 16, 27, 20, 27]);
  dot(9, 16, 28);
  dot(8, 14, 29);
  l(3, [left + 1, 30, left + 4, 35, 22, h - 6, 28, h - 5]);
  l(6, [left, 29, left + 1, 33, 16, 38, 21, h - 5]);
  l(2, [17, 38, 24, h - 5, 30, h - 4]);
  l(5, [22, h - 5, 27, h - 3]);
  dot(7, 27, h - 3);

  // Folded auricles on either side of the great vessels.
  f(1, [8, 22, 12, 17, 19, 16, 25, 20, 24, 24, 19, 24, 14, 27, left, 31, 7, 28]);
  f(3, [8, 22, 13, 18, 18, 17, 23, 20, 21, 23, 16, 23, 12, 26, 8, 27]);
  f(5, [9, 21, 14, 18, 17, 18, 21, 20, 17, 20, 14, 23, 9, 24]);
  l(6, [9, 23, 11, 21, 15, 19, 18, 19]);
  l(8, [11, 21, 13, 20]);
  dot(9, 14, 19);
  dot(7, 16, 19);
  dot(6, 10, 26);
  l(2, [16, 22, 19, 21, 22, 22]);
  l(5, [16, 23, 21, 23]);
  f(1, [32, 18, 37, 15, 43, 16, 46, 20, 44, 24, 39, 21, 33, 23]);
  f(4, [33, 19, 37, 16, 42, 16, 45, 20, 42, 21, 39, 19, 35, 21]);
  l(6, [36, 18, 39, 17, 42, 18, 44, 20]);
  dot(8, 40, 17);
  tube([26, 23, 27, 18 - b, 30, 15 - b, 38, 13 - b, 44, 10 - b], 3, true);
  end(44, 10 - b, 3, true);
  l(14, [24, 19 - b, 27, 15 - b, 30, 13 - b, 37, 11 - b]);
  l(15, [28, 14 - b, 30, 13 - b]);
  dot(9, 27, 15 - b);
  l(11, [29, 21, 31, 17 - b, 37, 15 - b, 42, 13 - b]);
  l(13, [31, 17 - b, 37, 15 - b]);
  l(16, [23, 21, 26, 23, 30, 22, 32, 20]);

  // Inset coronary groove and curling branches, picked out in reflected light.
  const bend = 26 - a,
    low = h - 7;
  l(1, [22, 23, 27, 25, 29, 28, bend, 34, bend + 1, low, 31, h - 3], 1);
  l(10, [23, 24, 27, 26, 27, 30, bend - 1, 33, bend, low, 30, h - 4]);
  l(12, [25, 25, 27, 28, bend - 2, 35, bend, low, 30, h - 4]);
  l(14, [26, 28, 26, 30]);
  dot(14, bend - 2, 36);
  l(2, [29, 26, 31, 29, 34, 30, 37, 35, 41, 36, 42, 38]);
  l(3, [36, 33, 39, 31, 43, 31]);
  l(7, [31, 28, 34, 29, 37, 34, 40, 35]);
  l(6, [36, 32, 39, 30, 41, 30]);
  l(2, [26, 31, 22, 32, 20, 36, 17, 37]);
  l(3, [22, 33, 19, 31, 17, 31]);
  l(6, [25, 31, 22, 31, 20, 35, 17, 36]);
  l(7, [21, 33, 20, 34]);
  dot(8, 23, 31);
  l(3, [24, 23, 28, 25, 30, 28, bend + 1, 34, bend + 2, low, 33, h - 3], 1);
  l(6, [24, 23, 28, 25, 30, 28, bend + 1, 34, bend + 2, low, 32, h - 3]);
  l(7, [25, 23, 28, 24, 29, 26]);
  l(8, [29, 29, 28, 31]);
  l(6, [28, 35, 32, 35, 33, 38 - a, 37, h - 5]);
  dot(8, 29, 35);
  dot(8, 26, 24);
  dot(9, 28, 26);
  dot(7, bend + 2, low);
  dot(7, tip - 2, h - 2);
  // Hanging threads and one falling bead.
  function drip(x, y, n) {
    l(2, [x - 1, y, x, y + 2, x, y + n, x + 1, y + n]);
    l(5, [x, y + 1, x, y + n]);
    l(6, [x - 1, y + n - 1, x, y + n]);
    dot(8, x, y + n - 1);
  }
  drip(11, 35 - a, 6 + a);
  drip(20, h - 6, 4 + a);
  drip(tip - 1, h, 4 + Math.min(1, drop));
  drip(right - 1, 36, 3 + a);
  if (drop > 1) {
    l(5, [20, 44 + drop, 20, 45 + drop], 1);
    dot(8, 19, 44 + drop);
  }
  return data;
}

// A sheet lets the main heart follow the same clock as its crest and
// the optional sound. Frame 2 is held for the quiet part of the beat.
function sheet(size, frames) {
  const dst = pixels(size * frames.length, size);
  for (const [frame, buf] of frames.entries()) {
    for (let i = 0; i < size * size; i++) {
      if (buf[i * 4 + 3])
        dst.put((i % size) + frame * size, Math.floor(i / size), buf.readUIntBE(i * 4, 3));
    }
  }
  return dst.finish();
}

const relaxed = sprite(0, 0, 0);
export const heart = {
  rest: sheet(56, [relaxed]),
  beat: sheet(56, [
    sprite(2, 1, 0),
    sprite(1, 1, 0),
    relaxed,
    sprite(1, 1, 1),
    sprite(0, 0, 1),
    sprite(0, 0, 2),
    sprite(0, 0, 5),
    sprite(0, 0, 9),
    relaxed,
  ]),
  crest:
    'url("data:image/svg+xml;base64,' +
    readFileSync(new URL('./crest.svg', import.meta.url)).toString('base64') +
    '")',
};
