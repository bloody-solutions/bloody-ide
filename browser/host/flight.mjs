import { pixels } from './pixels.mjs';

// Each row is a separate group of bats. Draw all eight wing positions just
// once, at build time. The 80 x 80 animation needs no runtime canvas loop.
const width = 80,
  height = 40,
  frames = 8;
const ink = 0x06020b;
function bat(x, y, size, phase) {
  const scale = size / 2;
  const tip = Math.sin((phase * Math.PI) / 4);
  // Fill each wing between a curved leading edge and scalloped trailing edge.
  for (let i = 0; i <= scale; i++) {
    const t = i / scale,
      arch = Math.sin(Math.PI * t);
    const top = tip * t * scale * 0.72 - arch * scale * 0.33;
    const edge = top + (1 - t) * scale * (0.52 - 0.18 * Math.abs(Math.sin(t * 3 * Math.PI)));
    for (const dir of [-1, 1]) {
      const col = x + dir * i;
      line(col, Math.round(y + top), col, Math.round(y + edge), ink);
    }
  }
  put(x, y + size * 0.22, ink);
  if (size >= 12) {
    line(x - 1, y - 2, x, y + 1, ink);
    line(x + 1, y - 2, x, y + 1, ink);
  }
}
const groups = [
  [
    [12, 19, 20, 0],
    [39, 9, 10, 3],
    [54, 25, 14, 1],
    [72, 14, 8, 5],
  ],
  [
    [8, 22, 10, 6],
    [24, 12, 16, 2],
    [48, 17, 8, 5],
    [64, 29, 12, 3],
  ],
];
const { put, line, finish } = pixels(width, height * groups.length * frames);
for (const [row, group] of groups.entries()) {
  for (let f = 0; f < frames; f++) {
    for (const [x, y, size, phase] of group) {
      const lift = Math.round(Math.sin(((f + phase) * Math.PI) / 4));
      bat(x, (f * groups.length + row) * height + y + lift, size, f + phase);
    }
  }
}
export const flock = finish(frames, 14);
