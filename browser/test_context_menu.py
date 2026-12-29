"""Exercise the editor and outline context menus in packaged Bloide."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    editor = page.locator("#editor .cm-content")
    popup = page.locator("#pop")
    tab = page.locator("#tabs .active")
    key = page.keyboard
    symbol = editor.get_by_text("travel_time", exact=True).first
    reference = editor.get_by_text("nearest_second", exact=True).first
    outline = page.locator("#outline button[data-symbol]").filter(has_text="travel_time")
    doc = page.locator("#editor .symbol-doc")

    def item(action):
        return popup.locator(f'button[data-act="{action}"]')

    def menu(target):
        target.click(button="right")
        expect(popup).to_be_visible()
        expect(item("ctxUsages")).to_be_visible()
        assert popup.evaluate("""el => {
            const r = el.getBoundingClientRect()
            return r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
        }""")

    def command(target, action):
        menu(target)
        item(action).click()
        expect(popup).to_be_hidden()

    # Keep copy commands local to the test page.
    page.evaluate("""() => Object.defineProperty(navigator, "clipboard", {
        value: {async writeText(text) {this.text = text}, async readText() {return this.text}}
    })""")
    symbol.hover()
    expect(doc).to_be_visible()
    menu(symbol)
    expect(item("ctxDefinition")).to_have_count(0)
    expect(popup.locator("button").first).to_have_text("Find usages")
    expect(doc).to_be_hidden()
    key.press("Escape")
    expect(popup).to_be_hidden()
    menu(symbol)
    page.mouse.click(4, 4)
    expect(popup).to_be_hidden()

    command(reference, "ctxDefinition")
    expect(tab).to_contain_text("math.blood")
    expect(page.locator("#position")).to_contain_text("Ln 4,")
    key.press("Alt+ArrowLeft")
    expect(tab).to_contain_text("main.blood")
    command(symbol, "ctxHelp")
    expect(doc).to_contain_text("Convert a planet's distance")
    key.press("Escape")
    expect(doc).to_be_hidden()

    command(symbol, "ctxName")
    copied = page.evaluate("navigator.clipboard.readText()")
    assert copied == "travel_time", copied
    command(outline, "ctxQualified")
    qualified = page.evaluate("navigator.clipboard.readText()")
    assert qualified == "bloide.travel_time", qualified

    points = page.locator("#editor .cm-lineNumbers .breakpoint")
    command(reference, "ctxBreakpoint")
    expect(points).to_have_text("14")
    command(reference, "ctxBreakpoint")
    expect(points).to_have_count(0)

    symbol.click()
    key.press("Shift+F10")
    expect(item("ctxUsages")).to_be_visible()
    key.press("ArrowDown")
    expect(popup.locator("button:focus")).to_have_count(1)
    key.press("Escape")
    expect(popup).to_be_hidden()
    expect(editor).to_be_focused()

    # Preserve the existing file menu and keep it separate from symbol actions.
    page.locator('#tree [title="src/main.blood"]').click(button="right")
    expect(item("renameOne")).to_be_visible()
    expect(item("ctxDefinition")).to_have_count(0)
    key.press("Escape")
    command(outline, "ctxUsages")
    expect(page.locator("#matches .hit mark").first).to_have_text("travel_time")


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
    print("Editor, outline and file context menus passed.")
