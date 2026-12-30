// Two rising curtains of fire, rendered in the castle's native pixel grid.
// The noise field is fixed so dropped frames never alter the choreography.
export function createFire() {
  let seed = 0x16747;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const field = Float32Array.from({ length: 65536 }, () => rand() - .5);
  function noise(x, y) {
    const u = Math.floor(x), v = Math.floor(y);
    const p = ((v & 255) << 8) | (u & 255), q = ((v & 255) << 8) | ((u + 1) & 255);
    const a = x - u, b = y - v;
    return (field[p] * (1 - a) + field[q] * a) * (1 - b) +
      (field[(p + 256) & 65535] * (1 - a) + field[(q + 256) & 65535] * a) * b;
  }
  const ramp = [
    [96, 0, 64, 0], [121, 0, 67, 55], [172, 2, 63, 107], [201, 2, 44, 170],
    [251, 22, 38, 229], [255, 66, 27, 247], [255, 134, 35, 255], [255, 222, 130, 255],
  ];
  const palette = new Uint8ClampedArray(1024);
  for (let i = 0; i < 256; i++) {
    const f = i * (ramp.length - 1) / 256, k = Math.floor(f);
    for (let j = 0; j < 4; j++)
      palette[4 * i + j] = ramp[k][j] + (ramp[k + 1][j] - ramp[k][j]) * (f - k);
  }
  const width = 168, height = 112;
  const surface = document.createElement('canvas');
  surface.width = width;
  surface.height = height * 2;
  const brush = surface.getContext('2d');
  if (!brush) return () => {};
  const frame = brush.createImageData(width, height * 2);
  const pixels = frame.data;
  const glow = brush.createRadialGradient(0, 0, 0, 0, 0, 1);
  glow.addColorStop(0, 'rgba(255,24,16,.47)');
  glow.addColorStop(.42, 'rgba(230,19,44,.3)');
  glow.addColorStop(1, 'rgba(165,0,66,0)');
  // The gaps between the two runs of fire correspond to the stone columns.
  const columns = [];
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i < width; i++) {
      const x = 90 + 2 * i;
      const base = x < 170 ? 328 - .34 * (x - 90) : 337 - Math.abs(x - 282) * .30;
      const foot = base + 14 * noise(i * .08, side) + 10 * noise(i * .32, side);
      const verge = Math.max(0, Math.min(1, (x - 204) / 42, (413 - x) / 70));
      const aisle = Math.max(0, Math.min(1, (x - 94) / 29, (171 - x) / 33));
      const bottom = x < 170 ? 331 : Math.min(350, 322 + (x - 210) * .78, 315 + (380 - x) * .39);
      columns.push({ foot, bottom, size: verge + aisle * .48 });
    }
  }
  const embers = Array.from({ length: 134 }, (_, i) => ({
    side: i & 1, x: 202 + rand() * 190, offset: rand(), life: .65 + rand() * 1.4,
    rise: 72 + rand() * 177, drift: 30 + rand() * 62, width: .68 + rand() * 1.4,
  }));
  return (ctx, time, intensity) => {
    if (intensity <= 0) return;
    let p = 0;
    for (let side = 0; side < 2; side++) {
      for (let row = 0; row < height; row++) {
        const y = 132 + row * 2;
        const v = (y + time * 120) / 58;
        for (let col = 0; col < width; col++, p += 4) {
          const { foot, bottom, size } = columns[side * width + col];
          const h = foot - y;
          if (!size || y >= bottom || h < -24 || h > 180 * size * intensity) {
            pixels[p + 3] = 0;
            continue;
          }
          // Bending the sampling coordinates at three scales makes the
          // tongues split and curl as they cool in the updraught.
          const x = col * .073 + side * 49;
          const bend = noise(x * .72 + time * .37, v * .85);
          const twist = noise(x * 1.8 + bend, v * 1.52 - time * .5);
          const u = x + bend * 1.94 + twist * .84 + noise(x * 4.5, v * 3.8) * .33;
          const w = v + time * .54 + bend * .95;
          const flicker = noise(u * 1.3, w) * .91 + noise(u * 3, w * 1.67) * .51 +
            noise(u * 6.5, w * 3.7) * .26 + noise(u * 14, w * 8) * .15;
          const heat = .72 + flicker - Math.max(h - 11, 0) / (145 * size * intensity) +
            Math.min(0, (h - 11) * .019);
          const index = Math.min(255, Math.max(0, heat * 255)) << 2;
          pixels[p] = palette[index];
          pixels[p + 1] = palette[index + 1];
          pixels[p + 2] = palette[index + 2];
          pixels[p + 3] = palette[index + 3] * Math.min(1, size * 2, (h + 24) / 32, (bottom - y) / 26) * intensity;
        }
      }
    }
    brush.putImageData(frame, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (let side = 0; side < 2; side++) {
      if (side) {
        ctx.translate(1120, 0);
        ctx.scale(-1, 1);
      }
      ctx.save();
      ctx.translate(300, 285);
      ctx.scale(164, 129);
      ctx.globalAlpha *= intensity * (.9 + noise(time * 7, side) * .18);
      ctx.fillStyle = glow;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
      ctx.drawImage(surface, 0, side * height, width, height, 90, 132, width * 2, height * 2);
    }
    ctx.restore();
    ctx.save();
    const alpha = ctx.globalAlpha;
    for (const e of embers) {
      const age = (time / e.life + e.offset) % 1;
      const x = e.x + Math.sin(age * 8 + e.offset * 19) * 12 - (e.drift * age * .45);
      const y = 301 - e.rise * age * (.6 + .4 * age);
      ctx.globalAlpha = alpha * intensity * Math.sin(age * Math.PI);
      ctx.fillStyle = e.width > 1.6 ? '#ffc579' : '#ff4747';
      ctx.fillRect(Math.round(e.side ? 1120 - x : x), Math.round(y), e.width, e.width * 1.75);
    }
    ctx.restore();
  };
}
