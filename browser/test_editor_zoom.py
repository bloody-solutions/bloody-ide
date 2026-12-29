"""Ctrl+wheel should zoom the focused source editor without zooming the page."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    editor = page.locator("#editor .cm-content")
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    page.evaluate("document.fonts.ready")
    editor.focus()
    expect(editor).to_be_focused()

    def size():
        return editor.evaluate("el => parseFloat(getComputedStyle(el).fontSize)")

    def chrome():
        return page.evaluate("""() => [
            innerWidth, innerHeight, devicePixelRatio, visualViewport.scale,
            ...['header', '#tabs .active', '#tree .file', 'footer'].map(selector => {
                const el = document.querySelector(selector);
                return [el.getBoundingClientRect().height, getComputedStyle(el).fontSize];
            })
        ]""")

    # Observe the actual event after dispatch, including preventDefault. A passive
    # observer cannot make the editor's wheel handler cancellable by itself.
    page.evaluate("""() => window.addEventListener('wheel', e => { window.observedWheel = e },
                     {capture: true, passive: true})""")

    def wheel(delta, ctrl=True):
        page.evaluate("window.observedWheel = null")
        box = page.locator("#editor .cm-scroller").bounding_box()
        page.mouse.move(box["x"] + box["width"] / 3, box["y"] + box["height"] / 3)
        if ctrl:
            page.keyboard.down("Control")
        try:
            page.mouse.wheel(0, delta)
            page.wait_for_function("() => !!window.observedWheel")
        finally:
            if ctrl:
                page.keyboard.up("Control")
        page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        event = page.evaluate("""() => {
            const e = window.observedWheel;
            return [e.ctrlKey, !!e.target.closest('#editor'), e.defaultPrevented];
        }""")
        assert event[:2] == [ctrl, True], event
        return event[2]

    initial, frame = size(), chrome()
    assert wheel(120), "Ctrl+wheel down must suppress browser zoom"
    enlarged = size()
    assert enlarged > initial, (initial, enlarged)
    assert chrome() == frame
    assert wheel(-120), "Ctrl+wheel up must suppress browser zoom"
    assert size() == initial
    assert chrome() == frame
    expect(editor).to_be_focused()

    before = size()
    wheel(120, ctrl=False)
    assert size() == before
    # Keep the pointer over the code while focus is outside the editor.
    page.locator("#tabs .active [data-file]").focus()
    expect(editor).not_to_be_focused()
    wheel(-120)
    assert size() == before


if __name__ == "__main__":
    source = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[1] / "Bloide.html")
    url = source if source.startswith(("http://", "https://", "file:")) else Path(source).resolve().as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        try:
            page = browser.new_page(viewport={"width": 1360, "height": 850}, offline=url.startswith("file:"))
            page.set_default_timeout(10000)
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(url)
            exercise(page)
            assert not errors, errors
        finally:
            browser.close()
    print("Focused Ctrl+wheel, browser zoom suppression and non-editor dimensions passed.")
