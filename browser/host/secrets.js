import { projectFilm } from './film.js';
import { createCountess, perform, duration } from './countess.js';
import { installPennants } from './pennants.js';
import { encounters } from './encounters.js';
import { playChirp } from './arcade.js';

const lines = {
  laugh: '',
  visitor: 'Back so soon, little mortal?',
  code: 'Your code runs... but can you?',
  bats: 'Those bats were mine!',
};
const sequence = ['laugh', 'visitor', 'code'];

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

export function installSecrets(scene, read) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const strikes = new Map();
  const caption = scene.querySelector('.taunt');
  const pennants = installPennants(scene);
  let next = encounters();
  let film, stopFilm;
  let portrait, voice, fade, visits = 0, provoked = false;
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
      stopFilm?.();
      stopFilm = undefined;
      old.onended = old.onerror = null;
      old.pause();
      old.removeAttribute('src');
      old.load();
      old.remove();
    }
    stopExpression();
    clearTimeout(fade);
    portrait?.remove();
    delete scene.dataset.cue;
    caption.textContent = '';
    voice?.pause();
  }
  function embedded(cue, sound, moving) {
    scene.dataset.cue = cue;
    portrait ??= createCountess();
    scene.append(portrait);
    caption.textContent = lines[cue];
    if (moving) tracks = perform(portrait, cue);
    fade = setTimeout(dismiss, duration);
    if (sound) {
      voice ??= new Audio();
      voice.src = COUNTESS_AUDIO[cue];
      // Start immediately even if audio is muted or blocked. On slow
      // decoders align the two expression tracks once playback begins.
      const current = tracks;
      voice.play().then(() => {
        if (tracks !== current) return;
        for (const track of current) track.currentTime = voice.currentTime * 1000;
      }).catch(() => {});
    }
  }
  function summon(sound, moving) {
    dismiss();
    const angry = visits > 0 && provoked;
    const fallback = angry ? 'bats' : sequence[visits++ % sequence.length];
    const [id, text] = next(angry);
    if (angry) provoked = false;
    if (!COUNTESS_FILMS || !moving || !navigator.onLine || location.protocol === 'file:') {
      return embedded(fallback, sound, moving);
    }

    // One same-origin request per encounter. Use the embedded portrait
    // if the clip cannot load, decode or play on this device.
    const video = document.createElement('video');
    if (!video.canPlayType('video/mp4; codecs="avc1.64001f, mp4a.40.2"')) {
      return embedded(fallback, sound, moving);
    }
    film = video;
    scene.dataset.cue = id;
    video.className = 'film-source';
    video.setAttribute('aria-hidden', 'true');
    video.playsInline = true;
    video.disablePictureInPicture = true;
    video.muted = !sound;
    const recover = () => {
      if (film !== video) return;
      dismiss();
      const prefs = read();
      embedded(fallback, prefs.buttonSounds, prefs.motion && !reduce.matches);
    };
    video.onerror = recover;
    video.onended = dismiss;
    video.src = id + '.rgba.mp4';
    scene.append(video);
    fade = setTimeout(recover, 6000);
    video.play().then(() => {
      if (film !== video) return;
      clearTimeout(fade);
      stopFilm = projectFilm(video, scene, recover);
      if (!stopFilm) return recover();
      caption.textContent = text;
    }).catch(recover);
  }
  function clear() {
    dismiss();
    next = encounters();
    visits = 0;
    provoked = false;
    for (const restore of strikes.values()) restore();
  }
  function wind() {
    const prefs = read();
    pennants(prefs.colour === 'blood dracula' && prefs.motion && !reduce.matches &&
      !document.hidden && scene.getClientRects().length > 0);
  }
  // The welcome screen also changes size when switching focus mode or
  // dragging the terminal divider. The hidden castle must never repaint.
  new ResizeObserver(wind).observe(scene);
  function settings() {
    wind();
    const prefs = read();
    if (prefs.colour !== 'blood dracula') clear();
    if (!prefs.buttonSounds) voice?.pause();
    if (film) {
      film.muted = !prefs.buttonSounds;
      if (!prefs.motion) dismiss();
    }
    if (!prefs.motion) stopExpression();
  }
  scene.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    const prefs = read();
    if (!button || prefs.colour !== 'blood dracula' || document.hidden || !scene.getClientRects().length) return;
    const moving = prefs.motion && !reduce.matches;
    if (button.matches('.bat')) {
      if (strikes.has(button)) return;
      provoked = true;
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
      summon(prefs.buttonSounds, moving);
    }
  });
  reduce.addEventListener('change', () => { clear(); wind(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clear();
    wind();
  });
  window.addEventListener('pagehide', () => { clear(); pennants(false); });
  window.addEventListener('pageshow', wind);
  return { clear, settings };
}
