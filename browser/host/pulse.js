// A soft pair of valve sounds. Render the short impacts once, with a damped
// low resonance and a band of air noise. The rest of the second is silent.
function heartbeat(context) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, rate, rate);
  const samples = buffer.getChannelData(0);
  const tau = 2 * Math.PI;
  const pole = (hz) => 1 - Math.exp((-tau * hz) / rate);
  const high = pole(210),
    low = pole(46);

  function impact(offset, hz, decay, level) {
    const start = Math.round(offset * rate);
    const length = Math.round(4.5 * decay * rate);
    let air = 0,
      bass = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      air += high * (Math.random() * 2 - 1 - air);
      bass += low * (air - bass);
      const noise = (air - bass) / Math.sqrt(high);
      const attack = 1 - Math.exp(-t / 0.005);
      const tail = Math.min(1, (length - 1 - i) / (rate * 0.02));
      const envelope = attack * attack * Math.exp(-t / decay) * tail;
      const phase = tau * hz * (t + 0.008 * (1 - Math.exp(-t / 0.017)));
      const thud = Math.sin(phase) + 0.33 * Math.sin(phase * 1.83);
      samples[start + i] = level * envelope * (thud + 0.42 * noise);
    }
  }

  impact(0, 57, 0.044, 0.125);
  impact(0.25, 75, 0.031, 0.088);
  return buffer;
}

// Convert the CSS cycle's start time to the audio clock, allowing for the
// output device's latency. With reduced motion, keep time on the audio clock.
function nextBeat(button, context) {
  const animation = button
    .getAnimations?.({ subtree: true })
    .find((a) => a.animationName === 'heart-throb' && a.playState === 'running');
  const now = context.currentTime;
  const earliest = now + 0.012;
  if (typeof animation?.currentTime !== 'number') return earliest;
  const stamp = context.getOutputTimestamp?.();
  const visual = document.timeline?.currentTime ?? performance.now();
  const heard = stamp?.performanceTime
    ? stamp.contextTime + (visual - stamp.performanceTime) / 1000
    : now - (context.baseLatency || 0) - (context.outputLatency || 0);
  const origin = heard - (animation.currentTime % 1000) / 1000;
  return origin + Math.ceil(earliest - origin);
}

export function installPulse(button) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  let enabled = false,
    context,
    samples,
    playing,
    idleTimer;

  function schedule(session) {
    if (playing !== session) return;
    const when = nextBeat(button, context);
    const source = context.createBufferSource();
    // The device clock repeats one complete second, including the rest.
    // UI stalls and delayed timers cannot shorten the next heartbeat.
    source.buffer = samples;
    source.loop = true;
    source.loopEnd = 1;
    source.connect(session.gain);
    source.onended = () => source.disconnect();
    source.start(when);
    session.source = source;
  }

  function update() {
    const active =
      enabled &&
      !document.hidden &&
      !document.body.classList.contains('zen') &&
      document.body.dataset.colour === 'blood dracula';
    const title =
      !Audio || button.disabled
        ? 'Heartbeat audio unavailable'
        : enabled
          ? 'Mute heartbeat'
          : 'Enable heartbeat sound';
    button.title = title;
    button.setAttribute('aria-label', title);
    button.setAttribute('aria-pressed', String(enabled));
    button.classList.toggle('audible', active);
    if (!active) {
      if (playing) {
        const { gain, source } = playing;
        const now = context.currentTime;
        gain.gain.setTargetAtTime(0, now, 0.004);
        source?.stop(now + 0.03);
        setTimeout(() => gain.disconnect(), 45);
        playing = null;
      }
      if (!context) return;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (enabled) context.suspend().catch(() => {});
        else {
          context.close().catch(() => {});
          context = samples = null;
        }
      }, 65);
      return;
    }
    if (playing) return;
    clearTimeout(idleTimer);
    try {
      context ??= new Audio({ latencyHint: 'interactive' });
      samples ??= heartbeat(context);
      const session = { gain: context.createGain() };
      session.gain.connect(context.destination);
      playing = session;
      context
        .resume()
        .then(() => schedule(session))
        .catch(() => {
          if (playing === session) unavailable();
        });
    } catch {
      unavailable();
    }
  }

  function unavailable() {
    enabled = false;
    button.disabled = true;
    update();
  }

  function toggle() {
    enabled = !enabled;
    update();
  }

  function reset() {
    enabled = false;
    update();
  }

  update();
  if (!Audio) {
    button.disabled = true;
    return;
  }
  button.addEventListener('click', toggle);
  document.addEventListener('visibilitychange', update);
  window.addEventListener('pagehide', reset);
  const observer = new MutationObserver(update);
  observer.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-colour'] });
  return () => {
    observer.disconnect();
    document.removeEventListener('visibilitychange', update);
    window.removeEventListener('pagehide', reset);
    button.removeEventListener('click', toggle);
    reset();
  };
}
