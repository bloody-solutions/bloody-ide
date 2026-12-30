"""Use library calls that were absent from the old in-browser guest fixtures."""

from playwright.sync_api import expect


PROGRAM = '''namespace shelf
fn label() -> str {
    let count = std.num.parse_u64("42") ?? 0u64
    std.text.join(["books", std.json.encode(count)], "=")
}

pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    std.sys.Stdio.write_out(label())?
}

test "library calls" { assert label() == "books=42" }
'''


def exercise(page):
    page.click('#menubar [data-act="File"]')
    page.click('#pop [data-act="project"]')
    page.fill("#projectName", "shelf")
    page.keyboard.press("Enter")
    editor = page.locator("#editor .cm-content")
    expect(editor).to_contain_text("namespace shelf")
    editor.focus()
    page.keyboard.press("Control+a")
    page.keyboard.insert_text(PROGRAM)
    page.keyboard.press("Escape")
    page.keyboard.press("Control+Home")
    output = page.locator("#output")
    status = page.locator("#run-state")

    def finished(message):
        expect(output).to_contain_text(message, timeout=30000)
        expect(status).to_have_text("Finished", timeout=30000)
        expect(page.locator(".runtime-badge")).to_have_text("Blood WASM")

    page.click("#run-now")
    finished("books=42")
    page.click('[data-act="runMenu"]')
    page.click('#pop [data-act="test"]')
    finished("pass  library calls")
    page.locator("#editor .cm-lineNumbers").get_by_text("4", exact=True).click()
    page.click("#debug-now")
    expect(status).to_contain_text("Paused", timeout=30000)
    expect(page.locator("#inspector .locals")).to_contain_text("42")
    page.keyboard.press("F5")
    finished("books=42")
