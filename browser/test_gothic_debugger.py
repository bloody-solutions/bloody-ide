"""Check the gothic terminal controls, theme switching and debugger actions."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    page.locator(".cm-lineNumbers").get_by_text("14", exact=True).click()
    page.click("#debug-now")
    state = page.locator("#run-state")
    expect(state).to_contain_text("main.blood:14")
    bar = page.locator(".term-bar")
    controls = bar.locator("#debug-commands button, #console-tools button")
    expect(controls).to_have_count(8)

    def verify_glyphs(gothic):
        for button in controls.all():
            glyph = button.locator("svg .inlay")
            expect(glyph).to_have_count(1)
            assert glyph.is_visible() == gothic, button.get_attribute("title")
        face = bar.locator('[data-act="continueRun"]').evaluate("b => getComputedStyle(b).fontFamily")
        assert ("Unifraktur" in face) == gothic, face

    verify_glyphs(True)
    for width in (995, 890, 845, 740, 390, 320, 280, 1360):
        page.set_viewport_size({"width": width, "height": 900})
        clipped = controls.evaluate_all("""buttons => buttons.filter(b => {
            const r = b.getBoundingClientRect()
            return r.x < 0 || r.right > innerWidth || r.width < 24 ||
                !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        }).map(b => b.dataset.act)""")
        assert not clipped, (width, clipped)
    for theme in ("light", "blood", "blood dracula"):
        page.click('#rail [data-act="settings"]')
        page.select_option('select[data-pref="colour"]', theme)
        page.click('#modal [data-act="dismiss"]')
        verify_glyphs(theme == "blood dracula")

    for action, location in [
        ("stepIn", "math.blood:5"),
        ("stepOver", "math.blood:7"),
        ("stepOut", "main.blood:16"),
        ("continueRun", "main.blood:14"),
    ]:
        bar.locator(f'[data-act="{action}"]').click()
        expect(state).to_contain_text(location)
    expect(page.locator("#inspector .locals")).to_contain_text("Venus")
    bar.locator('[data-act="restart"]').click()
    expect(page.locator("#inspector .locals")).to_contain_text("Mercury")
    bar.locator('[data-act="stop"]').click()
    expect(state).to_have_text("Stopped")
    expect(bar.locator("#debug-commands")).to_be_hidden()


if __name__ == "__main__":
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "Bloide.html"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        try:
            page = browser.new_page(viewport={"width": 1360, "height": 900}, offline=True)
            page.set_default_timeout(7000)
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(source.resolve().as_uri())
            exercise(page)
            assert not errors, errors
        finally:
            browser.close()
    print("Gothic debugger controls, theme switching, stepping, restart and stop passed.")
