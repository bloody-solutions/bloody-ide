"""Check that the hover button and Ctrl/Cmd-click use the same symbol action."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    editor = page.locator("#editor .cm-content")
    link = page.locator("#editor .symbol-doc .doc-link")
    hits = page.locator("#matches .hit")
    key = page.keyboard

    def symbol(line, name):
        return editor.locator(".cm-line").filter(has_text=line).get_by_text(name, exact=True)

    def verify_action(target, label):
        page.mouse.move(2, 2)
        key.press("Escape")
        expect(link).to_be_hidden()
        target.hover()
        expect(link).to_contain_text(label)

    def results(name, count):
        expect(page.locator("#searchText")).to_have_value(name)
        expect(hits).to_have_count(count)
        expect(link).to_be_hidden()
        expect(page.locator("#tabs .active")).to_contain_text("main.blood")

    declaration = symbol("fn travel_time(", "travel_time")
    verify_action(declaration, "Find usages")
    link.click()
    results("travel_time", 2)
    expect(hits.filter(has_text="time = travel_time")).to_have_count(1)
    expect(hits.filter(has_text="travel_time(earth)")).to_have_count(1)

    # Reopen the action from the keyboard, then Ctrl+click the definition itself.
    page.click('#rail [data-act="files"]')
    declaration.click()
    page.mouse.move(2, 2)
    key.press("F1")
    expect(link).to_contain_text("Find usages")
    declaration.click(modifiers=["Control"])
    results("travel_time", 2)

    # Only usages in the current function belong to this parameter.
    param = symbol("fn travel_time(", "planet")
    verify_action(param, "Find usages")
    param.click(modifiers=["Meta"])
    results("planet", 1)
    expect(hits).to_contain_text("planet.distance_km")

    verify_action(symbol("let light_speed", "light_speed"), "Find usages")
    verify_action(symbol("struct TravelTime", "TravelTime"), "Find usages")
    verify_action(symbol("hours: u64", "hours"), "Find usages")
    verify_action(symbol("let total =", "light_speed"), "Go to definition")
    verify_action(symbol("let total =", "nearest_second"), "Go to definition")
    link.click()
    expect(page.locator("#tabs .active")).to_contain_text("math.blood")
    expect(page.locator("#position")).to_have_text("Ln 4, Col 4")
    key.press("Alt+ArrowLeft")
    expect(page.locator("#tabs .active")).to_contain_text("main.blood")
    reference = symbol("let time = travel_time", "travel_time")
    verify_action(reference, "Go to definition")
    reference.click(modifiers=["Control"])
    expect(page.locator("#position")).to_have_text("Ln 12, Col 4")


if __name__ == "__main__":
    source = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[1] / "Bloide.html")
    url = source if source.startswith(("http://", "https://", "file:")) else Path(source).resolve().as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        try:
            page = browser.new_page(viewport={"width": 1360, "height": 900}, offline=url.startswith("file:"))
            page.set_default_timeout(7000)
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(url)
            exercise(page)
            assert not errors, errors
        finally:
            browser.close()
    print("Declaration usage search, reference navigation, F1 and Ctrl/Cmd-click passed.")
