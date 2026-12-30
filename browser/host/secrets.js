import { projectFilm, prepareOpenings, cursePortrait } from './film.js';
import { prepareHorns } from './horns.js';
import { prepareInferno, installInferno } from './inferno.js';
import { rupture } from './rupture.js';
import { createCountess, perform, duration } from './countess.js';
import { installPennants } from './pennants.js';
import { encounters } from './encounters.js';
import { playChirp } from './arcade.js';

// A small pixel canvas only lives at the point of impact. The large backdrop
// and the editor never participate in its paint loop.
function burst(scene, bat, moving) {
  const box = scene.getBoundingClientRect();
  const hit = bat.getBoundingClientRect();
  const canvas = document.createElement('canvas');
  canvas.className = 'gore';
  canvas.width = canvas.height = 192;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.left = 100 * (hit.left + hit.width / 2 - box.left) / box.width + '%';
  canvas.style.top = 100 * (hit.top + hit.height / 2 - box.top) / box.height + '%';
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  scene.append(canvas);
  const colours = ['#67031c', '#9c001e', '#e00328', '#ff1436', '#ff5261'];
  const drops = Array.from({ length: 104 }, (_, i) => {
    const a = i * 2.4 + Math.random() * .25;
    const v = 42 + Math.random() ** 2 * 196;
    return {
      vx: Math.cos(a) * v, vy: Math.sin(a) * v * .73 - 47,
      size: i < 16 ? 3 + Math.random() * 4 : 1 + Math.random() * 2,
      life: .42 + Math.random() * .62,
      colour: colours[i % colours.length],
    };
  });
  const start = performance.now();
  let frame, last = -Infinity;
  function paint(now) {
    const t = moving ? (now - start) / 1000 : .18;
    if (t >= 1.05) return canvas.remove();
    if (moving) frame = requestAnimationFrame(paint);
    if (now - last < 28) return;
    last = now;
    ctx.clearRect(0, 0, 192, 192);
    const travel = (1 - Math.exp(-2.2 * t)) / 2.2;
    for (const p of drops) {
      if (t >= p.life) continue;
      const x = 96 + p.vx * travel;
      const y = 77 + p.vy * travel + 129 * t * t;
      const size = Math.max(1, Math.round(p.size * (1 - (t / p.life) ** 2)));
      // Short bright streaks break into separate falling drops.
      const trail = Math.max(0, .068 - t * .18);
      const dx = trail * p.vx, dy = trail * (p.vy + 258 * t);
      ctx.globalAlpha = Math.min(1, (p.life - t) * 5);
      ctx.fillStyle = p.colour;
      for (let k = 0; k < 6; k++) {
        const d = Math.max(1, size - (k >> 1));
        ctx.fillRect(Math.round(x - dx * k / 5), Math.round(y - dy * k / 5), d, d);
        if (!trail) break;
      }
      if (size >= 3) {
        ctx.fillStyle = '#ff8590';
        ctx.fillRect(Math.round(x) + 1, Math.round(y), size >> 1, 1);
      }
    }
  }
  paint(start);
  return () => {
    cancelAnimationFrame(frame);
    canvas.remove();
  };
}

// The five colour grades and impact sounds saturate before the horns emerge.
const stage = rage => Math.min(5, Math.ceil(rage / 2));

