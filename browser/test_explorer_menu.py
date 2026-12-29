"""Right-click the Explorer and tabs in a packaged Bloide build."""

import os
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    popup = page.locator("#pop")
    answer = page.locator("#answer")
    tabs = page.locator("#tabs .tab")
    editor = page.locator("#editor .cm-content")
    key = page.keyboard

    def folder(path):
        return page.locator(f'#tree [data-dir="{path}"]')

    def file(path):
        return page.locator(f'#tree [data-file][title="{path}"]')

    def tab(path):
        return page.locator(f'#tabs .tab[title="{path}"]')

    def item(label):
        pattern = re.compile(r"^" + re.escape(label) + r"(?:…|\.\.\.)?$", re.I)
        return popup.locator("button").filter(has=page.locator("span").filter(has_text=pattern))

    def observe():
        # A visible custom popup alone does not ensure the browser menu was cancelled.
        page.evaluate("""() => {
            window.addEventListener("contextmenu", e => window.lastContext = e, true);
            Object.defineProperty(navigator, "clipboard", {
                value: {async writeText(value) { window.copiedPath = value }}
            });
        }""")

    def opened():
        assert page.evaluate("window.lastContext?.defaultPrevented"), "Browser menu not suppressed"
        expect(popup).to_be_visible()
        assert popup.evaluate("""el => {
            const r = el.getBoundingClientRect();
            return r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        }""")

    def menu(target):
        page.evaluate("window.lastContext = null")
        target.click(button="right")
        opened()

    def dismiss():
        key.press("Escape")
        expect(popup).to_be_hidden()

    def select(label):
        item(label).click()
        expect(popup).to_be_hidden()

    def submit(path):
        answer.fill(path)
        answer.press("Enter")
        expect(answer).to_be_hidden()

    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    observe()
    src = folder("src")
    main = file("src/main.blood")
    # Target the nested label, as in a pointer click on the visible folder name.
    menu(src.locator("span"))
    for label in ("New file", "New folder", "Rename", "Copy relative path", "Remove from workspace"):
        expect(item(label)).to_be_visible()
    expect(main).to_be_visible()
    select("Copy relative path")
    assert page.evaluate("window.copiedPath") == "src"
    src.focus()
    key.press("Shift+F10")
    expect(item("New file")).to_be_visible()
    key.press("ArrowDown")
    expect(popup.locator("button:focus")).to_have_count(1)
    dismiss()
    menu(src)
    select("Collapse folder")
    expect(main).to_be_hidden()
    menu(src)
    select("Expand folder")
    expect(main).to_be_visible()

    menu(folder(""))
    expect(item("New folder")).to_be_visible()
    expect(item("Remove from workspace")).to_have_count(0)
    dismiss()
    # The tree can shrink to the exact height of its rows, leaving no bare
    # surface to click. Exercise the tree itself as well as the real gap.
    page.evaluate("window.lastContext = null")
    page.locator("#tree").dispatch_event("contextmenu", {"button": 2, "cancelable": True})
    opened()
    expect(item("New folder")).to_be_visible()
    dismiss()
    # Depending on the theme this background can be the tree or its spacer.
    x, y = page.locator("#tree .node").last.evaluate("""el => {
        const r = el.getBoundingClientRect();
        return [r.left + 18, r.bottom + 8];
    }""")
    page.evaluate("window.lastContext = null")
    page.mouse.click(x, y, button="right")
    opened()
    expect(item("New file")).to_be_visible()
    page.mouse.click(4, 4)
    expect(popup).to_be_hidden()

    menu(src)
    select("New folder")
    expect(answer).to_have_value(re.compile("^src/"))
    submit("src/orbit")
    orbit = folder("src/orbit")
    expect(orbit).to_be_visible()
    page.wait_for_function("localStorage.getItem('bloide.project.1')?.includes('src/orbit')")
    page.reload()
    expect(orbit).to_be_visible()
    observe()
    menu(orbit)
    select("New file")
    expect(answer).to_have_value(re.compile("^src/orbit/"))
    submit("src/orbit/path.blood")
    expect(tab("src/orbit/path.blood")).to_be_visible()
    editor.focus()
    key.insert_text("// keep this unsaved edit")
    menu(orbit)
    select("Rename")
    answer.fill("src/main.blood")
    answer.press("Enter")
    expect(page.locator("#err")).not_to_have_text("")
    expect(answer).to_be_visible()
    submit("src/survey")
    expect(orbit).to_have_count(0)
    expect(tab("src/survey/path.blood")).to_be_visible()
    expect(editor).to_contain_text("keep this unsaved edit")
    menu(file("src/survey/path.blood"))
    expect(popup.locator('[data-act="renameOne"]')).to_be_visible()
    select("Copy relative path")
    assert page.evaluate("window.copiedPath") == "src/survey/path.blood"

    survey = folder("src/survey")
    menu(survey)
    select("Remove from workspace")
    expect(page.locator("#confirm")).to_be_visible()
    key.press("Escape")
    expect(survey).to_be_visible()
    expect(editor).to_contain_text("keep this unsaved edit")
    menu(survey)
    select("Remove from workspace")
    page.click("#confirm")
    expect(survey).to_have_count(0)
    expect(tab("src/survey/path.blood")).to_have_count(0)
    expect(main).to_be_visible()

    # Tab commands act on the right-clicked tab even if another tab is active.
    main.click()
    catalog = tab("src/catalog.blood")
    menu(catalog)
    select("Close tabs to the right")
    expect(tabs).to_have_count(2)
    expect(tab("src/math.blood")).to_have_count(0)
    menu(catalog)
    select("Close tab")
    expect(catalog).to_have_count(0)
    file("src/math.blood").click()
    menu(tab("src/main.blood"))
    select("Close other tabs")
    expect(tabs).to_have_count(1)
    expect(page.locator("#tabs .active")).to_contain_text("main.blood")
    expect(file("src/math.blood")).to_be_visible()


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
    print("Explorer, folder, file and tab menu checks passed.")
