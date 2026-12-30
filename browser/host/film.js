import laugh from './entry/laugh.webp';
import left from './entry/wrath-manners.webp';
import centre from './entry/wrath-dress.webp';
import right from './entry/wrath-finger.webp';
import { drawHorns } from './horns.js';
import { drawIncisors, speechTeeth } from './fangs.js';

// Eight transparent frames per head angle. Decode them when the castle appears.
// No network request or film decoder runs before a click.
const poses = [
  [laugh, 'laugh bug clusterfuck last-bite missed once signature wrath-carpet wrath-grave'],
  [left, 'bats bell blood-bag breathing gate hungry hunter miss name pulse stain tests type walls wrath-curse wrath-manners wrath-silence wrath-teeth'],
  [right, 'beating called closer dare favourite hands-off inside loop prick pup running save scent shadow something start stay visitor warm wrath-finger wrath-inside-out wrath-knock wrath-last-word'],
  [centre, 'brave breakpoint code little-shit mirrors mouth raised run sleep taste typing waiting wrath-dress wrath-hearse'],
];
const openings = new Map();
export function prepareOpenings() {
  if (openings.size) return;
  for (const [src, names] of poses) {
    const image = new Image();
    image.src = src;
    image.decode().catch(() => {});
    for (const name of names.split(' ')) openings.set(name, image);
  }
}

// Build the skin markings once per appearance, in eye-relative coordinates.
// The same branches reach further up the temples on each interruption.
function blight(level, still) {
  const layer = document.createElement('canvas');
  layer.className = 'blight';
  layer.width = layer.height = 480;
  const ctx = layer.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(3, 0, 0, 3, 240, 240);
  ctx.lineJoin = ctx.lineCap = 'round';
  const hue = [0, 351, 330, 300, 281, 266][level];
  const glow = (x, y, w, h, light, opacity) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(w, h);
    const ring = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    ring.addColorStop(0, `hsla(${hue}, 100%, ${light}%, ${opacity})`);
    ring.addColorStop(.4, `hsla(${hue}, 100%, ${light}%, ${opacity * .45})`);
    ring.addColorStop(1, `hsla(${hue}, 100%, ${light}%, 0)`);
    ctx.fillStyle = ring;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  };
  let seed;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function vein(x, y, angle, length, size) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    const forks = [];
    for (let i = 0; i < length; i++) {
      const step = angle + (rand() - .5) * 1.65;
      x += Math.cos(step) * 1.7;
      y += Math.sin(step) * 1.7;
      ctx.lineTo(x, y);
      if (size > .55 && i > 2 && rand() < .18)
        forks.push([x, y, angle + (rand() - .5) * 2.7, 3 + rand() * 6, size * .47]);
    }
    ctx.lineWidth = size * 3;
    ctx.strokeStyle = `hsla(${hue}, 85%, 15%, .14)`;
    ctx.stroke();
    ctx.lineWidth = size;
    ctx.strokeStyle = '#10051697';
    ctx.stroke();
    for (const fork of forks) vein(...fork);
  }
  for (const sign of [-1, 1]) {
    const x = 33 * sign;
    if (level > 1) {
      for (let i = 0; i < level * 2; i++) {
        seed = 116 + 937 * i + sign * 7851;
        const offset = (rand() - .4) * 28;
        const length = (3 + level * 4) * (.5 + rand() * .65);
        const angle = (i < 6 ? 1 : -1) * (Math.PI / 2 - sign * (offset / 27 + .17));
        vein(x + sign * offset, i < 6 ? 7 : -7, angle, length, .4 + rand() * .65);
      }
    }
    glow(x, 0, 13 + 3 * level, 8 + 1.4 * level, 45, .22 + level * .052);
    if (level >= 3) {
      glow(x, 0, 42, 34, 29, (level - 2) * .075);
      glow(x, 0, 22, 3, 64, (level - 2) * .10);
    }
    if (still) {
      glow(x, 0, 6, 3.8, 59, .98);
      glow(x, 0, 2.4, 2.2, 94, .93);
    }
  }
  return layer;
}

