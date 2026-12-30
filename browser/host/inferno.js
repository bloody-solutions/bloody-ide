import wood from './night-wood.webp';
import dress from './night-dress.webp';
import watch from './night-watch.webp';
import grab from './night-grab.webp';
import face from './night-face.webp';
import eye from './night-eye.webp';
import bark from './night-bark.webp';

const { sin, cos, min, max, abs } = Math;
const clamp = x => max(0, min(1, x));
function ease(x) {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
}

let plates;
export function prepareInferno() {
  plates ??= [wood, dress, watch, grab, face, bark, eye].map(src => {
    const img = new Image();
    img.src = src;
    img.decode().catch(() => {});
    return img;
  });
  return plates;
}

// The trail, trees and drifting motes share a camera. Distances are in metres.
// The nearer trunks cross the beam before the figure behind them comes into view.
function trail(ctx, scene, u, t, aspect) {
  const [woods, woman, , , , tree] = plates;
  const running = scene === 'run';
  const turn = scene === 'turn';
  const near = scene === 'near';
  const rush = scene === 'rush';
  const seeking = scene === 'search' || scene === 'far';
  const steps = running ? 5.55 * (t - 17.4) + .64 * (t - 17.4) ** 2 : t * 9.8;
  const pace = running ? 1 : rush ? .65 : .11;
  const travelled = running ? (u * .6 + .4 * u ** 2) * 10 : rush ? ease(u * 1.18) * 3.2 : near ? u * .36 : 0;
  const yaw = seeking ? -.36 * (1 - ease((t - 3.9) / 1.7)) + .07 * ease((t - 6) / 1.2)
    : turn ? .7 * ease(u * 1.6) - .25 : near ? .31 * (1 - ease(u * 1.9)) : 0;
  const x = .088 * sin(steps) * pace + .032 * sin(t * 4);
  const y = 1.51 + .045 * pace * cos(steps * 2) + .012 * sin(t * 3);
  const focal = .96 * (1 + (near ? .16 * u : running ? .25 * u : 0));
  const horizon = .41 + .04 * pace * sin(steps * 2) + .016 * sin(t * 3);
  const roll = .015 * sin(t * 3.4) + .065 * pace * sin(steps)
    + (turn ? -.12 * sin(u * Math.PI) : rush ? .23 * u * u : 0);
  const pan = yaw * min(1, aspect) + .03 * sin(t * 2.4) + .06 * pace * sin(steps + .5);
  ctx.save();
  ctx.translate(-pan, horizon - .5);
  ctx.rotate(roll);
  if (woods.naturalWidth) {
    const h = max(1.43, aspect * .78) + (turn ? .4 : 0) + travelled * .035;
    const w = h * woods.naturalWidth / woods.naturalHeight;
    ctx.drawImage(woods, -.5 * w - x / 35, -.435 * h, w, h);
  }
  // With the torch off she changes distance. When it returns her feet
  // stay planted on the trail, even as the operator backs away.
  if (!turn && woman.naturalWidth) {
    const distance = (seeking ? 10.4 : running ? 14.6 : near ? 4.65 : 3.95) - travelled;
    const k = focal / distance;
    const dh = 1.94 * k, dw = dh * woman.naturalWidth / woman.naturalHeight;
    const px = ((seeking ? .45 : near ? -.35 : .08) - x) * k;
    const py = y * k;
    ctx.save();
    ctx.translate(px, py - dh * .009);
    ctx.scale(1, .13);
    const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, dw);
    pool.addColorStop(0, '#000');
    pool.addColorStop(1, '#0000');
    ctx.fillStyle = pool;
    ctx.fillRect(-dw,-dw,dw*2,dw*2);
    ctx.restore();
    ctx.drawImage(woman, px - dw / 2, py - dh, dw, dh);
  }
  if (tree.naturalWidth) {
    for (let i = running ? 8 : 1; i >= 0; --i) {
      const z = (running ? 1.4 + i * 1.63 : 1.82 + i * .73) - travelled;
      if (z < .28) continue;
      const side = i % 2 ? 1 : -1;
      const px = (side * (running ? 1.24 + .37 * sin(i * 3) : (i ? 1.36 : .84)) - x) * focal / z;
      const width = (.94 + .24 * sin(9 * i)) * focal / z;
      if (abs(px - pan) > aspect / 2 + width) continue;
      ctx.save();
      ctx.translate(px, 0);
      ctx.scale(-side, 1);
      ctx.rotate(.033 * sin(i + 1));
      // Crop to the illuminated edge just as the lens passes the trunk.
      const th = max(1.75, width * 2.2);
      ctx.drawImage(tree, -.33 * width, -.46 * th, width, th);
      ctx.restore();
    }
  }
  for (let i = 1; i <= 105; i++) {
    const z = (19 + (i * 3.8197 % 6) - travelled - t * .056) % 6;
    if (z < .12) continue;
    const k = focal / z;
    const dx = (2 * sin(113 * i) + .16 * sin(t + i) - x) * k;
    const dy = (1.3 * cos(31 * i) - .19 * sin(t * .7 + i) + y - 1.46) * k;
    const r = min(.005, .002 * k);
    ctx.fillStyle = 'rgba(217,227,211,' + (.09 + .24 * abs(cos(i * 6.1))) + ')';
    ctx.beginPath();
    ctx.arc(dx, dy, r, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.restore();
}

function closeUp(ctx, scene, u, t, aspect) {
  const quiet = scene === 'watch' || scene === 'breath';
  const reach = scene === 'grab';
  const breath = scene === 'breath';
  const plate = plates[breath ? 6 : quiet ? 2 : reach ? 3 : 4];
  if (!plate.naturalWidth) return;
  const scream = scene === 'scream';
  const strike = scene === 'strike';
  const force = quiet ? .08 : scream ? .42 : 1;
  const h = breath ? 1 + .26 * u + .08 * ease((u - .61) * 14) : quiet ? 1.12 + .22 * ease(u)
    : reach ? 1.05 / (1 - .57 * u) : strike ? 1.03 + .46 * ease(u)
    : 1.49 - .34 * sin(u * Math.PI) + u ** 4 * .54;
  const w = h * plate.naturalWidth / plate.naturalHeight;
  const x = quiet ? (breath ? .515 : .447) : reach ? .535 : .51;
  const y = quiet ? (breath ? .468 : .438) : reach ? .303 : strike ? .33 + .07 * u : .4 + u * .126;
  ctx.save();
  ctx.translate((sin(15*t) + .59 * sin(29*t)) * .041 * force,
    cos(23*t) * force * .032 + sin(3*t) * .009);
  ctx.rotate((quiet ? -.03 : -.08) + .056 * sin(21*t) * force
    + (reach ? u * u * .28 : strike ? -.41 * (1 - ease(u)) : 0));
  ctx.drawImage(plate, -w * x, -h * y, w, h);
  // The torch catches floating hairs between the eye and the lens.
  if (breath || scream || strike) {
    ctx.strokeStyle = '#010101b8';
    for (let i = 0; i < 13; i++) {
      const side = i % 2 ? 1 : -1;
      const root = side * (.18 + .12 * sin(i * 43.8));
      const bend = .054 * sin(5 * t + i) + .11 * sin(3 * t + side);
      ctx.lineWidth = .00055 + .0013 * (i % 3);
      ctx.beginPath();
      ctx.moveTo(root, -.65);
      ctx.bezierCurveTo(root + bend, -.21, 1.54 * root - bend, .2, 1.93 * root + bend, .7);
      ctx.stroke();
    }
  }
  // Fade the top and bottom of the negative into the lens falloff.
  for (const sign of [-1, 1]) {
    const edge = ctx.createLinearGradient(0, 0, 0, sign * h * (sign < 0 ? y : 1-y));
    edge.addColorStop(0, '#0000');
    edge.addColorStop(.68, '#0000');
    edge.addColorStop(1, '#000');
    ctx.fillStyle = edge;
    ctx.fillRect(-aspect, min(0, sign), aspect * 2, 1);
  }
  ctx.restore();
}

function beam(ctx, scene, u, t, aspect) {
  const travel = min(1, aspect);
  let x = travel * (.023 * sin(t * 4) + .011 * cos(t * 7.4));
  let y = .023 * cos(t * 5), radius = .6, exposure = .93;
  switch (scene) {
    case 'search':
      x += travel * (.16 - u * .3);
      y += .35 * (1 - u);
      exposure = ease(u * 3) * .8;
      break;
    case 'far':
      x -= travel * .14 * (1 - ease(u * 3));
      exposure = (.8 + .17 * u) * (1 - ease((u - .88) * 9));
      radius = .46;
      break;
    case 'turn':
      x += travel * (.33 - .71 * ease(u * 1.55));
      exposure = .8 * (1 - ease((u - .6) * 2.5));
      break;
    case 'near':
      exposure = ease(u * 4) * .96;
      y += .31 * (1 - ease(u * 1.6)) - .05;
      x -= travel * .1;
      break;
    case 'run':
      x += travel * (.13 * sin((t - 17.4) * (5.55 + .64 * (t - 17.4))) + .08 * sin(t * 5));
      y += .1 + .15 * sin(t * 19.6 + .4);
      radius = .49;
      exposure = .78 + .09 * cos(8 * t);
      break;
    case 'watch':
      x += travel * (.48 - .53 * ease(u * 1.28));
      y += .34 - .4 * ease(u * 1.74);
      radius = .56;
      exposure = ease(u * 3.4);
      break;
    case 'breath':
      radius = .58;
      exposure = .76 * ease(u * 2) * (1 - ease((u - .83) * 7));
      break;
    case 'strike':
      radius = .8;
      exposure = 1 - .22 * u;
      break;
    case 'scream':
      radius = .84;
      exposure = 1 - ease((u - .65) * 3.3);
      break;
    default:
      radius = .85;
      exposure = 1;
  }
  const lens = ctx.createRadialGradient(x, y, 0, x, y, radius);
  for (const [stop, light] of [[0, 1], [.28, .93], [.56, .57], [.8, .14], [1, 0]]) {
    lens.addColorStop(stop, 'rgba(0,0,0,' + (1 - light * clamp(exposure)) + ')');
  }
  ctx.fillStyle = lens;
  ctx.fillRect(-aspect / 2, -.5, aspect, 1);
}

// A small moving grain tile avoids a full-canvas pixel readback per frame.
function negative() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 192;
  const ctx = tile.getContext('2d');
  if (!ctx) return;
  const data = ctx.createImageData(192, 192);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = Math.random() ** 2 * 255;
    data.data.set([v, v, v, 255], i);
  }
  ctx.putImageData(data, 0, 0);
  return ctx.createPattern(tile, 'repeat');
}

