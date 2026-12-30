import spirits from './spirits.webp';
import abominations from './abominations.webp';
import relics from './relics.webp';
import woods from './woods.webp';
import { createFire } from './hellfire.js';
import { createBloodfall } from './bloodfall.js';

const eyes = [
  [[107, 113], [147, 112]],
  [[118, 96], [156, 91]],
  [[121, 96], [158, 93]],
  [], [],
  [[178, 126], [266, 116], [170, 88], [227, 58], [275, 79]],
];
const clamp = n => Math.min(1, Math.max(0, n));
function smooth(n) {
  const x = clamp(n);
  return x * x * (3 - 2 * x);
}

let art;
export function prepareInferno() {
  art ??= [spirits, abominations, woods, relics].map(src => {
    const image = new Image();
    image.src = src;
    image.decode().catch(() => {});
    return image;
  });
}

// Keep each figure rigid in its own plane. Nearer bodies travel faster
// than the procession behind them. Only the firelight moves on their skins.
function drawDead(ctx, kind, x, y, height, side, t, alpha) {
  const sprite = art[Number(kind >= 3)];
  if (alpha <= 0 || !sprite.naturalWidth) return;
  const w = sprite.naturalWidth / 3, h = sprite.naturalHeight;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.scale(side * height / h, height / h);
  ctx.rotate(.036 * Math.cos(t * 2 + kind));
  ctx.drawImage(sprite, kind % 3 * w, 0, w, h, -w / 2, 0, w, h);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha *= .7 + .28 * Math.sin(t * 3);
  for (const [u, v] of eyes[kind]) {
    const light = ctx.createRadialGradient(u - w / 2, v, 0, u - w / 2, v, 19);
    light.addColorStop(0, '#ffb058');
    light.addColorStop(.24, '#ff1707b3');
    light.addColorStop(1, '#da170000');
    ctx.fillStyle = light;
    ctx.fillRect(u - w / 2 - 20, v - 20, 40, 40);
  }
  ctx.restore();
}

function paint(ctx, fire, visit, t, width) {
  const stage = visit.rage - 20;
  const rise = smooth(t / .62);
  ctx.clearRect(0, 0, width, 900);
  const wood = art[2];
  if (wood.naturalWidth) {
    const scale = Math.max(width / wood.naturalWidth, 900 / wood.naturalHeight);
    const w = wood.naturalWidth * scale, h = wood.naturalHeight * scale;
    ctx.globalAlpha = rise * (stage ? .87 : .44);
    ctx.drawImage(wood, (width - w) / 2, (900 - h) / 2, w, h);
  }
  const mid = width / 2;
  const narrow = width < 870;
  const dir = stage % 2 ? -1 : 1;
  const lunge = smooth((t - 3.36) / (stage > 9 ? .34 : .82));
  const panic = stage / 20;
  const procession = stage === 0 || stage > 5;
  ctx.globalAlpha = 1;
  if (procession) {
    const count = stage < 10 ? 2 : 4;
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? -1 : 1;
      const up = smooth((t - .1 - i * .12) / 1.24);
      const x = mid + side * width * (i < 2 ? .38 : .16);
      drawDead(ctx, (stage + i + 2) % 3, x, 568 - up * (267 + i * 57),
        Math.min(width * .29, 344), side, t + i, up * .52);
    }
  }
  // Alternate which side is watching, with the second face joining later.
  for (const side of [dir, -dir]) {
    if (side !== dir && stage > 0 && stage < 4) continue;
    const lead = side === dir;
    const kind = lead ? visit.monster : stage === 0 ? 0 : (stage > 11 ? 3 : 0) + stage % 3;
    const delay = lead ? .24 + stage % 4 * .15 : .9;
    const up = smooth((t - delay) / (stage % 3 === 1 ? .35 : 1.04));
    const height = Math.min(width * (kind < 3 ? .49 : .38), 480 + panic * 120);
    const x = mid + side * ((narrow ? .37 : .27) * width + (1 - up) * 55 + 7 * Math.sin(t * 2));
    const y = (narrow ? 395 : 152) + (1 - up) * 240 + 9 * Math.sin(t * 2 + side);
    drawDead(ctx, kind, x, y, height, -side, t, up * (lead ? .96 : .76) * (1 - lunge * .63));
  }
  if (!stage || stage >= 12) {
    ctx.save();
    ctx.translate(mid, 62);
    ctx.scale(width / 1120, 1.63);
    ctx.translate(-560, 0);
    fire(ctx, t, rise * (stage ? .3 + .7 * panic : .98));
    ctx.restore();
  }
  // As the Countess fades, what stood beside her rushes up to the glass.
  if (lunge) {
    const h = Math.min(width * (visit.monster < 3 ? 1.45 : .98), 640 + 160 * panic) * (.63 + .37 * lunge);
    const y = (narrow ? 220 : 140) - 103 * lunge + 6 * Math.sin(t * 1.7);
    drawDead(ctx, visit.monster, mid + dir * (1 - lunge) * width * .23, y, h, -dir, t, lunge);
  }
  const shade = ctx.createLinearGradient(0, 486, 0, 798);
  shade.addColorStop(0, '#0000');
  shade.addColorStop(.45, '#000b');
  shade.addColorStop(1, '#000');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 486, width, 414);
}

