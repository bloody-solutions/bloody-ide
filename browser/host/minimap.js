import { colourCount } from './bindings.js';

// Each document revision gets its own cache key. Scrolls only move the viewport overlay.
// Only recently viewed documents need a bitmap. An edit invalidates its entry.
export function installMinimap(panel, read) {
  const canvas = panel.querySelector('canvas'),
    overlay = panel.querySelector('#window');
  let frame = 0,
    pending,
    damage,
    timer,
    displayed;
  const cache = new Map();
  function paint() {
    frame = 0;
    const { view, analysis, colour } = read();
    if (panel.hidden || !panel.clientWidth) return;
    if (!view || analysis?.limit || view.state.doc.length > 1500000) {
      displayed = null;
      canvas.width = 0;
      overlay.style.height = '0px';
      return;
    }
    const { doc, pack } = view.state,
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (w < 6 || h <= 12) return;
    const s = view.scrollDOM,
      rowH = Math.min(3.35, (h - 12) / doc.lines);
    const scale = (doc.lines * rowH) / Math.max(1, s.scrollHeight);
    const height = Math.min(h, s.clientHeight * scale + 6),
      top = 4 + s.scrollTop * scale;
    overlay.style.height = height + 'px';
    overlay.style.transform = 'translateY(' + top + 'px)';
    if (pending === doc) return;
    const ratio = window.devicePixelRatio || 1;
    const key = [w, h, ratio, colour].join('/');
    if (displayed?.doc === doc && displayed.key === key && displayed.pack === pack) return;
    let entry = cache.get(doc);
    cache.delete(doc);
    const patch =
      damage?.doc === doc && damage.base === displayed && displayed.key === key ? damage : null;
    damage = null;
    if (entry?.key !== key || entry.pack !== pack) {
      const bitmap = patch ? displayed.bitmap : document.createElement('canvas');
      if (!patch) {
        bitmap.width = Math.round(w * ratio);
        bitmap.height = Math.round(h * ratio);
      }
      const syntax = analysis || pack?.(doc);
      draw(bitmap, doc, syntax?.data || [], ratio, rowH, Math.min(1.7, (w - 5) / 65), patch);
      entry = { doc, key, pack, bitmap };
    }
    cache.set(doc, entry);
    if (cache.size > 3) cache.delete(cache.keys().next().value);
    const bitmap = entry.bitmap;
    if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
    if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    displayed = entry;
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  schedule.reset = () => {
    cache.clear();
    displayed = damage = pending = null;
    clearTimeout(timer);
    schedule();
  };
  schedule.edited = (before) => {
    const { view, analysis } = read();
    const doc = view.state.doc,
      changed = analysis?.changed;
    // Merge successive lexical patches only while every line below them
    // stays in the same place. Structural changes always get a fresh bitmap.
    const extending = damage && before === damage.doc && damage.base === displayed;
    if (displayed && before.lines === doc.lines && changed && (displayed.doc === before || extending)) {
      const start = doc.lineAt(changed.from).number,
        end = doc.lineAt(changed.end).number;
      damage = {
        doc,
        base: displayed,
        start: extending ? Math.min(start, damage.start) : start,
        end: extending ? Math.max(end, damage.end) : end,
      };
    } else damage = null;
    pending = doc;
    if (displayed) cache.delete(displayed.doc);
    clearTimeout(timer);
    timer = setTimeout(() => {
      pending = null;
      schedule();
    }, 220);
    if (before.lines !== doc.lines) schedule();
  };
  new ResizeObserver(schedule).observe(panel);
  panel.onpointerdown = (event) => {
    if (!read().view) return;
    panel.setPointerCapture(event.pointerId);
    const move = (e) => {
      const { view } = read();
      if (!view) return;
      const sc = view.scrollDOM;
      sc.scrollTop =
        (sc.scrollHeight * (e.clientY - canvas.getBoundingClientRect().top - 8)) /
          Math.max(1, Math.min(canvas.clientHeight - 12, view.state.doc.lines * 3.35)) -
        sc.clientHeight / 2;
    };
    move(event);
    panel.onpointermove = move;
    panel.onlostpointercapture = () => {
      panel.onpointermove = null;
    };
  };
  return schedule;
}

function draw(bitmap, doc, tokens, ratio, rowH, step, patch) {
  const ctx = bitmap.getContext('2d');
  ctx.save();
  let first = 1,
    last = doc.lines;
  if (patch) {
    // Clip on physical pixel boundaries, then repaint neighbours sharing
    // those pixels. Sub-pixel lines otherwise accumulate opacity at the edges.
    const top = Math.floor((8 + (patch.start - 1) * rowH) * ratio);
    const bottom = Math.ceil((8 + (patch.end - 1) * rowH + Math.max(0.5, rowH * 0.56)) * ratio);
    ctx.beginPath();
    ctx.rect(0, top, bitmap.width, bottom - top);
    ctx.clip();
    ctx.clearRect(0, top, bitmap.width, bottom - top);
    const guard = Math.ceil((1 + 1 / ratio) / rowH) + 1;
    first = Math.max(1, patch.start - guard);
    last = Math.min(doc.lines, patch.end + guard);
  }
  ctx.scale(ratio, ratio);
  ctx.globalAlpha = 0.76;
  const styles = getComputedStyle(document.body),
    colours = Array.from({ length: colourCount }, (_, i) => styles.getPropertyValue('--t' + i));
  let idx = 0;
  // Skip sub-pixel rows, while preserving multiline token colours.
  const stride = Math.max(1, Math.ceil(0.55 / rowH));
  first -= (first - 1) % stride;
  for (let i = first; i <= last; i += stride) {
    const row = doc.line(i),
      y = 8 + rowH * (i - 1),
      stop = Math.min(row.to, row.from + 80);
    const run = (a, b, t) => {
      const start = Math.max(a, row.from),
        end = Math.min(b, stop);
      if (start >= end) return;
      ctx.fillStyle = colours[t];
      for (const m of row.text.slice(start - row.from, end - row.from).matchAll(/\S+/g)) {
        ctx.fillRect(
          2 + (start - row.from + m.index) * step,
          y,
          Math.max(1, m[0].length * step - 0.4),
          Math.max(0.5, rowH * 0.56),
        );
      }
    };
    let cur = row.from;
    while (idx < tokens.length && tokens[idx + 1] < stop) {
      const tag = tokens[idx],
        a = tokens[idx + 1],
        b = tokens[idx + 2];
      if (tag < colourCount && b > row.from) {
        run(cur, a, 0);
        run(a, b, tag);
        cur = b;
        if (b > row.to) break;
      }
      idx += 3;
    }
    run(cur, stop, 0);
  }
  ctx.restore();
}
