// Source-space sections of the two torn banners in citadel.webp. Each knot
// gives the x coordinate and the top and bottom of the cloth, from fly to hoist.
const banners = [
  [[558, 298, 312], [603, 278, 319], [632, 268, 315], [671, 261, 313],
   [701, 245, 300], [742, 239, 288], [772, 231, 291], [818, 214, 261],
   [854, 205, 255], [904, 196, 243]],
  [[701, 356, 372], [724, 349, 369], [758, 332, 362], [785, 325, 353],
   [804, 311, 340], [841, 299, 332]],
];
const left = 540, top = 190, width = 368, height = 201;
const clamp = (v) => Math.min(1, Math.max(0, v));
const mix = (a, b, t) => a + (b - a) * t;

// Separate the dark cloth from the sky once. Fill only its silhouette,
// sampling intact sky above and below each ribbon, including through tears.
function extract(ctx, image) {
  ctx.drawImage(image, left, top, width, height, 0, 0, width, height);
  const sky = ctx.getImageData(0, 0, width, height);
  const cloth = new Uint8ClampedArray(sky.data);
  const alpha = new Float32Array(width * height);
  const sections = [];
  function sample(edge, sign, channel) {
    let sum = 0;
    for (let dx = -4; dx <= 4; dx++) {
      for (let i = 0; i < 3; i++) sum += cloth[4 * (edge + dx + i * sign * width) + channel];
    }
    return sum / 27;
  }
  for (const [id, knots] of banners.entries()) {
    const pole = knots.at(-1)[0], length = pole - knots[0][0];
    for (let x = pole; x > knots[0][0]; x--) {
      const i = knots.findIndex(([edge]) => x <= edge);
      const a = knots[i - 1], b = knots[i], t = (x - a[0]) / (b[0] - a[0]);
      const y0 = Math.round(mix(a[1], b[1], t));
      const y1 = Math.round(mix(a[2], b[2], t));
      const start = (y0 - top) * width + x - left;
      const end = (y1 - top) * width + x - left;
      const u = (pole - x) / length;
      const above = [0, 1, 2].map(c => sample(start, -1, c));
      const below = [0, 1, 2].map(c => sample(end, 1, c));
      // The left edge of the red moon curves behind both pieces of fabric.
      for (let p = start; p <= end; p += width) {
        const y = top + Math.floor(p / width);
        const moon = clamp((x - 716 - (y - 235) ** 2 / 470) / 11);
        const threshold = id ? 110 + 46 * moon : 66 + 19 * clamp((x - 612) / 70) + 60 * moon;
        const opacity = clamp((threshold - cloth[4 * p]) / (id ? 38 : 28)) *
          clamp((p - start) / (2 * width)) * clamp((end - p) / (2 * width));
        alpha[p] = opacity;
        // Rebuild clear sky across the silhouette, leaving the spires and
        // cloud streaks untouched. Sample a little grain from the original sky.
        const skyWeight = clamp(Math.min(p - start, end - p) / (width * 5));
        const grain = 4 * Math.sin(p * 83.3 + y * y);
        for (let c = 0; c < 3; c++) {
          const value = mix(above[c], below[c], (p - start) / (end - start));
          sky.data[4 * p + c] = mix(cloth[4 * p + c], value + grain, skyWeight);
        }
      }
      sections.push({ start, end, u, id });
    }
  }
  const frame = ctx.createImageData(width, height);
  return (time) => {
    frame.data.set(sky.data);
    const gust = .81 + .19 * Math.sin(2.2 * time) + .08 * Math.sin(3.9 * time);
    for (const { start, end, u, id } of sections) {
      // Travel downwind from each fixed pole. Shorter cloth transmits the
      // same gust faster. The split ends flutter at different phases.
      const wave = (id ? 7 : 10) * u - 5.3 * time + id + 0.6 * Math.sin(2 * time);
      const amplitude = gust * (id ? 8 : 14) * u;
      const offset = amplitude * (Math.sin(wave) + .28 * Math.sin(2.6 * wave));
      const twist = amplitude * .16 * Math.cos(2 * wave);
      const shade = 1 + .26 * Math.cos(wave) * u;
      // Inverse mapping samples two neighbouring rows of cloth so a fold
      // cannot punch holes or produce overdraw as it foreshortens.
      const rows = (end - start) / width;
      const scale = 1 + 2 * twist / rows;
      const first = offset - twist;
      for (let y = Math.floor(first); y <= first + rows * scale; y++) {
        const source = (y - first) / scale;
        if (source < 0) continue;
        const row = Math.floor(source), k = source - row;
        const lo = start + width * row, hi = lo + width;
        const a = (1 - k) * alpha[lo], b = k * alpha[hi];
        if (a + b <= 0) continue;
        const q = 4 * (start + y * width);
        for (let c = 0; c < 3; c++) {
          frame.data[q + c] = sky.data[q + c] * (1 - a - b) +
            shade * (a * cloth[4 * lo + c] + b * cloth[4 * hi + c]);
        }
      }
    }
    ctx.putImageData(frame, 0, 0);
  };
}

export function installPennants(scene) {
  let canvas, image, draw, frame, last = -Infinity, active = false;
  function paint(now) {
    if (!active) return;
    frame = requestAnimationFrame(paint);
    if (now - last < 32) return;
    last = now;
    draw(now / 1000);
  }
  function start() {
    scene.append(canvas);
    paint(performance.now());
  }
  return (on) => {
    if (active === on) return;
    active = on;
    if (!on) {
      cancelAnimationFrame(frame);
      canvas?.remove();
      return;
    }
    if (draw) return start();
    if (image) return;
    const url = getComputedStyle(scene).getPropertyValue('--landscape').trim()
      .match(/^url\(['"]?([^'"]+)['"]?\)$/)?.[1];
    if (!url) return;
    image = new Image();
    image.onload = () => {
      canvas = document.createElement('canvas');
      canvas.className = 'pennants';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.width = width;
      canvas.height = height;
      const percentX = 100 / image.naturalWidth;
      const percentY = 100 / image.naturalHeight;
      canvas.style.cssText = 'position:absolute;pointer-events:none;' +
        'left:' + left * percentX + '%;top:' + top * percentY + '%;' +
        'width:' + width * percentX + '%;height:' + height * percentY + '%';
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      draw = extract(ctx, image);
      if (active) start();
    };
    image.src = url;
  };
}
