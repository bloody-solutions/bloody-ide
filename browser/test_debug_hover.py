"""Verify that Blood hovers follow paused values, scope, and frame selection."""

import argparse
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def hover_word(page, line, name):
    # Interpolations can be one highlighted span. Aim at the actual identifier.
    page.mouse.move(8, 8)
    page.keyboard.press("Escape")
    expect(page.locator(".cm-tooltip .symbol-doc")).to_be_hidden()
    line.scroll_into_view_if_needed()
    x, y = line.evaluate("""(line, word) => {
        const nodes = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
        const pattern = new RegExp('\\\\b' + word + '\\\\b')
        while (nodes.nextNode()) {
            const node = nodes.currentNode, i = node.data.search(pattern)
            if (i < 0) continue
            const range = new Range()
            range.setStart(node, i)
            range.setEnd(node, i + word.length)
            const r = range.getBoundingClientRect()
            return [r.x + r.width / 2, r.y + r.height / 2]
        }
        throw Error('Missing word ' + word)
    }""", name)
    page.mouse.move(x, y)


def exercise(page):
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    page.locator("#editor .cm-scroller").evaluate("el => el.scrollTop = el.scrollHeight")
    page.locator(".cm-lineNumbers").get_by_text("39", exact=True).click()
    page.click("#debug-now")
    state = page.locator("#run-state")
    paused = page.locator(".paused-line")
    declaration = page.locator("#editor .cm-line").filter(has_text="for planet in")
    value = page.locator(".cm-tooltip .debug-value")
    card = page.locator(".cm-tooltip .symbol-doc")
    expect(state).to_contain_text("main.blood:39")
    expect(paused).to_contain_text("describe(planet)")
    for line in (declaration, paused):
        hover_word(page, line, "planet")
        expect(value).to_contain_text("Mercury")
        expect(value).to_contain_text("57900000")
        expect(card).to_contain_text("Find usages" if line is declaration else "Go to definition")

    for name in ("Venus", "Earth"):
        page.keyboard.press("F5")
        expect(page.locator("#inspector .locals")).to_contain_text(name)
        # A stationary pointer tracks the next iteration without a second hover.
        expect(value).to_contain_text(name)
        hover_word(page, declaration, "planet")
        expect(value).to_contain_text(name)
    expect(value).to_contain_text("149600000")

    # Follow the same value through another file, then inspect the caller.
    for key, where in [("F11", "main.blood:25"), ("F11", "main.blood:13"),
                       ("F10", "main.blood:14"), ("F11", "math.blood:5")]:
        page.keyboard.press(key)
        expect(state).to_contain_text(where)
    hover_word(page, paused, "speed")
    expect(value).to_contain_text("299792")
    description = card.locator(".doc-description")
    expect(description).to_have_text("Parameter of nearest_second.")
    owner = description.locator("code .tok3")
    expect(owner).to_have_text("nearest_second")
    function = page.locator("#editor .cm-content .tok3").filter(has_text="nearest_second")
    expect(owner).to_have_css("color", function.evaluate("el => getComputedStyle(el).color"))
    page.locator("#inspector .frame").nth(1).click()
    expect(paused).to_contain_text("nearest_second")
    hover_word(page, paused, "distance_km")
    expect(value).to_contain_text("149600000")
    expect(value).not_to_contain_text("299792")

    page.keyboard.press("Shift+F5")
    expect(state).to_have_text("Stopped")
    expect(value).to_have_count(0)
    hover_word(page, page.locator("#editor .cm-line").filter(has_text="let total ="), "distance_km")
    expect(card).to_contain_text("Average distance from the Sun")
    expect(value).to_have_count(0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path, nargs="?", default=Path(__file__).resolve().parents[1] / "Bloide.html")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        try:
            page = browser.new_page(viewport={"width": 1450, "height": 920}, offline=True)
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(args.html.resolve().as_uri())
            exercise(page)
            assert not errors, errors
        finally:
            browser.close()
    print("Paused hover, interpolation, stepping, stack frame and stop checks passed.")


if __name__ == "__main__":
    main()
