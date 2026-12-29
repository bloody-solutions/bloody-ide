"""Check formatting from the editor, including literal contents and undo."""

import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    editor = page.locator("#editor .cm-content")
    lines = editor.locator(".cm-line")
    status = page.locator("#diagnostics")
    key = page.keyboard
    # Delimiters, operators and a comment marker inside a string are all data.
    assignment = 'let msg = "  x=1,   { } //  🩸  "'
    body = [assignment, 'if msg == "" {', 'return "empty"', "}", "msg", "}"]
    source = ["namespace bloide", "", "pub fn main() -> str {", *body]

    def replace(rows):
        editor.focus()
        key.press("Control+a")
        key.insert_text("\n".join(rows))
        key.press("Escape")
        assert lines.all_text_contents() == rows

    def format_document():
        key.press("Shift+Alt+KeyF")
        page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        expect(editor).to_be_focused()

    expect(status).to_have_text("Syntax OK")
    replace(source)
    format_document()
    # Read textContent directly because Playwright text assertions collapse spaces.
    formatted = lines.all_text_contents()
    expected = [" " * n + row for n, row in zip((4, 4, 8, 4, 4, 0), body)]
    assert [row for row in formatted if row.strip()] == [source[0], source[2], *expected], formatted
    expect(status).to_have_text("Syntax OK")
    format_document()
    assert lines.all_text_contents() == formatted
    key.press("Control+z")
    assert lines.all_text_contents() == source

    editor.locator(".cm-line").filter(has_text="let msg").click(button="right")
    page.locator('#pop [data-act="ctxFormat"]').click()
    assert lines.all_text_contents() == formatted
    key.press("Control+z")
    assert lines.all_text_contents() == source

    # A normal save formats the buffer and the downloaded copy together.
    with page.expect_download() as downloaded:
        key.press("Control+s")
    assert downloaded.value.path().read_text() == "\n".join(formatted)
    assert lines.all_text_contents() == formatted
    key.press("Control+z")
    assert lines.all_text_contents() == source
    page.click('[data-act="settings"]')
    page.uncheck('[data-pref="formatOnSave"]')
    page.select_option('select[data-pref="indent"]', '2')
    page.click('#modal [data-act="dismiss"]')
    editor.focus()
    with page.expect_download() as raw:
        key.press("Control+s")
    assert raw.value.path().read_text() == "\n".join(source)
    page.click('#menubar [data-act="Edit"]')
    page.click('#pop [data-act="format"]')
    assert "  " + assignment in lines.all_text_contents()
    assert '    return "empty"' in lines.all_text_contents()

    # An incomplete block must survive formatting with its diagnostic intact.
    broken = source[:-1]
    replace(broken)
    expect(status).to_have_text("1 issue")
    format_document()
    assert lines.all_text_contents() == broken
    expect(status).to_have_text("1 issue")
    expect(editor.locator(".cm-lintRange-error").first).to_be_visible()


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
    print("Format shortcut, nested indentation, literal preservation, undo and malformed input passed.")
