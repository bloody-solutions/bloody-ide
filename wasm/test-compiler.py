"""Run the standalone Blood app and its compiler without any network access."""

import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    output = page.locator("#output")
    health = page.locator("#health")

    def command(name):
        page.locator(f'header [data-act="{name}"]').click()

    def completed(text):
        expect(output).to_contain_text(text, timeout=60000)
        expect(health).to_have_text("Ready")

    command("run")
    completed("Finished.")
    expect(output).to_contain_text("Earth 8 min 19 s")
    expect(output).to_contain_text("Neptune 4 h 11 min 0 s")
    command("check")
    completed("Check passed.")
    command("test")
    completed("3 passed, 0 failed, 0 skipped")

    # Break in one file, step into a second file, then cancel the suspended VM.
    page.locator('[data-act="point"][data-n="14"]').click()
    command("debug")
    expect(health).to_have_text("Paused", timeout=60000)
    expect(output).to_contain_text("src/main.blood:14")
    expect(output).to_contain_text("299792")
    page.locator('#debugger [data-act="step"]').click()
    expect(output).to_contain_text("src/math.blood:5", timeout=30000)
    expect(output).to_contain_text("57900000")
    expect(page.locator("#tabs .current")).to_contain_text("math.blood")
    page.locator("#stop").click()
    expect(health).to_have_text("Stopped")
    expect(page.locator("#debugger")).to_be_hidden()

    # Start a new worker after cancellation and check the edited in-memory
    # source. The error location must resolve back to the original filename.
    sample = json.loads(page.locator("#sample").text_content())
    path = "src/catalog.blood"
    text = next(f["text"] for f in sample["files"] if f["path"] == path)
    page.locator(f'#tabs button[title="{path}"]').click()
    page.keyboard.press("Control+a")
    page.keyboard.insert_text(text.replace("Planet; 8", "Planet; 9"))
    command("check")
    expect(health).to_have_text("Failed", timeout=60000)
    expect(output).to_contain_text("type_mismatch")
    expect(output).to_contain_text("src/catalog.blood:")
    expect(page.locator(".line.issue")).to_be_visible()
    page.keyboard.press("Control+z")
    command("check")
    completed("Check passed.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        page = browser.new_page(offline=True, viewport={"width": 1400, "height": 960})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
        try:
            page.goto(args.html.resolve().as_uri())
            exercise(page)
            assert not errors, errors
        finally:
            browser.close()
    print("Offline run, check, tests, debugger, cancellation and diagnostics passed.")


if __name__ == "__main__":
    main()
