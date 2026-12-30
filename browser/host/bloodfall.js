// The blood sits on the glass in front of the apparitions. Its clock
// comes from the scene so stopping the scene also stops every droplet.
const clamp = t => Math.max(0, Math.min(1, t));
const lane = 30, length = 960, tracks = 12;

// One atlas of winding tracks. A curved profile across each stream gives
// it a dark meniscus, a translucent core and broken specular highlights.
function wetGlass(rand) {
  const film = document.createElement('canvas');
  film.width = tracks * lane;
  film.height = length;
  const brush = film.getContext('2d');
  if (!brush) return;
  const image = brush.createImageData(film.width, length);
  const mid = new Float32Array(length * tracks);
  for (let k = 0; k < tracks; k++) {
    let x = 0, dx = 0, ripple = 0, light = 0;
    for (let y = 0; y < length; y++) {
      dx = dx * .91 + (rand() - .5) * .09 - .004 * x;
      x += dx;
      mid[k * length + y] = x;
      ripple = ripple * .93 + (rand() - .5) * .44;
      light = light * .85 + (rand() - .5) * .48;
      const r = 4.5 + ripple + 1.4 * Math.sin(k + y * .025) +
        Math.max(0, 3.4 * Math.sin(k + y * .12) - 1.6);
      for (let i = 0; i < lane; i++) {
        const d = (i - lane / 2 - x) / r;
        if (Math.abs(d) > 1.05) continue;
        const p = 4 * (y * film.width + k * lane + i);
        const sheen = clamp(1 - Math.abs(d + .57 - dx) * 5) * clamp(light + .4);
        const red = 77 + rand() * 16 + 72 * d - d * d * 24;
        image.data[p] = red + sheen * 220;
        image.data[p + 1] = sheen * 96;
        image.data[p + 2] = red * .16 + sheen * 105;
        image.data[p + 3] = 229 * clamp((1.05 - Math.abs(d)) * 6);
      }
    }
  }
  brush.putImageData(image, 0, 0);
  // A single shaded bead scales from fine airborne flecks to the heavy
  // leading drop of a rivulet.
  const bead = document.createElement('canvas');
  bead.width = bead.height = 48;
  const b = bead.getContext('2d');
  if (!b) return;
  const rim = b.createRadialGradient(29, 34, 1, 24, 24, 23);
  for (const [stop, colour] of [
    [0, '#c70e26'], [.23, '#b60322'], [.49, '#67000a'],
    [.82, '#39000d'], [.94, '#1e0006'], [1, '#73001900'],
  ]) rim.addColorStop(stop, colour);
  b.fillStyle = rim;
  b.fillRect(0, 0, 48, 48);
  for (const [x, y, w, h, colour] of [
    [14, 11, 6, 2, '#fff0e86f'], [21, 7, 1.4, 1.5, '#ffc2b3bc'],
    [15, 15, 4, .9, '#db3a4493'], [32, 38, 6, 1, '#ff817e9a'],
  ]) {
    b.beginPath();
    b.ellipse(x, y, w, h, -.65, 0, Math.PI * 2);
    b.fillStyle = colour;
    b.fill();
  }
  return { film, bead, mid };
}

