"""Check the Some quick fix and run generic Option code through tests and debug."""

import os
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]


def exercise(page):
    editor = page.locator("#editor .cm-content")
    mark = editor.locator(".cm-lintRange-error")
    tip = page.locator("#editor .cm-tooltip-lint")
    output = page.locator("#output")
    state = page.locator("#run-state")
    key = page.keyboard

    def replace(text):
        page.mouse.move(8, 8)
        editor.focus()
        key.press("Control+a")
        key.insert_text(text)
        key.press("Escape")
        key.press("Control+Home")

    def unbound():
        expect(mark).to_have_text("Some", timeout=30000)
        call = editor.locator(".cm-line").filter(has_text="match Some(tata)")
        expect(call.locator(".cm-lintRange-error")).to_be_visible()
        expect(page.locator("#terminal")).to_be_hidden()
        expect(output).to_have_text("")

    def corrected():
        expect(editor).to_contain_text("match Option.Some(tata)")
        expect(editor).to_contain_text(".Some(x) => x")
        expect(editor).to_contain_text("// 🩸 Some(tata)")
        expect(mark.filter(has_text="Some")).to_have_count(0)

    # Keep the existing entry point and its dependencies. Nobody calls proot.
    page.locator('#tabs .tab[title="src/math.blood"]').click()
    namespace, helpers = (ROOT / "example/src/math.blood").read_text().split("\n\n", 1)
    invalid = """fn proot<T>(tata: T) -> i32
{
    match Some(tata) {
        .Some(x) => x
        .None => 0
    }
}
"""
    replace(f"{namespace}\n\n// 🩸 Some(tata)\n{invalid}\n{helpers}")
    unbound()
    mark.hover()
    tip.get_by_role("button", name=re.compile(r"Option\.Some")).click()
    corrected()
    page.mouse.move(8, 8)
    editor.focus()
    key.press("Control+z")
    unbound()
    mark.click(button="right")
    fix = page.locator('#pop [data-act="ctxFix"]')
    expect(fix).to_contain_text("Option.Some")
    fix.click()
    corrected()
    expect(page.locator("#terminal")).to_be_hidden()

    # A compiler reply without a source path must resolve the same call,
    # even with the pattern, the comment and a different active tab.
    editor.focus()
    key.press("Control+z")
    unbound()
    page.locator('#tabs .tab[title="src/main.blood"]').click()
    page.click("#run-now")
    expect(state).to_have_text("Failed", timeout=30000)
    expect(output.locator("button.location")).to_contain_text("src/math.blood:6")
    expect(output).to_contain_text("Option.Some")
    expect(mark).to_have_text("Some")
    expect(page.locator("#diagnostics")).to_have_text("1 issue")

    # The generic version needs a fallback of type T. Test both arms and both
    # inferred and explicit type arguments through the browser interpreter.
    generic = """fn proot<T>(move tata: Option<T>, move fallback: T) -> T {
    match tata {
        .Some(x) => x
        .None => fallback
    }
}

test "generic option arms" {
    assert proot(Option.Some(42i32), 0i32) == 42i32
    assert proot<i32>(Option.None, 7i32) == 7i32
}
"""
    replace(f"{namespace}\n\n{generic}\n{helpers}")
    page.click('[data-act="runMenu"]')
    page.click('#pop [data-act="test"]')
    expect(output).to_contain_text("pass  generic option arms")
    expect(output).to_contain_text("4 passed, 0 failed")
    expect(state).to_have_text("Finished")

    # Break in the generic function called from a different file.
    page.locator("#editor .cm-lineNumbers").get_by_text("3", exact=True).click()
    page.locator('#tabs .tab[title="src/main.blood"]').click()
    replace("namespace bloide\npub fn main() { assert proot(Option.Some(42i32), 0i32) == 42i32 }")
    page.click("#debug-now")
    expect(state).to_contain_text("math.blood:3")
    expect(page.locator("#inspector .frame").first).to_contain_text("proot")
    expect(page.locator("#inspector .locals")).to_contain_text("42")
    key.press("F5")
    expect(state).to_have_text("Finished")
    expect(output).to_contain_text("Process exited with code 0")
    page.click("#run-now")
    expect(page.locator(".runtime-badge")).to_have_text("Blood WASM")
    expect(state).to_have_text("Finished", timeout=30000)
    expect(output).to_contain_text("Process exited with code 0")


if __name__ == "__main__":
    source = sys.argv[1] if len(sys.argv) > 1 else str(ROOT / "Bloide.html")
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
    print("Automatic Some diagnostics, both quick fixes, undo, generic tests and debug passed.")
