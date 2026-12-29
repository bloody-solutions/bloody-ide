"""Project formatting is one undo step. Selection formatting stays local."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    editor = page.locator("#editor .cm-content")
    lines = editor.locator(".cm-line")
    key = page.keyboard
    prefix = "namespace bloide\n\n"
    main = prefix + "pub fn main()->u64{next(5)}\n"
    helper = prefix + "fn next(n:u64)->u64{n+1}\n"
    formatted_main = prefix + "pub fn main() -> u64 {\n    next(5)\n}\n"
    formatted_helper = prefix + "fn next(n: u64) -> u64 {\n    n + 1\n}\n"

    def check(text):
        # Preserve whitespace, including a possible final empty line.
        actual = "\n".join(lines.all_text_contents())
        assert actual == text, (text, actual)

    def replace(text):
        editor.focus()
        key.press("Control+a")
        key.insert_text(text)
        key.press("Escape")
        check(text)

    def switch(name):
        page.locator(f'#tabs .tab[title="src/{name}.blood"]').click()
        expect(page.locator("#tabs .active")).to_contain_text(name + ".blood")
        expect(editor).to_be_focused()

    def command(action):
        page.click('#menubar [data-act="Edit"]')
        page.click(f'#pop [data-act="{action}"]')
        expect(page.locator("#modal")).to_be_hidden()
        expect(editor).to_be_focused()

    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    replace(main)
    switch("math")
    replace(helper)
    command("formatProject")
    check(formatted_helper)
    switch("main")
    check(formatted_main)

    # Undo from the other tab and redo from the original one.
    key.press("Control+z")
    check(main)
    switch("math")
    check(helper)
    key.press("Control+Shift+KeyZ")
    check(formatted_helper)
    switch("main")
    check(formatted_main)

    # End the selection at column one of the following line. Neither that
    # line nor the preceding assignment, signature or EOF should change.
    before = prefix + "pub fn main()->u64{\nlet before=1u64\n"
    selected = "let score=before+1\nlet result=score+4\n"
    after = "result+0\n}"
    replace(before + selected + after)
    key.press("Control+Home")
    for _ in range(before.count("\n")):
        key.press("ArrowDown")
    for _ in range(selected.count("\n")):
        key.press("Shift+ArrowDown")
    expect(page.locator("#position")).to_have_text(f"Ln 7, Col 1 ({len(selected)})")
    command("formatSelection")
    check(before + "    let score = before + 1\n    let result = score + 4\n" + after)
    key.press("Control+z")
    check(before + selected + after)
    switch("math")
    check(formatted_helper)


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
    print("Format project, cross-tab undo and redo, and selection boundaries passed.")
