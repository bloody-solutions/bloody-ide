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
        const buttons = [...document.querySelectorAll('header button, #rail button, #empty button')]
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


def verify(page):
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    for _ in range(page.locator("#tabs .tab").count()):
        page.locator("#tabs .tab.active .close").click()
    expect(page.locator("#empty")).to_be_visible()
    for size in [(1440, 900), (1181, 770), (1024, 740), (844, 700), (390, 800)]:
        layout(page, *size)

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
    page.click('#empty [data-act="quick"]')
    page.fill("#filter", "catalog")
    page.keyboard.press("Enter")
    expect(page.locator("#tabs .active")).to_contain_text("catalog.blood")
    expect(page.locator("#empty")).to_be_hidden()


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
    print("Welcome actions, toolbar geometry, mobile menu and theme switching passed.")
