"""Check the editor's Back and Forward controls and shared navigation history."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    back = page.locator('#tabTools [data-act="back"]')
    forward = page.locator('#tabTools [data-act="forward"]')
    active = page.locator("#tabs .active")
    editor = page.locator("#editor .cm-content")
    position = page.locator("#position")
    key = page.keyboard

    def controls(can_go_back, can_go_forward):
        for button, enabled in ((back, can_go_back), (forward, can_go_forward)):
            expect(button).to_be_visible()
            if enabled:
                expect(button).to_be_enabled()
            else:
                expect(button).to_be_disabled()

    def at(name, where=None):
        expect(active).to_have_attribute("title", f"src/{name}.blood")
        expect(editor).to_be_focused()
        if where:
            expect(position).to_have_text(where)

    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    at("main")
    start = position.inner_text()
    controls(False, False)
    page.click('#tabs .tab[title="src/catalog.blood"] [data-file]')
    at("catalog")
    controls(True, False)
    page.click('#tree [title="src/math.blood"]')
    at("math")
    back.click()
    at("catalog")
    controls(True, True)
    key.press("Alt+ArrowLeft")
    at("main", start)
    controls(False, True)
    forward.click()
    at("catalog")
    key.press("Alt+ArrowRight")
    at("math")
    controls(True, False)

    # A same-file outline jump after going back must discard the previous future.
    back.click()
    back.click()
    at("main", start)
    controls(False, True)
    page.locator("#outline [data-symbol]").filter(has_text="describe").click()
    at("main", "Ln 24, Col 4")
    controls(True, False)
    back.click()
    at("main", start)
    controls(False, True)
    forward.click()
    at("main", "Ln 24, Col 4")

    # Return to the clicked reference, even though the caret was on another line.
    editor.get_by_text("nearest_second", exact=True).first.click(modifiers=["Control"])
    at("math", "Ln 4, Col 4")
    key.press("Alt+ArrowLeft")
    at("main", "Ln 14, Col 17")
    controls(True, True)
    forward.click()
    at("math", "Ln 4, Col 4")
    controls(True, False)

    # A search result is a range. Restoring just its cursor would lose the match.
    key.press("Control+Shift+KeyF")
    page.locator("#searchText").fill("Mercury")
    page.locator("#matches .hit").filter(has_text="Mercury").click()
    at("catalog", "Ln 14, Col 32 (7)")
    back.click()
    at("math", "Ln 4, Col 4")
    key.press("Alt+ArrowRight")
    at("catalog", "Ln 14, Col 32 (7)")
    page.wait_for_function("() => getSelection().toString() === 'Mercury'")
    controls(True, False)

    # Closing a tab preserves its place and its unsaved text.
    back.click()
    key.press("Control+Home")
    key.insert_text("// heading\n")
    forward.click()
    at("catalog", "Ln 14, Col 32 (7)")
    back.click()
    at("math", "Ln 2, Col 1")
    back.click()
    at("main", "Ln 14, Col 17")
    page.click('#tabs .tab[title="src/math.blood"] .close')
    forward.click()
    at("math", "Ln 2, Col 1")

    # A removed file can never be reopened with Forward.
    page.click('#rail [data-act="files"]')
    page.click('#tree [title="src/catalog.blood"]', button="right")
    page.click('#pop [data-act="remove"]')
    page.click("#confirm")
    controls(True, False)

    # Inserting a line before a saved position moves the target with the text.
    key.press("Control+g")
    page.fill("#answer", "8")
    key.press("Enter")
    at("math", "Ln 8, Col 1")
    back.click()
    at("math", "Ln 2, Col 1")
    key.press("Control+Home")
    key.insert_text("// another heading\n")
    forward.click()
    at("math", "Ln 9, Col 1")


if __name__ == "__main__":
    source = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[1] / "Bloide.html")
    url = source if source.startswith(("http://", "https://", "file:")) else Path(source).resolve().as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        try:
            page = browser.new_page(viewport={"width": 1360, "height": 900}, offline=url.startswith("file:"))
            page.set_default_timeout(10000)
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(url)
            exercise(page)
            assert not errors, errors
        finally:
            browser.close()
    print("Navigation controls, history branching, definitions and search selections passed.")
