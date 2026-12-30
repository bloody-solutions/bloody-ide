import smile from './countess-smile.webp';
import laugh from './countess-laugh.webp';
import speech from './countess-speech.webp';
import blink from './countess-blink.webp';
import wrath from './wrath/lips.json' with { type: 'json' };

export const duration = 3250;

// Milliseconds from the start of each recording. The four tiles hold closed
// lips, rounded vowels, teeth, and open fangs. A dash shows the base pose.
const poses = { M: '0%', O: '33.3333%', E: '66.6667%', A: '100%' };
const performances = {
  visitor: {
    blink: 1300,
    lips: [
      [0, 'M'], [110, 'A'], [275, '-'], [380, 'E'], [550, 'O'], [700, '-'],
      [765, 'E'], [970, 'O'], [1260, '-'], [1435, 'E'], [1540, '-'], [1610, 'E'],
      [1670, '-'], [1760, 'M'], [1930, 'O'], [2150, 'E'], [2280, '-'], [2420, 'M'],
    ],
  },
  code: {
    blink: 1510,
    lips: [
      [0, 'M'], [130, 'O'], [310, '-'], [430, 'O'], [680, 'E'], [810, '-'],
      [875, 'A'], [1020, '-'], [1130, 'E'], [1330, 'M'],
      // Hold the silence between "runs" and "but".
      [1830, 'A'], [1910, 'E'], [1980, '-'], [2040, 'A'], [2130, '-'],
      [2200, 'E'], [2300, 'O'], [2570, '-'], [2690, 'M'],
    ],
  },
  bats: {
    blink: 1550,
    lips: [
      [0, 'M'], [145, 'E'], [235, 'O'], [550, 'E'], [705, 'M'], [835, 'A'],
      [1000, 'E'], [1205, 'O'], [1330, '-'], [1510, 'M'], [1730, 'A'],
      [2110, 'E'], [2280, '-'], [2350, 'E'], [2480, 'M'],
    ],
  },
  laugh: {
    blink: 1240,
    lips: [
      [0, 'E'], [145, '-'], [355, 'E'], [450, '-'], [650, 'E'], [740, '-'],
      [890, 'E'], [965, '-'], [1100, 'E'], [1170, '-'], [1320, 'E'], [1395, '-'],
      [1535, 'E'], [1620, '-'], [1750, 'E'], [1850, '-'], [1990, 'E'],
      [2100, '-'], [2230, 'E'], [2380, '-'], [2510, 'E'],
    ],
  },
};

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