const transformation = rage => Math.max(0, (rage - 10) / 10);

export function cursePortrait(portrait, level, rage) {
  portrait.querySelector('.blight')?.remove();
  portrait.querySelector('.crown')?.remove();
  const mouth = portrait.querySelector('.countess-mouth');
  mouth.firstElementChild?.remove();
  if (!level) return;
  const layer = blight(level, true);
  if (layer) portrait.append(layer);
  const progress = transformation(rage);
  if (!progress) return;
  const crown = document.createElement('canvas');
  crown.className = 'crown';
  crown.width = 392;
  crown.height = 326;
  const ctx = crown.getContext('2d');
  if (ctx) {
    ctx.translate(196, 180);
    drawHorns(ctx, progress);
    portrait.append(crown);
  }
  const enamel = speechTeeth(progress);
  if (enamel) {
    const teeth = document.createElement('span');
    teeth.style.backgroundImage = 'url(' + enamel + ')';
    mouth.append(teeth);
  }
}

// Use the original crimson irises as motion landmarks. Recolour the irises
// themselves so their pupils, highlights and eyelids keep the filmed motion.
function iris(pixels, width, left, level) {
  let x = 0, y = 0, sum = 0;
  for (let j = 154; j < 209; j++) {
    let p = (j * width + left) * 4;
    for (let i = left; i < left + 61; i++, p += 4) {
      const red = pixels[p] - Math.max(pixels[p + 1], pixels[p + 2]);
      if (red <= 30) continue;
      if (red > 112) {
        const mass = red - 112;
        x += i * mass;
        y += j * mass;
        sum += mass;
      }
      const fire = (red - 30) * level * .21;
      pixels[p] -= fire * .18;
      pixels[p + 1] += fire * .39;
      pixels[p + 2] += fire * 1.25;
    }
  }
  return sum > 250 ? [x / sum, y / sum] : null;
}

