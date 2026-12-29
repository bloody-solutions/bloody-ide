"""Exercise tab motion in a clean, offline Chromium profile against a built HTML file."""

import argparse
import os
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
MAIN, CATALOG, MATH = "main.blood", "catalog.blood", "math.blood"
ORIGINAL = [MAIN, CATALOG, MATH]
LABELS = "#tabs button[data-file] span"
ACTIVE = '#tabs button[data-file][aria-pressed="true"] span'


def label(page, name):
    return page.locator("#tabs button[data-file]").get_by_text(name, exact=True)


def centre(box):
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def check_order(page, names, active=MAIN):
    expect(page.locator(LABELS)).to_have_text(names)
    expect(page.locator(ACTIVE)).to_have_text(active)


def start_drag(page, name):
    x, y = centre(label(page, name).bounding_box())
    page.mouse.move(x, y)
    page.mouse.down()
    return x, y


def stop_drag(page):
    page.mouse.up()
    page.wait_for_function(
        """() => document.querySelector('#tabs').getAnimations({subtree:true})
              .every(a => a.playState !== 'running')"""
    )


def track(page):
    # Sample actual painted positions during movement, including a floating copy
    # if one is rendered. The test makes no assumptions about drag CSS classes.
    return page.evaluate_handle(
        """names => {
          const samples = [];
          let running = true;
          function frame() {
            if (!running) return;
            const strip = document.querySelector('#tabs').getBoundingClientRect();
            const row = Object.fromEntries(names.map(name => [name, []]));
            for (const span of document.querySelectorAll('span')) {
              if (!names.includes(span.textContent)) continue;
              const box = span.getBoundingClientRect();
              if (!box.width || box.top < strip.top - 3 || box.bottom > strip.bottom + 3) continue;
              if (!span.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue;
              row[span.textContent].push(box.left + box.width/2);
            }
            samples.push(row);
            requestAnimationFrame(frame);
          }
          frame();
          return {
            samples,
            async latest() {
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              return samples.at(-1);
            },
            stop() {running = false; return samples;}
          };
        }""",
        ORIGINAL,
    )


def follow(page, trace, x, y):
    page.mouse.move(x, y, steps=3)
    visual = trace.evaluate("t => t.latest()")
    assert any(abs(cx - x) <= 5 for cx in visual[MAIN]), (x, visual)


def check_slide(page, trace, initial, delta):
    # Both neighbouring tabs must move before release and pass through intermediate positions.
    page.wait_for_function(
        """({trace, starts, delta}) => Object.entries(starts).every(([name,x]) =>
            trace.samples.at(-1)[name].some(px => Math.abs(px - x - delta) <= 2))""",
        arg={"trace": trace, "starts": initial, "delta": delta}, timeout=1800,
    )
    frames = trace.evaluate("t => t.stop()")
    trace.dispose()
    for name, x in initial.items():
        progress = [(pos - x) / delta for frame in frames for pos in frame[name]]
        assert any(0.06 < p < 0.94 for p in progress), (name, progress)


def check_motion(page):
    check_order(page, ORIGINAL)
    width = page.locator("#tabs .tab").first.bounding_box()["width"]
    initial = {name: centre(label(page, name).bounding_box())[0] for name in (CATALOG, MATH)}
    x, y = start_drag(page, MAIN)
    distance = initial[MATH] - x
    trace = track(page)
    for fraction in (0.06, 0.15, 0.26, 0.41, 0.53, 0.67, 0.78, 0.92, 1):
        follow(page, trace, x + distance * fraction, y)
    check_slide(page, trace, initial, -width)

    # Reverse the same drag across both slots, without releasing the pointer.
    trace = track(page)
    for fraction in (0.92, 0.75, 0.6, 0.4, 0.25, 0.1, 0):
        follow(page, trace, x + distance * fraction, y)
    check_slide(page, trace, {k: v - width for k, v in initial.items()}, width)
    page.mouse.move(x + distance + 16, y, steps=12)
    stop_drag(page)
    check_order(page, [CATALOG, MATH, MAIN])
    expect(page.locator("#editor .cm-content")).to_contain_text("fn travel_time")
    print("Pointer tracking, live neighbour motion, reversal and release passed.", flush=True)