// Surface tension bursts a large glob into a lobed stain and satellites.
// Bake the irregular edges so each impact needs just one draw call.
function splatter(rand) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 160;
  const ink = tile.getContext('2d');
  if (!ink) return tile;
  ink.translate(80, 80);
  const reach = 14 + rand() * 13;
  ink.rotate(reach * 2.4);
  ink.scale(.98, .5 + (reach % 3) * .17);
  const colour = ink.createRadialGradient(0, -4, 2, 0, 0, 37);
  colour.addColorStop(0, '#330006');
  colour.addColorStop(.58, '#750009');
  colour.addColorStop(1, '#a5071c');
  ink.fillStyle = colour;
  ink.strokeStyle = '#380008';
  ink.beginPath();
  const n = 36;
  for (let i = 0; i <= n; i++) {
    const angle = 2 * Math.PI * i / n;
    const r = reach * (.77 + .24 * rand() + .2 * Math.sin(3 * angle) + .11 * Math.sin(6 * angle));
    ink.lineTo(Math.cos(angle) * r, Math.sin(angle) * r * 1.21);
  }
  ink.closePath();
  ink.fill();
  ink.stroke();
  for (let j = 0; j < 19; j++) {
    ink.rotate(rand() * 6.28);
    const d = 13 + rand() ** 2 * 47;
    const spread = 2 + rand() * 7;
    ink.beginPath();
    ink.moveTo(6, -spread);
    ink.quadraticCurveTo(16, 0, d, 0);
    ink.quadraticCurveTo(18, .4, 8, spread);
    ink.fill();
    ink.beginPath();
    ink.ellipse(d, 0, rand() * 3.8, .4 + rand() * 1.2, 0, 0, 6.28);
    ink.fill();
    for (let k = 0; k < 5; k++) {
      const px = d + rand() * (76 - d), py = rand() * 26 - 13;
      ink.beginPath();
      ink.ellipse(px, py, rand() * 2.8, .3 + rand(), .1, 0, 6.28);
      ink.fill();
    }
  }
  ink.setTransform(1, 0, 0, 1, 80, 80);
  ink.globalCompositeOperation = 'source-atop';
  for (let j = 0; j < 72; j++) {
    ink.fillStyle = j % 3 ? '#d827372e' : '#1f000933';
    ink.beginPath();
    ink.ellipse(rand() * 45 - 22, rand() * 44 - 22, 1 + rand() * 4, rand() * 2, -1.1, 0, 6.28);
    ink.fill();
  }
  ink.fillStyle = '#ffc4be64';
  ink.beginPath();
  ink.ellipse(-10, -12, 4, 1.2, -.8, 0, 6.28);
  ink.fill();
  return tile;
}