export function installSecrets(scene, read) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const strikes = new Map();
  const caption = scene.querySelector('.taunt');
  const pennants = installPennants(scene);
  let story = encounters();
  let film, projection;
  const ritual = installInferno(read, advance, wind);
  let stageRoot = scene;
  let portrait, voice, fade, stopBurst, curseTimer;
  const castle = scene.querySelector('.castle-hit');
  function cue(id, level) {
    stageRoot.dataset.cue = id;
    if (level >= 19) prepareInferno();
    if (level) {
      stageRoot.dataset.rage = level;
      stageRoot.dataset.stage = stage(level);
    }
    if (!ritual.active) castle.setAttribute('aria-label', 'Interrupt the Countess');
  }
  function finish() {
    // The haunt outlives the voice. Only a relic can advance or end it.
    if (!ritual.active) story('finish');
    dismiss();
  }
  function interrupt(moving, sound) {
    const visit = story('interrupt');
    dismiss();
    clearBurst();
    if (visit.relic) {
      ritual.open();
      return descend(visit);
    }
    stopBurst = rupture(scene, moving, sound, stage(visit.rage));
    caption.classList.add('curse');
    caption.textContent = visit.curse;
    curseTimer = setTimeout(clearBurst, 3200);
  }
  function advance(relic) {
    const visit = story(relic);
    dismiss();
    if (!visit.relic) {
      ritual.close();
      castle.focus({ preventScroll: true });
      return;
    }
    descend(visit);
  }
  function descend(visit) {
    const prefs = read();
    const moving = prefs.motion && !reduce.matches;
    ritual.show(visit, moving);
    present(visit, prefs.buttonSounds, moving);
  }
  let tracks = [];
  function stopExpression() {
    for (const track of tracks) track.cancel();
    tracks = [];
  }
  function dismiss() {
    if (film) {
      // Detach first. A rejected play() from the previous click must never
      // start audio over a new visit or after a file has been opened.
      const old = film;
      film = undefined;
      projection?.stop();
      projection = undefined;
      old.onended = old.onerror = null;
      old.pause();
      old.removeAttribute('src');
      old.load();
      old.remove();
    }
    stopExpression();
    clearTimeout(fade);
    portrait?.remove();
    delete stageRoot.dataset.cue;
    delete stageRoot.dataset.rage;
    delete stageRoot.dataset.stage;
    stageRoot = scene;
    castle.setAttribute('aria-label', 'Haunted castle');
    caption.textContent = '';
    voice?.pause();
  }
  function embedded({ portrait: { id, text }, rage }, sound, moving) {
    cue(id, rage);
    portrait ??= createCountess();
    const length = rage ? 4000 : duration;
    portrait.style.setProperty('--apparition-duration', length + 'ms');
    cursePortrait(portrait, stage(rage), rage);
    stageRoot.append(portrait);
    if (!ritual.active) caption.textContent = text;
    if (moving) tracks = perform(portrait, id, length);
    fade = setTimeout(finish, length);
    if (sound) {
      voice ??= new Audio();
      voice.src = COUNTESS_AUDIO[id];
      // The silent version shares the same timings and remains interruptible.
      const current = tracks;
      voice.play().then(() => {
        if (tracks !== current) return;
        for (const track of current) track.currentTime = voice.currentTime * 1000;
      }).catch(() => {});
    }
  }
  function summon(sound, moving) {
    clearBurst();
    present(story('summon'), sound, moving);
  }
  function present(visit, sound, moving) {
    stageRoot = ritual.active ? ritual.summoner : scene;
    if (!COUNTESS_FILMS || !moving || !navigator.onLine || location.protocol === 'file:') {
      return embedded(visit, sound, moving);
    }
    const video = document.createElement('video');
    if (!video.canPlayType('video/mp4; codecs="avc1.64001f, mp4a.40.2"')) {
      return embedded(visit, sound, moving);
    }
    film = video;
    cue(visit.film.id, visit.rage);
    video.className = 'film-source';
    video.setAttribute('aria-hidden', 'true');
    video.playsInline = true;
    video.disablePictureInPicture = true;
    video.muted = !sound;
    // A failed download is still the same encounter. Late media events from
    // an interrupted clip must never resurrect it or cool the next visit.
    const recover = () => {
      if (film !== video) return;
      dismiss();
      stageRoot = ritual.active ? ritual.summoner : scene;
      const prefs = read();
      embedded(visit, prefs.buttonSounds, prefs.motion && !reduce.matches);
    };
    projection = projectFilm(video, stageRoot, recover);
    if (!projection) return recover();
    video.onerror = recover;
    video.onended = () => { if (film === video) finish(); };
    video.src = visit.film.id === 'laugh' ? COUNTESS_LAUGH : visit.film.id + '.rgba.mp4';
    stageRoot.append(video);
    fade = setTimeout(recover, visit.rage ? 750 : 1500);
    video.play().then(() => {
      if (film !== video) return;
      clearTimeout(fade);
      if (!ritual.active) caption.textContent = visit.film.text;
      projection.start();
    }).catch(recover);
  }
  function clearBurst() {
    clearTimeout(curseTimer);
    if (caption.classList.contains('curse')) {
      caption.classList.remove('curse');
      caption.textContent = '';
    }
    stopBurst?.();
    stopBurst = undefined;
  }
  function clear() {
    dismiss();
    clearBurst();
    ritual.close();
    story = encounters();
    for (const restore of strikes.values()) restore();
  }
  function wind() {
    const prefs = read();
    const active = prefs.colour === 'blood dracula' && prefs.motion && !reduce.matches &&
      !document.hidden && scene.getClientRects().length > 0;
    if (prefs.colour === 'blood dracula' && scene.getClientRects().length) prepareHorns();
    if (active && COUNTESS_FILMS) prepareOpenings();
    pennants(active && !ritual.active);
  }
  // The welcome screen also changes size when switching focus mode or
  // dragging the terminal divider. The hidden castle must never repaint.
  new ResizeObserver(wind).observe(scene);
  function settings() {
    wind();
    const prefs = read();
    if (prefs.colour !== 'blood dracula') clear();
    if (!prefs.buttonSounds) {
      voice?.pause();
      ritual.mute();
    }
    if (!prefs.motion || !prefs.buttonSounds) clearBurst();
    if (film) {
      film.muted = !prefs.buttonSounds;
      if (!prefs.motion) dismiss();
    }
    if (!prefs.motion) {
      stopExpression();
      ritual.freeze();
    }
  }
  castle.addEventListener('keydown', event => {
    if (event.repeat && event.key === 'Enter') event.preventDefault();
  });
  scene.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    const prefs = read();
    if (ritual.active || !button || prefs.colour !== 'blood dracula' || document.hidden || !scene.getClientRects().length) return;
    const moving = prefs.motion && !reduce.matches;
    if (button.matches('.bat')) {
      if (strikes.has(button)) return;
      story('bat');
      const dispose = burst(scene, button, moving);
      button.classList.add('struck');
      const timer = setTimeout(restore, moving ? 2800 : 850);
      function restore() {
        clearTimeout(timer);
        button.classList.remove('struck');
        dispose();
        strikes.delete(button);
      }
      strikes.set(button, restore);
      if (prefs.buttonSounds) playChirp();
    } else if (button.matches('.castle-hit')) {
      if (scene.dataset.cue) interrupt(moving, prefs.buttonSounds);
      else summon(prefs.buttonSounds, moving);
    }
  });
  reduce.addEventListener('change', () => {
    if (ritual.active) {
      dismiss();
      if (reduce.matches) ritual.freeze();
    } else clear();
    wind();
  });
  document.addEventListener('visibilitychange', () => {
    if (ritual.active) {
      if (document.hidden) dismiss();
      ritual.visibility();
    } else if (document.hidden) clear();
    wind();
  });
  window.addEventListener('pagehide', () => { clear(); pennants(false); });
  window.addEventListener('pageshow', wind);
  return { clear, settings };
}