function soundtrack() {
  let forest, effect, timer;
  function silence() {
    clearTimeout(timer);
    effect?.pause();
    forest?.pause();
  }
  function play(visit) {
    clearTimeout(timer);
    effect?.pause();
    if (!forest) {
      forest = new Audio(COUNTESS_AUDIO.forest);
      forest.loop = true;
      forest.preservesPitch = false;
    }
    const intensity = (visit.rage - 20) / 20;
    forest.volume = .65 + intensity * .31;
    forest.playbackRate = .92 - intensity * .17;
    forest.play().catch(() => {});
    // A close breath or knock follows the voice. Leave quiet intervals
    // between encounters, and never let a late cue cross into another one.
    const sound = effect = new Audio(COUNTESS_AUDIO[visit.cue]);
    sound.preservesPitch = false;
    sound.playbackRate = 1 - .22 * intensity;
    sound.volume = visit.cue === 'door' ? .48 : .76;
    const start = () => sound.play().catch(() => {});
    if (visit.rage === 20) start();
    else timer = setTimeout(start, visit.cue === 'door' ? 2340 : 3180);
  }
  return { play, silence };
}

export function installInferno(read, advance, wind) {
  const dialog = document.querySelector('#inferno');
  const relic = dialog.querySelector('.relic');
  const summoner = dialog.querySelector('.summoner');
  const sound = soundtrack();
  let fire, blood, start, frame, last, visit, moving, ctx, glass;
  const labels = { heart: 'Squeeze the heart', skull: 'Wake the skull', key: 'Turn the key', chalice: 'Drink from the cup' };
  const corners = ['37%','62%','43%','57%','34%','66%'];
  function resize() {
    const scale = Math.min(1, 1800 / dialog.clientWidth * dialog.clientHeight / 900);
    for (const target of [ctx, glass]) {
      if (!target) continue;
      const h = target.canvas.height = Math.round(900 * scale);
      target.canvas.width = Math.round(h * dialog.clientWidth / Math.max(1, dialog.clientHeight));
      target.setTransform(h / 900, 0, 0, h / 900, 0, 0);
    }
  }
  function redraw(now) {
    if (!dialog.open || !visit || document.hidden) return;
    if (now - last < 31) return;
    last = now;
    const t = moving ? (now - start) / 1000 : 2.45;
    const width = ctx ? ctx.canvas.width * 900 / ctx.canvas.height : 0;
    if (ctx) paint(ctx, fire, visit, t, width);
    if (glass) {
      glass.clearRect(0, 0, glass.canvas.width * 900 / glass.canvas.height, 900);
      blood(glass, t, visit.rage - 20);
    }
  }
  function tick(now) {
    redraw(now);
    if (moving && dialog.open && now - start < 7200 && !document.hidden)
      frame = requestAnimationFrame(tick);
  }
  function refresh() {
    if (!dialog.open) return;
    resize();
    last = -Infinity;
    redraw(performance.now());
  }
  function freeze() {
    moving = false;
    cancelAnimationFrame(frame);
    refresh();
  }
  // Nothing on the glass, in the dark or in the underlying editor is a
  // target. A native button keeps touch and assistive activation working.
  dialog.setAttribute('closedby', 'none');
  dialog.addEventListener('cancel', event => event.preventDefault());
  relic.addEventListener('click', () => {
    if (dialog.open && visit) advance(visit.relic);
  });
  relic.addEventListener('keydown', e => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  });
  return {
    summoner,
    get active() { return dialog.open; },
    open() {
      prepareInferno();
      dialog.style.setProperty('--relics', 'url("' + relics + '")');
      dialog.showModal();
      wind();
      ctx = dialog.querySelector('.apparitions').getContext('2d');
      glass = dialog.querySelector('.bloodfall').getContext('2d');
      fire = createFire();
      blood = createBloodfall();
      resize();
      window.addEventListener('resize', refresh);
      for (const image of art) if (!image.complete) image.addEventListener('load', refresh, { once: true });
    },
    show(next, animate) {
      cancelAnimationFrame(frame);
      visit = next;
      moving = animate;
      dialog.dataset.level = visit.rage;
      dialog.querySelector('.threat').textContent = visit.curse;
      dialog.querySelector('.whisper').textContent = visit.film.text;
      const label = visit.rage === 40 ? 'Crush the heart' : labels[visit.relic];
      relic.dataset.relic = visit.relic;
      relic.style.left = corners[(visit.rage - 20) % corners.length];
      relic.setAttribute('aria-label', label);
      relic.querySelector('span').textContent = label;
      if (read().buttonSounds) sound.play(visit);
      last = -Infinity;
      start = performance.now();
      tick(start);
    },
    mute: sound.silence,
    freeze,
    visibility() {
      if (document.hidden) {
        sound.silence();
        cancelAnimationFrame(frame);
      } else {
        tick(performance.now());
        if (read().buttonSounds) sound.play(visit);
      }
    },
    close() {
      if (!dialog.open) return;
      cancelAnimationFrame(frame);
      sound.silence();
      window.removeEventListener('resize', refresh);
      for (const image of art) image.removeEventListener('load', refresh);
      dialog.close();
      for (const target of [ctx, glass]) if (target) target.canvas.width = 1;
      visit = fire = blood = undefined;
      delete dialog.dataset.level;
      wind();
    },
  };
}