export function printFilm(ctx, shots, reverse) {
  const grain = negative();
  let last;
  return (ms, force = false) => {
    const index = shots.findIndex(shot => ms < shot.until);
    if (index < 0) return;
    const { scene, until } = shots[index];
    if (scene === 'black' && last === scene && !force) return;
    last = scene;
    const start = index ? shots[index - 1].until : 0;
    const u = (ms - start) / (until - start);
    const { width, height } = ctx.canvas;
    const aspect = width / height;
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, width, height);
    if (scene === 'black') return;
    const t = ms / 1000;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(reverse ? -height : height, height);
    if (['watch', 'breath', 'grab', 'strike', 'scream'].includes(scene)) {
      closeUp(ctx, scene, u, t, aspect);
    } else {
      trail(ctx, scene, u, t, aspect);
    }
    beam(ctx, scene, u, t, aspect);
    // Condensation fogs the glass with each exhalation.
    if (scene === 'breath') {
      const mist = ctx.createRadialGradient(.1 * cos(t * 3), .16, 0, 0, .13, .52);
      const density = .13 * (1 - ease((u - .75) * 4)) * (1 - cos(u * 4 * Math.PI)) / 2;
      mist.addColorStop(0, 'rgba(152,176,168,' + density + ')');
      mist.addColorStop(1, '#0000');
      ctx.fillStyle = mist;
      ctx.fillRect(-aspect / 2, -.5, aspect, 1);
    }
    ctx.restore();
    if (grain) {
      ctx.save();
      ctx.translate(-(ms * 83 % 192), -(ms * 71 % 192));
      ctx.globalAlpha = .044;
      ctx.fillStyle = grain;
      ctx.fillRect(0, 0, width + 192, height + 192);
      ctx.restore();
    }
  };
}

