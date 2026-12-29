"""Rename Blood symbols in open, cached and unopened project files."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    editor = page.locator("#editor .cm-content")
    answer = page.locator("#modal #answer")
    rename = page.locator('#pop [data-act="ctxRename"]')
    key = page.keyboard
    main = "src/main.blood"
    maths = "src/math.blood"
    tests = "tests/bloide_tests.blood"

    def tab(path):
        return page.locator(f'#tabs .tab[title="{path}"]')

    def symbol(line, name):
        return editor.locator(".cm-line").filter(has_text=line).get_by_text(name, exact=True)

    def snapshot():
        expect(page.locator("#local")).to_contain_text("Saved locally")
        files = page.evaluate("JSON.parse(localStorage['bloide.project.1']).files")
        return {file["path"]: file["text"] for file in files}

    def verify():
        actual = snapshot()
        assert actual.keys() == expected.keys()
        for path, text in expected.items():
            assert actual[path] == text, (path, actual[path], text)

    def start(line, name):
        symbol(line, name).click()
        key.press("F2")
        expect(answer).to_have_value(name)
        expect(answer).to_be_focused()

    def submit(name):
        answer.fill(name)
        answer.press("Enter")
        expect(answer).to_be_hidden()
        expect(editor).to_be_focused()

    # Keep a detached live editor for the definition in math.blood. The tests
    # file remains unopened until all renames have completed.
    tab(maths).click()
    tab(main).click()
    expect(tab(tests)).to_have_count(0)
    expected = snapshot()
    extra = (
        '// travel_time and nearest_second\n'
        'fn travel_time_label() -> str {\n    "travel_time nearest_second"\n}\n'
    )
    editor.focus()
    key.press("Control+End")
    key.insert_text(extra)
    key.press("Control+Home")
    expected[main] += extra
    start("fn travel_time(", "travel_time")
    for bad in ("not-a-name", "fn", "describe"):
        answer.fill(bad)
        answer.press("Enter")
        expect(page.locator("#modal #err")).not_to_have_text("")
        expect(answer).to_be_visible()
    key.press("Escape")
    expect(answer).to_be_hidden()
    verify()

    start("fn travel_time(", "travel_time")
    submit("flight_time")
    before = expected.copy()
    expected[main] = expected[main].replace("travel_time", "flight_time", 2)
    expected[tests] = expected[tests].replace("travel_time", "flight_time")
    expect(symbol("fn flight_time(", "flight_time")).to_be_visible()
    verify()
    key.press("Control+z")
    expect(symbol("fn travel_time(", "travel_time")).to_be_visible()
    assert snapshot() == before
    key.press("Control+Shift+KeyZ")
    expect(symbol("fn flight_time(", "flight_time")).to_be_visible()
    verify()

    # Right-click a usage while the caret is on another symbol.
    symbol("let total =", "nearest_second").click(button="right")
    expect(rename).to_contain_text("Rename symbol")
    rename.click()
    expect(answer).to_have_value("nearest_second")
    submit("round_time")
    expected[main] = expected[main].replace("nearest_second", "round_time", 1)
    for path in (maths, tests):
        expected[path] = expected[path].replace("nearest_second", "round_time")
    verify()
    symbol("let total =", "round_time").click(modifiers=["Control"])
    expect(page.locator("#tabs .active")).to_contain_text("math.blood")
    expect(symbol("fn round_time(", "round_time")).to_be_visible()
    tab(main).click()

    # Other parameters and loop variables named planet must stay untouched.
    start("fn flight_time(", "planet")
    submit("body")
    expected[main] = expected[main].replace("flight_time(planet:", "flight_time(body:").replace(
        "planet.distance_km", "body.distance_km"
    )
    verify()

    # A field rename includes constructors, interpolation and access on a call
    # result, but not the local "seconds" in math.blood or the doc comment.
    start("seconds: u64", "seconds")
    submit("secs")
    expected[main] = expected[main].replace("seconds:", "secs:").replace(".seconds", ".secs")
    expected[tests] = expected[tests].replace(".seconds", ".secs")
    verify()

    # Calls within interpolated expressions are code, unlike literal text.
    start("fn describe(", "describe")
    submit("format_planet")
    for path in (main, tests):
        expected[path] = expected[path].replace("describe(", "format_planet(")
    verify()
    expect(tab(tests)).to_have_count(0)
    page.click('#tree [data-dir="tests"]')
    page.click(f'#tree [title="{tests}"]')
    expect(editor).to_contain_text("flight_time(earth)")
    expect(editor).to_contain_text("round_time(15, 10)")
    expect(editor).to_contain_text("format_planet(neptune)")
    page.reload()
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    verify()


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
    print("F2, context-menu rename, project undo/redo, scope and persistence passed.")
