// Short, original arcade effects. The rail makes a set of small metal
// clicks, Run opens upwards and Debug drops to a low, hollow clang.
// Each sweep is [start Hz, end Hz, duration in milliseconds].
const rail = {
  files: [780, 495, 82],
  search: [580, 1120, 94],
  snips: [920, 615, 71],
  issues: [370, 175, 114],
  terminal: [280, 565, 89],
  help: [740, 935, 117],
  settings: [485, 335, 83],
};
const controls = {
  runMenu: [680, 480, 60],
  run: [220, 1120, 185],
  debug: [880, 245, 212],
  stop: [310, 115, 105],
  continueRun: [340, 790, 106],
};

function render(context, [from, to, ms]) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.round((ms * rate) / 1000), rate);
  const data = buffer.getChannelData(0);
  const steps = Math.round(ms / 12);
  let phase = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / (data.length - 1);
    const hz = from + (to - from) * Math.round(t * steps) / steps;
    phase += (2 * Math.PI * hz) / rate;
    // A soft pulse with a metallic transient. Quantise before fading so
    // both ends still meet silence without an abrupt cut.
    const pulse = Math.sin(phase) + 0.26 * Math.sin(3 * phase);
    const strike = 0.55 * Math.sin(2.71 * phase) * Math.exp(-t * 8);
    const envelope = Math.min(1, i / (rate * 0.0015)) * (1 - t) ** 2;
    data[i] = 0.054 * envelope * (Math.round((pulse + strike) * 8) / 8);
  }
  return buffer;
}

// Keep short effects independent of the opt-in heartbeat's clock and mute.
const Audio = window.AudioContext || window.webkitAudioContext;
const clips = new Map();
let output, idle;
function close() {
  clearTimeout(idle);
  output?.close().catch(() => {});
  output = undefined;
  clips.clear();
}
window.addEventListener('pagehide', close);

export function playButton(button) {
  if (button.disabled) return;
  const action = button.dataset.act;
  const sounds = button.parentElement?.id === 'rail' ? rail : controls;
  const key = action === 'debug' && button.getAttribute('aria-label') === 'Continue'
    ? 'continueRun'
    : action;
  if (Object.hasOwn(sounds, key)) playCue(key, sounds[key]);
}

// The bat buttons share the rail's high arcade chirp.
export function playChirp() {
  playCue('search', rail.search);
}

function playCue(key, sweep) {
  if (!Audio || document.hidden) return;
  try {
    output ??= new Audio({ latencyHint: 'interactive' });
    const context = output;
    if (context.state !== 'running') context.resume().catch(() => {
      if (output === context) close();
    });
    if (!clips.has(key)) clips.set(key, render(context, sweep));
    const source = context.createBufferSource();
    source.buffer = clips.get(key);
    source.connect(context.destination);
    source.onended = () => source.disconnect();
    source.start();
    // Don't keep the audio device running between bursts of clicks.
    clearTimeout(idle);
    idle = setTimeout(() => context.suspend().catch(() => {}), 650);
  } catch {
    // Browsers may deny access to the audio device. Keep the action usable.
    close();
  }
}
