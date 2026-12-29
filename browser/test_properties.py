"""Run typed properties and seeded tests through Bloide's packaged worker."""

from playwright.sync_api import expect


CASES = """namespace checks
test "seeds" (seed: u64, x: i32, b: bool, bytes: [u8; 3]) {
    assert seed < 8u64
}
@seed(42)
@trials(12)
prop "counterexample" (x: u8) { assert x == 0u8 }
@trials(6)
prop "positive" (x: i32) where x > 0i32 { assert x > 0i32 }
@skip("later")
prop "skip" (x: i32) { assert false }
test "last" { assert true }
"""


def exercise(page):
    page.click('#menubar [data-act="File"]')
    page.click('#pop [data-act="project"]')
    page.fill("#projectName", "checks")
    page.keyboard.press("Enter")
    editor = page.locator("#editor .cm-content")
    expect(editor).to_contain_text("namespace checks")

    def run(text):
        editor.focus()
        page.keyboard.press("Control+a")
        page.keyboard.insert_text(text)
        page.keyboard.press("Escape")
        page.click('[data-act="runMenu"]')
        page.click('#pop [data-act="test"]')
        expect(page.locator(".runtime-badge")).to_have_text("Blood WASM")

    output = page.locator("#output")
    run(CASES)
    expect(output).to_contain_text("3 passed, 1 failed, 1 skipped", timeout=30000)
    expect(output).to_contain_text("pass  seeds · 8 cases")
    expect(output).to_contain_text("pass  positive · 6 trials")
    expect(output).to_contain_text("2 trials · seed 42")
    expect(output).to_contain_text("bt1_21_checks.counterexample_42_1")
    output.locator("button.location").filter(has_text="src/main.blood:7").first.click()
    expect(page.locator("#position")).to_contain_text("Ln 7,")
    run(CASES.replace("x == 0u8", "x <= 255u8"))
    expect(output).to_contain_text("4 passed, 0 failed, 1 skipped", timeout=30000)
    expect(output).to_contain_text("pass  counterexample · 12 trials")
    expect(page.locator("#run-state")).to_have_text("Finished")
