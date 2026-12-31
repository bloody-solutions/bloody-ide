import smile from './countess-smile.webp';
import laugh from './countess-laugh.webp';
import speech from './countess-speech.webp';
import blink from './countess-blink.webp';
import wrath from './wrath/lips.json' with { type: 'json' };

export const duration = 3250;

// Milliseconds from the start of each recording. The four tiles hold closed
// lips, rounded vowels, teeth, and open fangs. A dash shows the base pose.
const poses = { M: '0%', O: '33.3333%', E: '66.6667%', A: '100%' };
import { performances } from './countess-lines.mjs';

// Keep the portrait still. Only the small expression layers change as she
// speaks. The browser runs both tracks without a timer or a per-frame loop.
export function createCountess() {
  const portrait = document.createElement('div');
  portrait.className = 'vampire';
  portrait.setAttribute('aria-hidden', 'true');
  for (const [pose, src] of Object.entries({ smile, laugh })) {
    const image = new Image();
    image.className = 'countess-' + pose;
    image.alt = '';
    image.src = src;
    portrait.append(image);
  }
  function layer(name, src) {
    const el = document.createElement('span');
    el.className = name;
    el.style.backgroundImage = 'url(' + src + ')';
    portrait.append(el);
  }
  layer('countess-mouth', speech);
  layer('countess-blink', blink);
  return portrait;
}

export function perform(portrait, cue, length = duration) {
  const { lips, blink } = performances[cue] ?? {
    lips: Array.from(wrath[cue], (shape, i) => [i * 100, shape]),
    blink: 2100,
  };
  const frames = lips.map(([ms, shape]) => ({
    offset: ms / length,
    backgroundPositionX: poses[shape] || '0%',
    opacity: shape === '-' ? 0 : 1,
    easing: 'step-end',
  }));
  frames.push({ ...frames.at(-1), offset: 1 });
  const mouth = portrait.querySelector('.countess-mouth').animate(frames, length);
  const eyes = portrait.querySelector('.countess-blink').animate([
    { offset: 0, opacity: 0 },
    { offset: (blink - 55) / length, opacity: 0 },
    { offset: blink / length, opacity: 1 },
    { offset: (blink + 45) / length, opacity: 1 },
    { offset: (blink + 115) / length, opacity: 0 },
    { offset: 1, opacity: 0 },
  ], length);
  return [mouth, eyes];
}
