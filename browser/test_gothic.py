"""Check the welcome screen, header and rail across viewport sizes and themes."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def layout(page, width, height):
    page.set_viewport_size({"width": width, "height": height})
    expect(page.locator(".phoneMenu" if width <= 740 else "#menubar")).to_be_visible()
    page.evaluate("document.fonts.ready")
    controls = page.evaluate("""() => {
        const buttons = [...document.querySelectorAll('header button, #rail button, #empty > button')]
            .filter(b => b.getClientRects().length);
        const errors = [], actions = [];
        const name = b => b.dataset.act || b.id;
        for (const [i, b] of buttons.entries()) {
            const r = b.getBoundingClientRect();
            const centre = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            if (!b.contains(centre) || r.left < 0 || r.top < 0 ||
                    r.right > innerWidth || r.bottom > innerHeight)
                errors.push('Obscured ' + name(b));
            for (const other of buttons.slice(0, i)) {
                const s = other.getBoundingClientRect();
                if (Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1 &&
                    Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 1)
                    errors.push(name(b) + ' overlaps ' + name(other));
            }
            actions.push(b.closest('header, #rail, #empty').id + '/' + name(b));
        }
        return {errors, actions};
    }""")
    assert not controls["errors"], (width, controls["errors"])
    required = {"/quick", "/save", "/run", "/debug", "empty/new", "empty/open", "empty/quick"}
    required.update("rail/" + a for a in ("files", "search", "snips", "issues", "terminal", "help", "settings"))
    missing = required.difference(controls["actions"])
    assert not missing, (width, missing)


def scene_motion(page, active):
    scene = page.locator("#empty .citadel")
    names = scene.evaluate("e => e.getAnimations({subtree: true}).map(a => a.animationName)")
    if not active:
        assert not names, names
        return
    assert names.count("wingbeat") == 3 and names.count("candlelight") == 4, names
    assert "blood-moon" in names, names
    # Each bat must clip its strip to a single frame, even on a narrow phone.
    assert scene.locator(".bat i").evaluate_all("""bats => bats.every(b => {
        const frame = parseFloat(getComputedStyle(b, '::before').height) / 8;
        return frame > 0 && Math.abs(frame - b.clientHeight) <= 1 &&
            Math.abs(b.clientWidth * 0.8 - b.clientHeight) <= 1;
    })""")


def terminal_layout(page):
    assert page.evaluate("""() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const welcome = box('#empty'), terminal = box('#terminal');
        return welcome.height > 0 && terminal.height > 0 &&
            Math.abs(box('#tabrow').bottom - welcome.top) < 1 &&
            Math.abs(welcome.bottom - terminal.top) < 1 &&
            Math.abs(terminal.bottom - box('main').bottom) < 1;
    }""")


def verify(page):
    page.emulate_media(reduced_motion="no-preference")
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    scene_motion(page, False)
    page.click('#rail [data-act="terminal"]')
    dock = page.locator("#terminal").bounding_box()
    for _ in range(page.locator("#tabs .tab").count()):
        page.locator("#tabs .tab.active .close").click()
    expect(page.locator("#empty")).to_be_visible()
    assert page.locator("#terminal").bounding_box() == dock
    sizes = [(1440, 900), (1181, 770), (1180, 600), (1024, 740), (844, 700), (390, 800)]
    for terminal_open in (True, False):
        for size in sizes:
            layout(page, *size)
            if terminal_open:
                terminal_layout(page)
            scene_motion(page, True)
        page.click('#rail [data-act="terminal"]')

    page.emulate_media(reduced_motion="reduce")
    expect(page.locator(".citadel")).to_be_visible()
    scene_motion(page, False)
    page.emulate_media(reduced_motion="no-preference")

    page.click(".phoneMenu")
    page.click('#pop [data-act="new"]')
    expect(page.locator("#answer")).to_be_visible()
    page.keyboard.press("Escape")
    page.click('#empty [data-act="new"]')
    expect(page.locator("#answer")).to_be_visible()
    page.keyboard.press("Escape")
    with page.expect_file_chooser():
        page.click('#empty [data-act="open"]')

    layout(page, 1440, 900)
    for theme in ("light", "blood dracula"):
        page.click('#rail [data-act="settings"]')
        page.select_option('select[data-pref="colour"]', theme)
        page.click('#modal [data-act="dismiss"]')
        expect(page.locator("body")).to_have_attribute("data-colour", theme)
        layout(page, 1440, 900)
        terminal_layout(page)
        scene_motion(page, theme == "blood dracula")
    page.click('#rail [data-act="settings"]')
    page.uncheck('input[data-pref="motion"]')
    scene_motion(page, False)
    page.check('input[data-pref="motion"]')
    page.click('#modal [data-act="dismiss"]')
    scene_motion(page, True)

    # Focus mode resizes the welcome screen. The same animations must keep
    # advancing in both directions, without disappearing or restarting.
    for focused in (True, False):
        page.evaluate("""() => {
            window.sceneClocks = document.querySelector('.citadel')
                .getAnimations({subtree: true}).map(a => [a, a.currentTime]);
        }""")
        page.click('#tabTools [data-act="zen"]')
        assert page.locator("body").evaluate("b => b.classList.contains('zen')") == focused
        terminal_layout(page)
        scene_motion(page, True)
        page.wait_for_function("""() => window.sceneClocks.every(([a, t]) =>
            a.playState === 'running' && a.currentTime > t)""", timeout=2500)

    # In a short landscape window, expanding the terminal should scroll only
    # the welcome pane and leave all actions reachable in both directions.
    page.set_viewport_size({"width": 740, "height": 375})
    welcome = page.locator("#empty")
    height = welcome.bounding_box()["height"]
    page.locator("#split-output").hover()
    page.mouse.down()
    page.mouse.move(400, 90)
    page.mouse.up()
    terminal_layout(page)
    assert welcome.bounding_box()["height"] < height
    assert welcome.evaluate("e => e.scrollHeight > e.clientHeight")
    for action in ("quick", "open", "new"):
        welcome.locator(f'[data-act="{action}"]').click(trial=True)
    terminal_layout(page)
    page.set_viewport_size({"width": 1440, "height": 900})
    dock = page.locator("#terminal").bounding_box()
    page.click('#empty [data-act="quick"]')
    page.fill("#filter", "catalog")
    page.keyboard.press("Enter")
    expect(page.locator("#tabs .active")).to_contain_text("catalog.blood")
    expect(page.locator("#empty")).to_be_hidden()
    assert page.locator("#terminal").bounding_box() == dock
    scene_motion(page, False)


if __name__ == "__main__":
    source = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[1] / "Bloide.html")
    url = source if source.startswith(("http://", "https://", "file:")) else Path(source).resolve().as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        try:
            page = browser.new_page(viewport={"width": 1440, "height": 900}, offline=url.startswith("file:"))
            page.set_default_timeout(6000)
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(url)
            verify(page)
            assert not errors, errors
        finally:
            browser.close()
    print("Welcome actions, terminal layout, toolbar geometry, mobile menu and theme switching passed.")