export function createBloodfall() {
  let seed = 798577;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const glass = wetGlass(rand);
  if (!glass) return () => {};
  const { film, bead, mid } = glass;
  const stains = Array.from({ length: 10 }, () => splatter(rand));
  const runs = [], spray = [], jets = [];
  function stream(level, side, x, y, start, radius, depth) {
    runs.push({ level, side, x, y, start, radius, depth, track: Math.floor(rand() * tracks),
      speed: (.37 + rand() * .52) * (radius + 2) * 33, phase: rand() * 6.28 });
  }
  for (let n = 0; n < 90; n++) {
    const level = Math.floor(n / 4.5) + 1;
    const x = n < 2 ? .11 : rand() ** 1.3;
    const radius = (2 + 11 * rand() ** 2) * (.54 + level / 30);
    stream(level, n % 2, x, -7, n < 2 ? -.4 : rand() * 2.4, radius,
      (100 + 50 * level) * (.24 + rand() * .78));
  }
  // Jets arrive in pulses. Droplets in a pulse start near one another,
  // then separate by speed, gravity and their distance from the glass.
  for (let n = 0; n < 16; n++) {
    const level = 5 + n, side = n & 1;
    const launch = n === 0 ? .15 : rand() * 3.05;
    const origin = .13 + rand() * .78;
    const vy = (rand() - .72) * 1220;
    jets.push({ level, side, launch, y: origin * 900, vy });
    for (let j = 0; j < 56; j++) {
      const t = launch + rand() * .18;
      const big = j < 12;
      const size = big ? rand() ** 2 * 19 + 3 : rand() ** 2 * 4 + .7;
      const hit = .22 + rand() * .41;
      const x = (.97 - size * .009) * (.1 + .9 * rand());
      const y = origin * 900;
      const velocity = vy + (rand() - .5) * (big ? 260 : 930);
      const end = y + hit * (velocity + 580 * hit);
      if (end < -4 || end > 904) continue;
      spray.push({ side, level, t, x, y, hit, size, velocity, stain: stains[j % 10] });
      if (size > 9) stream(level, side, x, end, t + hit, size * .5, 40 + rand() * 359);
    }
  }
  return (ctx, time, stage) => {
    if (stage < 1) return;
    time = Math.max(0, Math.min(time, 4));
    const width = ctx.canvas.width / ctx.getTransform().a;
    const edge = width * .28;
    const scale = Math.min(1.48, Math.max(.41, edge / 400));
    const alpha = ctx.globalAlpha;
    ctx.save();
    for (let side = 0; side < 2; side++) {
      if (side) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      // A ragged liquid ribbon follows the leading ballistic trajectory.
      // Its source pinches shut before the scattered drops hit the glass.
      for (const jet of jets) {
        const age = time - jet.launch;
        if (jet.side !== side || jet.level > stage || age < 0 || age > .61) continue;
        const pressure = clamp(age * 20) * clamp((.61 - age) * 5);
        const first = Math.max(0, age - .27), last = Math.min(age, .48);
        const path = new Path2D();
        const band = scale * pressure * (5 + jet.level * .6);
        for (let k = 0; k <= 60; k++) {
          const u = k < 30 ? k / 30 : (60 - k) / 30;
          const dt = first + (last - first) * u;
          const spread = band * (1.2 - .8 * u) * (.68 + .28 * Math.sin(61 * dt) + .1 * Math.cos(195 * dt));
          const y = jet.y + dt * (jet.vy + 580 * dt) + spread * (k < 30 ? 1 : -1);
          path.lineTo(dt * edge * 1.65, y);
        }
        ctx.globalAlpha = alpha * pressure;
        ctx.fillStyle = '#71000c';
        ctx.fill(path);
        ctx.strokeStyle = '#d31b3191';
        ctx.lineWidth = scale * 1.23;
        ctx.stroke(path);
      }
      for (const r of runs) {
        const t = time - r.start;
        if (r.side !== side || t <= 0 || r.level > stage) continue;
        const travel = r.speed * (t + .044 * (Math.cos(r.phase) - Math.cos(t * 11 + r.phase)));
        const h = Math.min(length - 1, r.depth * (1 - Math.exp(-travel / r.depth)));
        const radius = r.radius * scale;
        const x = r.x * edge;
        ctx.globalAlpha = alpha * clamp(t * 13);
        ctx.drawImage(film, r.track * lane, 0, lane, h, x - radius * 1.5, r.y, radius * 3, h);
        const tip = x + mid[r.track * length + Math.floor(h)] * radius / 10;
        const ry = radius * (1.65 + .22 * Math.sin(t * 9 + r.phase));
        ctx.drawImage(bead, tip - .79 * radius, r.y + h - 1.23 * ry, radius * 1.58, ry * 1.8);
      }
      for (const d of spray) {
        if (d.side !== side || d.level > stage || d.t > time) continue;
        const t = Math.min(d.hit, time - d.t);
        const a = t / d.hit;
        const x = d.x * edge * a;
        const y = d.y + t * (d.velocity + 580 * t);
        const radius = d.size * scale * (.58 + .42 * a);
        const tail = Math.min(6, (1 - a) * 16);
        ctx.globalAlpha = alpha * (a < 1 ? 1 : .86);
        if (tail > 0) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(Math.atan2(d.velocity + t * 1160, d.x * edge / d.hit));
          if (radius > 1.5) {
            ctx.fillStyle = '#680010';
            ctx.beginPath();
            ctx.moveTo(0, -radius * .8);
            ctx.quadraticCurveTo(-radius, 0, -radius * (2 + tail), radius * -.5);
            ctx.quadraticCurveTo(-radius, 0, 0, radius * .9);
            ctx.fill();
          }
          ctx.drawImage(bead, -radius * 1.5, -radius * .78, radius * 2.5, radius * 1.56);
          ctx.restore();
        } else if (d.size > 2.7) {
          const splash = Math.min(width * .30 - x, radius * (3.2 + clamp((time - d.t - d.hit) * 21) * 1.85));
          ctx.drawImage(d.stain, x - splash, y - splash, splash * 2, splash * 2);
        } else {
          ctx.drawImage(bead, x - radius, y - radius, radius * 2, radius * 2);
        }
      }
    }
    ctx.restore();
  };
}