// One H.264 stream keeps colour, coverage and sound on the same clock, even
// when a decoder skips frames. Only the transparent canvas is visible.
export function projectFilm(video, scene, recover) {
  const width = 392, height = 326;
  prepareOpenings();
  const poster = openings.get(scene.dataset.cue) ?? openings.get('laugh');

  const scan = document.createElement('canvas');
  scan.width = width;
  scan.height = height * 2;
  const source = scan.getContext('2d', { willReadFrequently: true });
  const canvas = document.createElement('canvas');
  canvas.className = 'entrance';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = width;
  canvas.height = height;
  const target = canvas.getContext('2d');
  if (!source || !target) return;
  const level = Number(scene.dataset.stage || 0);
  const progress = transformation(Number(scene.dataset.rage || 0));
  const layer = level && blight(level, false);

  const byFrame = typeof video.requestVideoFrameCallback === 'function';
  let handle, last = -1, closed = false, pose, entering = true;
  function render(frame) {
    const pixels = frame.data;
    const offset = width * height * 4;
    const left = layer && iris(pixels, width, 134, level);
    const right = layer && iris(pixels, width, 202, level);
    if (level > 2) {
      // Cool her skin without shifting the hue of the blood or moon.
      const cold = (level - 2) * .05;
      for (let i = 0; i < offset; i += 4) {
        if (!pixels[i + 3]) continue;
        const value = pixels[i + 1] * cold;
        pixels[i] -= value * .6;
        pixels[i + 1] -= value;
        pixels[i + 2] += value;
      }
    }
    target.putImageData(frame, 0, 0, 0, 0, width, height);
    if (left && right) {
      const dx = (right[0] - left[0]) / 66, dy = (right[1] - left[1]) / 66;
      if (dx > .84 && dx < 1.17 && Math.abs(dy) < .24)
        pose = [dx, dy, -dy, dx, (right[0] + left[0]) / 2, (right[1] + left[1]) / 2];
    }
    // Hold the most recent pose through a blink. Source-atop preserves
    // every alpha value, including the entrance and exit.
    if (pose) {
      target.save();
      target.globalCompositeOperation = 'source-atop';
      target.setTransform(...pose);
      target.imageSmoothingQuality = 'medium';
      target.drawImage(layer, -80, -80, 160, 160);
      if (progress) {
        drawIncisors(target, progress, pixels);
        target.globalCompositeOperation = 'source-over';
        target.globalAlpha = pixels[(180 * width + 198) * 4 + 3] / 255;
        drawHorns(target, progress);
      }
      target.restore();
    }
  }
  let openingFrame, opening, handover, previous = -1;
  const start = performance.now();
  function showOpening(now) {
    if (closed || !entering) return;
    openingFrame = requestAnimationFrame(showOpening);
    if (!poster.naturalWidth) return;
    // Keep moving even when the network is stalled. Walk the strip in
    // reverse on the return trip to avoid a hard cut at the loop point.
    const index = Math.abs(7 - Math.floor(Math.max(0, now - start) / 56) % 14);
    if (previous === index) return;
    previous = index;
    const w = poster.naturalWidth / 4, h = poster.naturalHeight / 2;
    source.clearRect(0, 0, width, height);
    source.drawImage(poster, index % 4 * w, Math.floor(index / 4) * h, w, h, 0, 0, width, height);
    const frame = source.getImageData(0, 0, width, height);
    // Keep an ungraded pose so skin, teeth and horns are applied only once.
    opening = frame.data.slice();
    render(frame);
  }
  function schedule() {
    handle = byFrame ? video.requestVideoFrameCallback(paint) : requestAnimationFrame(paint);
  }
  function paint() {
    if (closed) return;
    try {
      if (video.readyState >= 2 && (byFrame || last !== video.currentTime)) {
        last = video.currentTime;
        source.drawImage(video, 0, 0);
        const frame = source.getImageData(0, 0, width, height * 2);
        const pixels = frame.data;
        // Top half is straight RGB, bottom half is a greyscale matte.
        // Discard compression noise at both ends of the alpha range.
        const offset = width * height * 4;
        for (let i = 0; i < offset; i += 4) {
          const a = pixels[i + offset + 1];
          pixels[i + 3] = a <= 8 ? 0 : a >= 247 ? 255 : a;
        }
        // The films start transparent. Hand over only once the face is
        // opaque. Fading the canvas also covers clips with a short tail.
        if (entering && pixels[(180 * width + 198) * 4 + 3] === 255) {
          entering = false;
          handover = last;
          cancelAnimationFrame(openingFrame);
        }
        if (!entering) {
          // Blend in premultiplied colour for three frames. The sky around
          // her hair stays transparent even when the head angles differ.
          const mix = (last - handover) / .1;
          if (opening && mix < 1) {
            for (let i = 0; i < offset; i += 4) {
              const a = opening[i + 3] * (1 - mix);
              const b = pixels[i + 3] * mix;
              pixels[i + 3] = a + b;
              if (!pixels[i + 3]) continue;
              for (let j = i; j < i + 3; j++) pixels[j] = (opening[j] * a + pixels[j] * b) / (a + b);
            }
          } else opening = null;
          const remaining = video.duration - last;
          if (remaining < .45) canvas.style.opacity = Math.max(0, remaining / .45);
          render(frame);
        }
      }
      schedule();
    } catch {
      recover();
    }
  }

  scene.append(canvas);
  showOpening(start);
  return {
    start() {
      if (video.videoWidth !== width || video.videoHeight !== height * 2) return recover();
      canvas.className = 'encounter';
      paint();
    },
    stop() {
      closed = true;
      cancelAnimationFrame(openingFrame);
      if (handle != null) {
        if (byFrame) video.cancelVideoFrameCallback(handle);
        else cancelAnimationFrame(handle);
      }
      canvas.remove();
    },
  };
}
