import { deflateSync, crc32 } from 'node:zlib';

export function pixels(w, h) {
  const buf = Buffer.alloc(h * (w * 4 + 1));
  function put(x, y, c, a = 255) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * (w * 4 + 1) + x * 4 + 1;
    buf[i] = c >> 16;
    buf[i + 1] = c >> 8;
    buf[i + 2] = c;
    buf[i + 3] = a;
  }
  function box(x, y, width, height, c) {
    for (let i = 0; i < height; i++) for (let j = 0; j < width; j++) put(x + j, y + i, c);
  }
  function line(x, y, tx, ty, c) {
    const n = Math.max(Math.abs(x - tx), Math.abs(y - ty), 1);
    for (let i = 0; i <= n; i++) put(x + ((tx - x) * i) / n, y + ((ty - y) * i) / n, c);
  }
  function circle(x, y, r, c) {
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) put(x + i, y + j, c);
  }
  function finish(frames = 1, fps = 12) {
    const num = (n) => {
      const b = Buffer.alloc(4);
      b.writeUInt32BE(n);
      return b;
    };
    function chunk(tag, data) {
      const both = Buffer.concat([Buffer.from(tag), data]);
      return Buffer.concat([num(data.length), both, num(crc32(both))]);
    }
    const header = Buffer.concat([num(w), num(h / frames), Buffer.from([8, 6, 0, 0, 0])]);
    const chunks = [Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header)];
    // Optional APNG. Each full frame replaces the last, including alpha.
    if (frames > 1) chunks.push(chunk('acTL', Buffer.concat([num(frames), num(0)])));
    const size = buf.length / frames;
    let sequence = 0;
    for (let i = 0; i < frames; i++) {
      if (frames > 1)
        chunks.push(
          chunk(
            'fcTL',
            Buffer.concat([
              num(sequence++),
              num(w),
              num(h / frames),
              num(0),
              num(0),
              Buffer.from([0, 1, 0, fps, 0, 0]),
            ]),
          ),
        );
      const pixels = deflateSync(buf.subarray(i * size, (i + 1) * size), { level: 9 });
      chunks.push(
        i === 0 ? chunk('IDAT', pixels) : chunk('fdAT', Buffer.concat([num(sequence++), pixels])),
      );
    }
    const file = Buffer.concat([...chunks, chunk('IEND', Buffer.alloc(0))]);
    return 'url("data:image/png;base64,' + file.toString('base64') + '")';
  }
  return { put, box, line, circle, finish };
}
