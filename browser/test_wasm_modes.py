"""Verify that tests and debugging use Blood's compiler and VM in the browser."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


MAIN = """namespace ratings
trait Rating { fn rate(x: Self) -> i32 }
impl Rating for i32 { fn rate(x: i32) -> i32 { x + 1i32 } }
fn score<T: Rating>(x: T) -> i32 { Rating.rate(x) }
enum Box<T> { Item(T) }
fn unbox<T>(move item: Box<T>) -> T { match item { .Item(y) => y } }
fn identity<T>(move x: T) -> T { x }
pub fn main() { assert score(unbox(Box.Item(identity(41i32)))) == 42i32 }
"""
TEST = """namespace ratings
test "boxed rating" { assert score(unbox(Box.Item(identity(41i32)))) == 42i32 }
"""


def exercise(page):
    editor = page.locator("#editor .cm-content")
    key = page.keyboard
    status = page.locator("#run-state")
    output = page.locator("#output")
    badge = page.locator(".runtime-badge")
    main = page.locator('#tabs .tab[title="src/main.blood"]')

    def replace(text):
        editor.focus()
        key.press("Control+a")
        key.insert_text(text)
        key.press("Escape")
        key.press("Control+Home")

    def tests():
        page.click('[data-act="runMenu"]')
        page.click('#pop [data-act="test"]')
        expect(badge).to_have_text("Blood WASM")

    def failure(reason, location):
        expect(status).to_have_text("Failed", timeout=30000)
        expect(badge).to_have_text("Blood WASM")
        expect(output).to_contain_text(reason)
        if reason == "non_exhaustive_match":
            expect(output).to_contain_text("Blank")
        if reason == "trait_impl":
            expect(output).to_contain_text("Rating")
        link = output.locator("button.location").filter(has_text=location).first
        link.click()
        path, line = location.split(":")
        expect(page.locator("#tabs .tab.active")).to_have_attribute("title", path)
        expect(page.locator("#position")).to_contain_text(f"Ln {line},")

    page.click('#menubar [data-act="File"]')
    page.click('#pop [data-act="project"]')
    page.fill("#projectName", "ratings")
    key.press("Enter")
    expect(editor).to_contain_text("namespace ratings")
    replace(MAIN)
    page.click('#tabs [data-act="new"]')
    page.fill("#answer", "tests/rating.blood")
    key.press("Enter")
    replace(TEST)

    tests()
    expect(status).to_have_text("Finished", timeout=30000)
    expect(output).to_contain_text("pass  boxed rating")
    expect(output).to_contain_text("1 passed, 0 failed")

    # This trait error only exists in the test unit. Debug must still run main.
    replace(TEST.replace("41i32", "true"))
    tests()
    failure("trait_impl", "tests/rating.blood:2")
    main.click()
    gutter = page.locator("#editor .cm-lineNumbers")
    for line in ("4", "6", "7"):
        gutter.get_by_text(line, exact=True).click()
    page.click("#debug-now")
    # Nested calls evaluate from the inside out. The VM retains the enum
    # payload, then passes its unboxed value to the constrained function.
    for line, name in ((7, "identity"), (6, "unbox"), (4, "score")):
        expect(status).to_contain_text(f"main.blood:{line}", timeout=30000)
        expect(badge).to_have_text("Blood WASM")
        expect(page.locator("#inspector .frame").first).to_contain_text(name)
        expect(page.locator("#inspector .locals")).to_contain_text("41")
        if name == "unbox":
            expect(page.locator("#inspector .locals")).to_contain_text("Item")
        key.press("F5")
    expect(status).to_have_text("Finished", timeout=30000)
    expect(output).to_contain_text("Process exited with code 0")

    page.locator('#tabs .tab[title="tests/rating.blood"]').click()
    replace(TEST)
    main.click()
    replace(MAIN.replace("41i32", "true"))
    page.click("#debug-now")
    failure("trait_impl", "src/main.blood:8")

    # Neither mode should silently retry a rejected program in the interpreter.
    for changed, reason, line in (
        (MAIN.replace("Item(T) }", "Item(T), Blank }"), "non_exhaustive_match", 6),
        (MAIN.replace("move x: T", "x: T"), "moved_read_param", 7),
        (MAIN.replace("-> T { x }", "-> T { let y = move x; x }"), "use_after_move", 7),
    ):
        replace(changed)
        page.click("#debug-now")
        failure(reason, f"src/main.blood:{line}")
        tests()
        failure(reason, f"src/main.blood:{line}")


if __name__ == "__main__":
    source = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[1] / "Bloide.html")
    url = source if source.startswith(("http://", "https://", "file:")) else Path(source).resolve().as_uri()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        try:
            page = browser.new_page(viewport={"width": 1360, "height": 900}, offline=url.startswith("file:"))
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(url)
            exercise(page)
            assert not errors, errors
        finally:
            browser.close()
    print("Blood WASM test execution, generic debugging, trait and move diagnostics passed.")
