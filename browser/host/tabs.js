// The strip survives renderTabs(). Read positions from the DOM, since data-file
// indexes the entire workspace and a tab index only counts open files.
export function installTabs(strip, { reorder, close, activate }) {
  const tabs = () => [...strip.querySelectorAll(':scope > .tab')];
  const index = (target) => tabs().indexOf(target.closest('.tab'));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const easing = 'cubic-bezier(.2,.8,.25,1)';
  const shift = (dx) => 'translate3d(' + dx + 'px,0,0)';
  const status = document.createElement('div');
  status.className = 'tab-announcement';
  status.setAttribute('role', 'status');
  document.body.append(status);
  let drag = null;
  let suppressClick = false;
  let frame = 0;

  function annotate() {
    for (const tab of tabs()) {
      const file = tab.querySelector('[data-file]');
      file?.setAttribute('aria-keyshortcuts', 'Alt+Shift+ArrowLeft Alt+Shift+ArrowRight');
      file?.setAttribute('aria-pressed', String(tab.classList.contains('active')));
    }
  }
  new MutationObserver(() => {
    if (drag && !strip.contains(drag.tab)) finish(false);
    annotate();
  }).observe(strip, { childList: true });
  annotate();

  // The drop can happen halfway through a slide. Continue from the visible
  // positions, even though reorder() replaces the strip's DOM in one go.
  const positions = (list) => new Map(list.map((t) => [t.title, t.getBoundingClientRect().left]));
  function settle(list, before, top) {
    if (reduced.matches) return;
    const after = positions(list);
    for (const tab of list) {
      const dx = before.get(tab.title) - after.get(tab.title);
      if (Math.abs(dx) < 0.5 || Math.abs(dx) > strip.clientWidth) continue;
      const zIndex = tab.title === top ? 3 : 1;
      tab.animate(
        [
          { transform: shift(dx), zIndex },
          { transform: shift(0), zIndex },
        ],
        { duration: 135, easing },
      );
    }
  }

  function move(from, to, restoreFocus, before = positions(tabs())) {
    if (to < 0 || from === to || to >= tabs().length) return;
    const scroll = strip.scrollLeft;
    reorder(from, to);
    const list = tabs();
    const moved = list[to];
    strip.scrollLeft = scroll;
    if (restoreFocus) moved.querySelector(restoreFocus)?.focus({ preventScroll: true });
    moved.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    settle(list, before, moved.title);
    status.textContent = moved.title + ' moved to position ' + (to + 1) + ' of ' + list.length;
  }

  // A normal mouse wheel can also reach the hidden tabs. Let trackpad
  // gestures and browser zoom use the browser's own horizontal scrolling.
  strip.addEventListener(
    'wheel',
    (event) => {
      if (
        drag ||
        event.ctrlKey ||
        event.shiftKey ||
        event.deltaX ||
        !event.deltaY ||
        strip.scrollWidth <= strip.clientWidth
      )
        return;
      event.preventDefault();
      strip.scrollLeft +=
        event.deltaY * (event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? strip.clientWidth : 1);
    },
    { passive: false },
  );

  strip.addEventListener('keydown', (event) => {
    if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || drag) return;
    const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    const i = index(event.target);
    if (!dx || i < 0) return;
    event.preventDefault();
    event.stopPropagation();
    move(i, i + dx, event.target.closest('.close') ? '.close' : '[data-file]');
  });

  // Keep the new-file button and the ordinary close button on the app's
  // existing click handler. Include clicks in the padding of the tab itself.
  strip.addEventListener(
    'click',
    (event) => {
      if (suppressClick && event.detail) {
        suppressClick = false;
        event.stopPropagation();
        event.preventDefault();
        return;
      }
      const i = index(event.target);
      if (i < 0 || event.target.closest('.close')) return;
      event.stopPropagation();
      activate(i);
    },
    true,
  );
  strip.addEventListener('mousedown', (event) => {
    if (event.button === 1 && index(event.target) >= 0) event.preventDefault();
  });
  strip.addEventListener('auxclick', (event) => {
    if (event.button !== 1) return;
    const i = index(event.target);
    if (i < 0) return;
    event.preventDefault();
    event.stopPropagation();
    close(i);
  });

  // Measure the resting slots just once. Animating neighbours must never
  // move their own hit targets, particularly when filenames differ in length.
  function begin() {
    const d = drag;
    for (const el of d.list)
      for (const a of el.getAnimations()) if (a.effect.getTiming().iterations !== Infinity) a.finish();
    d.rect = strip.getBoundingClientRect();
    d.boxes = d.list.map((t) => t.getBoundingClientRect());
    d.startScroll = d.scroll = strip.scrollLeft;
    d.maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
    d.active = true;
    d.time = performance.now();
    strip.setPointerCapture(d.id);
    strip.classList.add('tabs-moving');
    d.tab.classList.add('tab-moving');
    document.documentElement.classList.add('dragging-tab');
  }

  function position() {
    const d = drag;
    const { boxes, from, rect, x } = d;
    const start = boxes[from];
    // Keep the grab point under the cursor. Only the neighbours ease.
    const delta = x - d.origin + strip.scrollLeft - d.startScroll;
    const dx = Math.max(boxes[0].left - start.left, Math.min(delta, boxes.at(-1).right - start.right));
    d.tab.style.transform = shift(dx);
    let to = from;
    const dir = dx < 0 ? -1 : 1;
    const edge = (dir < 0 ? start.left : start.right) + dx;
    for (let i = from + dir; i >= 0 && i < boxes.length; i += dir) {
      const middle = boxes[i].left + boxes[i].width / 2;
      const crossed = dir > 0 ? i <= d.to : i >= d.to;
      if ((edge - middle) * dir < (crossed ? -4 : 0)) break;
      to = i;
    }
    if (d.to !== to) {
      for (let i = Math.min(d.to, to); i <= Math.max(d.to, to); i++) {
        if (i === from) continue;
        const displaced = i >= Math.min(to, from) && i <= Math.max(to, from);
        d.list[i].style.transform = displaced ? shift(-dir * start.width) : '';
      }
      d.to = to;
    }
    const margin = Math.min(60, rect.width / 4);
    const ramp = (distance) => Math.max(0, Math.min(1, 1 - distance / margin)) ** 2;
    d.speed = d.valid && margin ? ramp(rect.right - x) - ramp(x - rect.left) : 0;
    if (!frame && d.speed && (d.speed > 0 ? d.scroll < d.maxScroll : d.scroll > 0))
      frame = requestAnimationFrame(tick);
  }

  function tick(now) {
    frame = 0;
    if (!drag?.active || !drag.speed) return;
    const dt = Math.max(0, Math.min(32, now - drag.time));
    drag.time = now;
    drag.scroll = Math.max(0, Math.min(drag.maxScroll, drag.scroll + drag.speed * dt * 1.05));
    strip.scrollLeft = drag.scroll;
    position();
  }

  function finish(commit) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.active) return;
    cancelAnimationFrame(frame);
    frame = 0;
    const before = positions(d.list);
    document.documentElement.classList.remove('dragging-tab');
    strip.classList.remove('tabs-moving');
    d.tab.classList.remove('tab-moving');
    for (const el of d.list) el.style.removeProperty('transform');
    suppressClick = true;
    if (strip.hasPointerCapture(d.id)) strip.releasePointerCapture(d.id);
    if (!strip.contains(d.tab)) return;
    if (commit && d.valid && d.from !== d.to) move(d.from, d.to, null, before);
    else {
      strip.scrollLeft = d.startScroll;
      settle(d.list, before, d.tab.title);
    }
  }

  strip.addEventListener('pointerdown', (event) => {
    suppressClick = false;
    if (!event.isPrimary || event.button !== 0 || drag || event.target.closest('.close')) return;
    // The icon is a touch handle. A swipe across the rest of the tab scrolls.
    if (event.pointerType === 'touch' && !event.target.closest('svg')) return;
    const list = tabs();
    const tab = event.target.closest('.tab');
    const from = list.indexOf(tab);
    if (from < 0 || list.length < 2) return;
    drag = {
      id: event.pointerId,
      list,
      tab,
      from,
      to: from,
      origin: event.clientX,
      speed: 0,
      active: false,
    };
  });
  function track(event) {
    drag.x = event.clientX;
    drag.valid = event.clientY >= drag.rect.top - 80 && event.clientY <= drag.rect.bottom + 80;
    position();
  }
  window.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id) return;
    if (!drag.active) {
      if (Math.abs(event.clientX - drag.origin) < 4) return;
      begin();
    }
    track(event);
  });
  window.addEventListener('pointerup', (event) => {
    if (event.pointerId !== drag?.id) return;
    if (drag.active) track(event);
    finish(true);
  });
  window.addEventListener('resize', () => finish(false));
  window.addEventListener('pointercancel', (event) => {
    if (event.pointerId === drag?.id) finish(false);
  });
  strip.addEventListener('lostpointercapture', (event) => {
    if (event.target === strip && drag?.id === event.pointerId) finish(false);
  });
  window.addEventListener('blur', () => finish(false));
  window.addEventListener(
    'keydown',
    (event) => {
      if (drag?.active && event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(false);
      }
    },
    true,
  );
}
