"""Check readable type mismatches from the bundled Blood compiler."""

import os
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    editor = page.locator("#editor .cm-content")
    marks = editor.locator(".cm-lintRange-error")
    tip = page.locator("#editor .cm-tooltip-lint")
    status = page.locator("#diagnostics")
    link = page.locator("#output button.location")
    key = page.keyboard

    def tab(name):
        return page.locator(f'#tabs .tab[title="src/{name}.blood"]')

    def replace(text):
        page.mouse.move(8, 8)
        key.insert_text(text)
        key.press("Escape")

    def fail(name):
        page.click("#run-now")
        expect(page.locator("#run-state")).to_have_text("Failed", timeout=30000)
        expect(page.locator(".runtime-badge")).to_have_text("Blood WASM")
        expect(page.locator("#output")).to_contain_text("type_mismatch")
        expect(link).to_contain_text(f"src/{name}.blood:")
        expect(page.locator("#tabs .active")).to_contain_text(name + ".blood")
        expect(marks.first).to_be_visible()

    def details(expected, found):
        marks.first.hover()
        expect(tip).to_contain_text(re.compile("type mismatch", re.I))
        expect(tip).to_contain_text(re.compile(rf"expected.*?{expected}.*?found.*?{found}", re.I | re.S))

    def fixed():
        expect(status).to_have_text("Syntax OK")
        expect(marks).to_have_count(0)
        expect(page.locator("#tabs .has-error")).to_have_count(0)

    # Keep the eight records. Only the return annotation is wrong.
    fixed()
    tab("catalog").click()
    signature = editor.locator(".cm-line").filter(has_text="fn planets()")
    signature.get_by_text("8", exact=True).dblclick()
    replace("7")
    expect(signature).to_contain_text("[Planet; 7]")
    tab("main").click()
    fail("catalog")
    details(r"\b7\b", r"\b8\b")
    expect(marks).to_have_text("7")
    tip.get_by_role("button", name="Use length 8").click()
    expect(signature).to_contain_text("[Planet; 8]")
    fixed()

    # The same diagnostic code with eight matching items must identify
    # the incorrect field value instead of suggesting a length change.
    editor.get_by_text("57_900_000", exact=True).dblclick()
    replace("true")
    tab("main").click()
    fail("catalog")
    expect(marks).to_have_text("true")
    details("u64", "bool")
    expect(tip).to_contain_text("Planet.distance_km")
    expect(tip.get_by_role("button")).to_have_count(0)
    editor.focus()
    key.press("Control+z")
    fixed()

    # UTF-8 byte offsets must map to the literal after the non-BMP character.
    tab("main").click()
    editor.focus()
    key.press("Control+a")
    replace("namespace bloide\n// 🩸\npub fn main() -> u64 { false }")
    fail("main")
    expect(link).to_contain_text("src/main.blood:3")
    expect(marks).to_have_text("false")
    details("u64", "bool")
    page.mouse.move(8, 8)
    expect(tip).to_be_hidden()
    tab("catalog").click()
    link.click()
    expect(page.locator("#tabs .active")).to_contain_text("main.blood")
    expect(page.locator("#position")).to_have_text("Ln 3, Col 24")
    expect(marks).to_have_text("false")
    marks.dblclick()
    replace("42u64")
    expect(editor).to_contain_text("{ 42u64 }")
    fixed()
    page.click("#run-now")
    expect(page.locator("#run-state")).to_have_text("Finished", timeout=30000)
    fixed()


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
    print("Array and scalar type mismatches, hover details, navigation and correction passed.")
