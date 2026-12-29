"""Check rendered motion and the static, reduced-motion and focus modes."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect


def verify(page):
    page.goto((Path(__file__).resolve().parents[1] / "Bloide.html").as_uri())
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    page.evaluate("document.fonts.ready")
    page.mouse.move(0, 0)
    header = page.locator("header")
    explorer = page.locator(".watch")
    assert explorer.bounding_box()["height"] > 100

    def frames():
        return header.screenshot(), explorer.screenshot()

    def compare_static():
        first = frames()
        page.wait_for_timeout(486)
        assert first == frames()

    def compare_pulse():
        # Two captures at arbitrary times may both land in the quiet interval.
        # Verify the clock is advancing, then sample the peak and rest phases.
        page.evaluate("""() => {
            window.beats = document.getAnimations().filter(a =>
                ['heart-throb', 'systole', 'contraction'].includes(a.animationName));
            window.times = beats.map(a => a.currentTime);
        }""")
        page.wait_for_function("""() => beats.length === 3 &&
            beats.every((a,i) => a.playState === 'running' && a.currentTime > times[i])""")
        page.evaluate("""() => beats.forEach(a => { a.pause(); a.currentTime = 60; })""")
        peak = frames()
        page.evaluate("() => beats.forEach(a => a.currentTime = 820)")
        rest = frames()
        assert all(a != b for a, b in zip(peak, rest))
        page.evaluate("() => beats.forEach(a => a.play())")

    sky = page.locator("#flight")
    expect(sky).to_be_visible()
    bats = sky.locator('i').first
    before = bats.evaluate("el => getComputedStyle(el).transform")
    assert before != "none"
    assert bats.evaluate("el => getComputedStyle(el).backgroundImage.includes('image/png')")
    compare_pulse()
    assert bats.evaluate("el => getComputedStyle(el).transform") != before
    page.emulate_media(reduced_motion="reduce")
    expect(sky).to_be_hidden()
    page.wait_for_timeout(350)
    compare_static()
    page.emulate_media(reduced_motion="no-preference")
    page.click('[data-act="settings"]')
    page.uncheck('[data-pref="motion"]')
    page.click('[data-act="dismiss"]')
    page.wait_for_timeout(520)
    page.reload()
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    page.evaluate("document.fonts.ready")
    compare_static()
    expect(sky).to_be_hidden()
    page.keyboard.press("Control+Shift+Enter")
    expect(header).to_be_hidden()
    assert page.locator("#surface").evaluate("el => getComputedStyle(el, '::before').display") == "none"
    print("Dracula animation, system preferences, saved toggle and focus mode passed.")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        page = browser.new_page(viewport={"width": 1360, "height": 845})
        page.context.set_offline(True)
        verify(page)
        browser.close()
