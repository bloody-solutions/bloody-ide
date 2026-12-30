// One short-lived layer over the citadel. The source of the splash is the
// centre of the portrait, even when the editor or the terminal is resized.
export function rupture(scene, moving, sound, level) {
  const canvas = document.createElement('canvas');
  canvas.className = 'rupture';
  canvas.width = 960;
  canvas.height = 400;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:7;pointer-events:none';
  const ctx = canvas.getContext('2d');
  if (ctx) scene.append(canvas);

  let impact, frame, timeout, still;
  if (sound) {
    // Layered cut of the same wet impact used for the heart bites.
    impact = new Audio(COUNTESS_AUDIO.rupture);
    impact.volume = .69 + .05 * level;
    impact.preservesPitch = false;
    impact.playbackRate = 1.06 - .04 * level;
    impact.play().catch(() => {});
  }
  function stop() {
    clearTimeout(timeout);
    clearTimeout(still);
    cancelAnimationFrame(frame);
    canvas.remove();
    impact?.pause();
    impact = null;
  }
  timeout = setTimeout(stop, 1850);
  if (!ctx) return stop;

  const drops = [], random = Math.random;
  const colours = ['#450011', '#680009', '#950016', '#ba031b', '#ef1135'];
  const shades = colours.map(colour => {
    const shade = ctx.createLinearGradient(0, -1, 0, 1);
    shade.addColorStop(0, '#53000e');
    shade.addColorStop(.24, colour);
    shade.addColorStop(.72, colour);
    shade.addColorStop(1, '#29000d');
    return shade;
  });
  // Each jet has a common direction and pressure. Large clots lead the
  // smaller trailing spray, which slows faster and disperses in the air.
  for (let i = 0; i < 17 + level * 3; i++) {
    const angle = 2.4 * i + random() * .62;
    const speed = (450 + random() * 820) * (.8 + .07 * level);
    const ox = 480 + (random() - .5) * 132;
    const oy = 151 + (random() - .5) * 123;
    const thickness = 3.8 + random() * 6.4;
    const bend = random() - .5;
    for (let j = 0; j < 26; j++) {
      const mist = j > 10;
      const fraction = mist ? .3 + random() * 2.45 : .16 + .089 * j;
      const a = angle + bend * fraction + (random() - .5) * (mist ? .9 : .12);
      const v = speed * fraction;
      const size = mist ? .46 + random() ** 2 * 1.8 : thickness * (.26 + random() ** 2);
      drops.push({
        x: ox, y: oy, curl: random() - .5, vx: Math.cos(a) * v, vy: Math.sin(a) * .68 * v - 115,
        drag: 1.8 + random() + 1.7 / size, size, life: .4 + random() * .77,
        colour: (mist ? colours : shades)[Math.floor(random() * colours.length)],
      });
    }
  }

  const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  haze.addColorStop(0, '#710019');
  haze.addColorStop(.38, '#97071ec9');
  haze.addColorStop(1, '#ae001a00');
  const start = performance.now();
  function paint(now) {
    const t = moving ? (now - start) / 1000 + .026 : .17;
    if (t >= 1.21) {
      canvas.remove();
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (t < .43) {
      ctx.save();
      ctx.translate(480, 150 + 150 * t * t);
      ctx.scale(135 + t * 610, 135 + t * 180);
      ctx.fillStyle = haze;
      ctx.globalAlpha = (1 - t / .43) ** 2;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
    const gravity = 480 * t * t;
    for (const p of drops) {
      if (t > p.life) continue;
      const decay = Math.exp(-p.drag * t);
      const distance = (1 - decay) / p.drag;
      const x = p.x + p.vx * distance;
      const y = p.y + p.vy * distance + gravity;
      if (y < -40 || y > 440 || x < -40 || x > 1000) continue;
      const r = p.size * (1 - .63 * t / p.life);
      const vx = p.vx * decay, vy = p.vy * decay + t * 960;
      const speed = Math.hypot(vx, vy) || 1;
      const tail = Math.min(7, speed * (.005 + .046 * Math.max(0, 1 - t * 2.5)) / r);
      const dx = vx * r / speed, dy = vy * r / speed;
      ctx.setTransform(dx, dy, -dy, dx, x, y);
      ctx.globalAlpha = Math.min(1, (p.life - t) * 5);
      ctx.fillStyle = p.colour;
      if (r < 1.4) {
        ctx.fillRect(-.7 - .25 * tail, -.64, 1.45 + .25 * tail, 1.28);
        continue;
      }
      // The leading bead pulls a thin curved filament along its trajectory.
      const offset = p.curl * tail * .55;
      const end = -1 - tail;
      ctx.beginPath();
      ctx.arc(0, 0, 1, -Math.PI / 2, Math.PI / 2);
      ctx.bezierCurveTo(-1, 1, .52 * end, .3 + offset, end, offset);
      ctx.bezierCurveTo(.47 * end, -.22 + offset, -.84, -1, 0, -1);
      ctx.fill();
      if (r > 2.2) {
        ctx.fillStyle = '#ff879166';
        ctx.beginPath();
        ctx.ellipse(-.23, -.65, .41, .12, 0, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
    ctx.resetTransform();
    ctx.globalAlpha = 1;
    if (moving) frame = requestAnimationFrame(paint);
    else still = setTimeout(() => canvas.remove(), 320);
  }
  paint(start);
  return stop;
}
