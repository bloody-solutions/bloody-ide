"""Verify source ranges, hover messages and navigation for Blood errors."""

import os
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    editor = page.locator("#editor .cm-content")
    mark = editor.locator(".cm-lintRange-error")
    status = page.locator("#diagnostics")
    output = page.locator("#output")
    location = output.locator("button.location")
    position = page.locator("#position")
    key = page.keyboard

    def run_failure():
        page.click("#run-now")
        expect(page.locator("#run-state")).to_have_text("Failed", timeout=30000)
        expect(output).to_contain_text("Process exited with code 1")
        expect(output).not_to_contain_text("portable bundle")
        expect(location).to_be_visible()

    def fixed():
        expect(mark).to_have_count(0)
        expect(status).to_have_text("Syntax OK")
        expect(page.locator("#tabs .has-error")).to_have_count(0)

    # A valid declaration can still leave package.blood without an entry.
    fixed()
    editor.focus()
    key.press("Control+End")
    editor.get_by_text("main", exact=True).dblclick()
    page.mouse.move(8, 8)
    key.insert_text("man")
    key.press("Escape")
    expect(editor).to_contain_text("pub fn man()")
    expect(mark).to_have_text("man")
    expect(status).not_to_have_text("Syntax OK")
    mark.hover()
    expect(page.locator(".cm-tooltip-lint")).to_contain_text("main")

    run_failure()
    expect(location).to_contain_text("src/main.blood:33")
    expect(output).not_to_contain_text("Unsupported in Blood WASM")
    # A terminal link should reveal the right file even after switching tabs.
    page.locator("#tabs .tab").filter(has_text="catalog.blood").click()
    expect(page.locator("#tabs .active")).to_contain_text("catalog.blood")
    expect(page.locator("#tabs .has-error")).to_contain_text("main.blood")
    location.click()
    expect(page.locator("#tabs .active")).to_contain_text("main.blood")
    # Wait for the browser to restore the reattached editor's DOM selection.
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    expect(position).to_have_text("Ln 33, Col 8")
    expect(mark).to_have_text("man")

    editor.focus()
    key.press("Control+Home")
    expect(position).to_contain_text("Ln 1,")
    status.click()
    issue = page.locator("#problems .diagnostic")
    expect(issue).to_contain_text("main")
    issue.click()
    expect(position).to_have_text("Ln 33, Col 8")
    status.click()
    mark.hover()
    page.locator(".cm-tooltip-lint .cm-diagnosticAction").filter(has_text="Rename to main").click()
    expect(editor).to_contain_text("pub fn main()")
    fixed()

    # The WASM compiler reports the unknown name, not the matching text in
    # an earlier comment. A non-BMP character also exercises editor offsets.
    editor.focus()
    key.press("Control+a")
    key.insert_text("namespace bloide\n// 🩸 mystery\npub fn main() -> u64 { mystery }\n")
    key.press("Escape")
    run_failure()
    expect(output).to_contain_text(re.compile("unbound[_ ]name", re.I))
    expect(location).to_contain_text("src/main.blood:3")
    expect(mark).to_have_text("mystery")
    marked_line = editor.locator(".cm-line").filter(has=page.locator(".cm-lintRange-error"))
    expect(marked_line).to_contain_text("fn main")
    expect(status).not_to_have_text("Syntax OK")
    mark.dblclick()
    key.insert_text("42u64")
    key.press("Escape")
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
    print("Inline entry and compiler errors, hover, navigation and correction passed.")