def check_controls(page):
    # Drag an inactive tab across the active file. Escape must restore the whole strip.
    order = [CATALOG, MATH, MAIN]
    old = [centre(label(page, n).bounding_box())[0] for n in order]
    _, y = start_drag(page, CATALOG)
    page.mouse.move(old[-1] + 15, y, steps=12)
    page.keyboard.press("Escape")
    stop_drag(page)
    check_order(page, order)
    for name, x in zip(order, old):
        assert abs(centre(label(page, name).bounding_box())[0] - x) < 2

    _, y = start_drag(page, CATALOG)
    page.mouse.move(old[-1] + 15, y, steps=12)
    stop_drag(page)
    check_order(page, [MATH, MAIN, CATALOG])
    button = page.locator("#tabs button[data-file]").filter(has_text=CATALOG)
    button.focus()
    page.keyboard.press("Alt+Shift+ArrowLeft")
    check_order(page, [MATH, CATALOG, MAIN])
    expect(button).to_be_focused()
    page.keyboard.press("Alt+Shift+ArrowRight")
    check_order(page, [MATH, MAIN, CATALOG])
    expect(button).to_be_focused()
    button.click(button="middle")
    check_order(page, [MATH, MAIN])
    page.reload()
    check_order(page, [MATH, MAIN])
    print("Escape, inactive tab drag, keyboard, middle-click and persistence passed.", flush=True)


def check_edges(page):
    extra = [f"satellite_{i:02}.blood" for i in range(10)]
    for name in extra:
        page.set_input_files("#openfiles", {"name": name, "mimeType": "text/plain", "buffer": b"// orbit\n"})
        expect(page.locator(ACTIVE)).to_have_text(name)
    order = [MATH, MAIN, *extra]
    current = extra[-1]
    check_order(page, order, current)
    strip = page.locator("#tabs")
    rect = strip.bounding_box()
    assert strip.evaluate("s => s.scrollLeft > s.clientWidth")
    _, y = start_drag(page, current)
    page.mouse.move(rect["x"] + 6, y, steps=9)
    page.wait_for_function("() => document.querySelector('#tabs').scrollLeft <= 1")
    stop_drag(page)
    check_order(page, [current, *order[:-1]], current)

    _, y = start_drag(page, current)
    page.mouse.move(rect["x"] + rect["width"] - 6, y, steps=9)
    page.wait_for_function(
        """() => { const s = document.querySelector('#tabs');
                   return s.scrollWidth - s.clientWidth - s.scrollLeft <= 1; }"""
    )
    stop_drag(page)
    check_order(page, order, current)
    print("Crowded strip scrolled and reordered at both edges.", flush=True)


def check_touch_icons(browser, url):
    page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True,
                            has_touch=True, device_scale_factor=2, reduced_motion="reduce")
    try:
        page.goto(url)
        strip = page.locator("#tabs")
        drop = strip.locator(".tab.active svg.drop")
        expect(drop).to_be_visible()
        page.evaluate("document.fonts.ready")
        # The extra touch padding should enlarge the handle without scaling the artwork.
        handle = drop.bounding_box()
        padded = strip.screenshot()
        page.add_style_tag(content="#tabs .tab svg.drop { padding: 0 !important; margin: 0 !important }")
        icon = drop.bounding_box()
        assert handle["width"] > icon["width"] and handle["height"] > icon["height"]
        assert strip.screenshot() == padded, "Touch padding changed the visible tab icons"
    finally:
        page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path, nargs="?", default=ROOT / "Bloide.html")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="Bloide tabs ") as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None, artifacts_dir=tmp)
        try:
            page = browser.new_page(viewport={"width": 1340, "height": 820}, offline=True,
                                    reduced_motion="no-preference")
            page.set_default_timeout(6500)
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(args.html.resolve().as_uri())
            page.evaluate("document.fonts.ready")
            check_motion(page)
            check_controls(page)
            check_edges(page)
            assert not errors, errors
            check_touch_icons(browser, args.html.resolve().as_uri())
        finally:
            browser.close()


if __name__ == "__main__":
    main()