export function installInferno(onEnd) {
  const dialog = document.querySelector('#inferno');
  const canvas = dialog.querySelector('canvas');
  dialog.setAttribute('closedby', 'none');
  dialog.addEventListener('cancel', event => event.preventDefault());
  dialog.addEventListener('contextmenu', event => event.preventDefault());
  let paint, master, frame, timeout, origin, pausedAt, lastFrame, duration, still;

  function mute() {
    master?.pause();
    master = undefined;
  }
  function stop() {
    clearTimeout(timeout);
    cancelAnimationFrame(frame);
    master?.pause();
  }
  function close() {
    if (!dialog.open) return;
    stop();
    mute();
    window.removeEventListener('resize', resize);
    for (const image of plates) image.removeEventListener('load', resize);
    dialog.close();
    canvas.width = canvas.height = 1;
    paint = undefined;
  }
  function finish() {
    if (!dialog.open) return;
    close();
    onEnd();
  }
  function draw(now, force) {
    // Honour the audio clock while it is healthy. A blocked or stalled
    // decoder cannot leave the editor stuck on a black screen.
    const ms = now - origin;
    const audio = master?.currentTime * 1000;
    paint?.(still ? 12700 : abs(audio - ms) < 350 ? audio : ms, force);
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = dialog;
    if (!w || !h) return;
    const k = min(devicePixelRatio, 1600 / w, 1280 / h);
    canvas.width = max(1, Math.round(w * k));
    canvas.height = max(1, Math.round(h * k));
    draw(performance.now(), true);
  }
  function tick(now) {
    if (now - origin >= duration) return finish();
    if (now - lastFrame >= 31) {
      draw(now, false);
      lastFrame = now;
    }
    frame = requestAnimationFrame(tick);
  }
  function resume(offset) {
    origin = performance.now() - offset;
    lastFrame = -Infinity;
    pausedAt = null;
    timeout = setTimeout(finish, max(0, duration - offset));
    if (master) master.play().catch(() => {});
    if (still) draw(origin, true);
    else tick(performance.now());
  }
  return {
    get active() { return dialog.open; },
    open(shots, moving, sound) {
      prepareInferno();
      still = !moving;
      duration = still ? 3200 : shots.at(-1).until;
      dialog.showModal();
      origin = performance.now();
      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx) paint = printFilm(ctx, shots, Math.random() < .5);
      resize();
      window.addEventListener('resize', resize);
      for (const image of plates) if (!image.complete) image.addEventListener('load', resize, { once: true });
      if (sound) master = new Audio(COUNTESS_AUDIO.night);
      resume(0);
    },
    visibility() {
      if (document.hidden && pausedAt == null) {
        pausedAt = performance.now() - origin;
        stop();
      } else if (!document.hidden && pausedAt != null) {
        resume(pausedAt);
      }
    },
    freeze() {
      if (!dialog.open || still) return;
      stop();
      mute();
      still = true;
      duration = 3200;
      if (document.hidden) pausedAt = 0;
      else resume(0);
    },
    mute,
    close,
  };
}
