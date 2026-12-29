"""Check that editing alone reports and clears a Blood type mismatch."""

import os
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    editor = page.locator("#editor .cm-content")
    mark = editor.locator(".cm-lintRange-error")
    tip = page.locator("#editor .cm-tooltip-lint")
    status = page.locator("#diagnostics")
    position = page.locator("#position")
    catalog = page.locator('#tabs .tab[title="src/catalog.blood"]')
    venus = editor.locator(".cm-line").filter(has_text="Venus")
    key = page.keyboard

    def quiet():
        expect(editor).to_be_focused()
        expect(page.locator("#terminal")).to_be_hidden()
        expect(page.locator("#output")).to_have_text("")
        expect(page.locator("#tabs .active")).to_contain_text("catalog.blood")

    def clean():
        expect(status).to_have_text("Syntax OK", timeout=30000)
        expect(mark).to_have_count(0)
        expect(page.locator("#tabs .has-error")).to_have_count(0)
        expect(venus).to_be_visible()
        quiet()

    catalog.click()
    clean()
    venus.click()
    page.mouse.move(8, 8)
    key.press("Control+Shift+KeyK")
    expect(venus).to_have_count(0)
    expect(editor).to_contain_text("fn planets() -> [Planet; 8]")
    after_delete = position.inner_text()

    # Do not invoke Run, Check, or open Problems. A background result should
    # annotate the length without moving the caret away from the edited line.
    expect(mark).to_have_text("8", timeout=30000)
    expect(status).to_have_text("1 issue")
    expect(position).to_have_text(after_delete)
    quiet()
    mark.hover()
    expect(tip).to_contain_text(re.compile(r"expected.*?\b8\b.*?found.*?\b7\b", re.I | re.S))
    expect(tip.get_by_role("button", name="Use length 7")).to_be_visible()
    quiet()

    page.mouse.move(8, 8)
    key.press("Control+z")
    clean()
    expect(tip).to_be_hidden()
    # Restoring a cached editor must not revive the previous diagnostics.
    page.locator('#tabs .tab[title="src/main.blood"]').click()
    catalog.click()
    clean()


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
    print("Automatic type checking, focus, quiet terminal and stale diagnostic cleanup passed.")
