"""Exercise the shipped editor in Chromium, optionally with its local compiler launcher."""

import argparse
from contextlib import contextmanager
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ECHO = r'''namespace echo

pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    std.sys.Stdio.write_out("Ready for input\n")?
    let buf = std.bytes.Bytes.new()
    let n = std.sys.Stdio.read_in(mut buf)?
    std.sys.Stdio.eprintln("Read $n bytes")
    std.sys.Stdio.write_out(buf.view_of())?
}
'''


@contextmanager
def launcher():
    with subprocess.Popen(
        [sys.executable, "-B", str(ROOT / "bloide.py"), "--no-browser"],
        cwd=ROOT, stdout=subprocess.PIPE, text=True,
    ) as process:
        try:
            for line in process.stdout:
                if line.startswith("http://127.0.0.1:"):
                    yield line.strip()
                    return
            raise RuntimeError("The launcher exited before serving Bloide. Is Blood installed?")
        finally:
            process.terminate()
            try:
                process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                process.kill()


def check_example(page, native):
    output = page.locator("#output")
    state = page.locator("#run-state")
    page.click("#run-now")
    expect(output.locator(".term-command")).to_contain_text("$ blood run --offline" if native else "Offline")
    expect(output).to_contain_text("Earth 8 min 19 s")
    expect(output).to_contain_text("Neptune 4 h 11 min 0 s")
    expect(output.locator(".term-success")).to_contain_text("code 0")
    expect(state).to_have_text("Finished")
    page.click('[data-act="runMenu"]')
    page.click('#pop [data-act="test"]')
    expect(output).to_contain_text("passed=3" if native else "3 passed, 0 failed")
    expect(state).to_have_text("Finished")


def check_debugger(page):
    state = page.locator("#run-state")
    gutter = page.locator(".cm-lineNumbers")
    locals_panel = page.locator("#inspector .locals")
    stack = page.locator("#inspector .frame")
    paused = page.locator(".paused-line")
    key = page.keyboard

    gutter.get_by_text("14", exact=True).click()
    expect(gutter.locator(".breakpoint")).to_have_text("14")
    page.reload()
    expect(gutter.locator(".breakpoint")).to_have_text("14")
    page.click("#debug-now")
    expect(state).to_contain_text("main.blood:14")
    expect(paused).to_contain_text("let total = nearest_second")
    expect(stack.locator("span")).to_have_text(["travel_time", "describe", "main"])
    expect(locals_panel).to_contain_text("Mercury")
    expect(locals_panel.get_by_text("299792", exact=True)).to_be_visible()

    key.press("F11")
    expect(state).to_contain_text("math.blood:5")
    expect(paused).to_contain_text("requires speed > 0")
    expect(stack.first).to_contain_text("nearest_second")
    expect(locals_panel.get_by_text("57900000", exact=True)).to_be_visible()
    stack.nth(1).click()
    expect(paused).to_contain_text("let total = nearest_second")
    expect(locals_panel).to_contain_text("Mercury")
    stack.first.click()
    expect(paused).to_contain_text("requires speed > 0")
    key.press("F10")
    expect(state).to_contain_text("math.blood:7")
    expect(paused).to_contain_text("let seconds = km / speed")
    key.press("Shift+F11")
    # The VM computes field values before constructing the record.
    if page.locator(".runtime-badge").inner_text() == "Blood WASM":
        expect(state).to_contain_text("main.blood:17")
        expect(paused).to_contain_text("hours: total / 3600")
    else:
        expect(state).to_contain_text("main.blood:16")
        expect(paused).to_contain_text("TravelTime {")
    expect(locals_panel.get_by_text("193", exact=True)).to_be_visible()

    # With the breakpoint still enabled, Continue must pause on the next planet.
    key.press("F5")
    expect(state).to_contain_text("main.blood:14")
    expect(locals_panel).to_contain_text("Venus")
    key.press("Shift+F5")
    expect(state).to_have_text("Stopped")
    expect(page.locator("#inspector")).to_be_hidden()
    expect(paused).to_have_count(0)
    expect(gutter.locator(".breakpoint")).to_have_text("14")


def check_terminal(page, native):
    page.click('#menubar [data-act="File"]')
    page.click('#pop [data-act="project"]')
    page.fill("#projectName", "echo")
    page.keyboard.press("Enter")
    editor = page.locator(".cm-content")
    expect(editor).to_contain_text("namespace echo")
    editor.click()
    page.keyboard.press("Control+a")
    page.keyboard.insert_text(ECHO)
    expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
    page.click("#run-now")
    state = page.locator("#run-state")
    output = page.locator("#output")

    # The prompt must arrive while execution is blocked, before we provide input.
    expect(output.locator(".term-stdout").first).to_contain_text("Ready for input")
    expect(state).to_have_text("Running" if native else "Waiting for input")
    entry = page.locator("#stdin")
    entry.fill("Café")
    entry.press("Enter")
    expect(state).to_have_text("Finished")
    expect(output.locator(".term-echo")).to_have_text("Café")
    expect(output.locator(".term-stdout").last).to_have_text("Café")
    expect(output.locator(".term-stderr")).to_have_text("Read 6 bytes")
    expect(output.locator(".term-success")).to_contain_text("code 0")
    expect(entry).to_be_hidden()
    if not native:
        editor.click()
        page.keyboard.press("Control+a")
        page.keyboard.insert_text("namespace echo\n\npub fn main() {\n    let x = 1 / 0\n}")
        page.click("#run-now")
        expect(state).to_have_text("Failed")
        expect(output.locator(".location")).to_contain_text("src/main.blood:4")
        output.locator(".location").click()
        expect(page.locator("#position")).to_contain_text("Ln 4,")


def exercise(browser, url, native=False):
    context = browser.new_context(viewport={"width": 1340, "height": 850}, offline=not native)
    page = context.new_page()
    errors, requests = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: requests.append(urlsplit(request.url).path)
            if request.method == "POST" else None)
    expect.set_options(timeout=60000 if native else 6000)
    try:
        page.goto(url)
        expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
        check_example(page, native)
        if not native:
            check_debugger(page)
        check_terminal(page, native)
        assert not errors, errors
        assert requests == (["/api/execute"] * 3 + ["/api/input"] if native else []), requests
    except Exception:
        if page.locator("#output").count():
            print(page.locator("#output").text_content()[-1500:], file=sys.stderr)
        raise
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--native", action="store_true", help="Also test bloide.py with Blood on PATH")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None)
        try:
            exercise(browser, (ROOT / "Bloide.html").as_uri())
            print("Offline run, tests, stepping, locals, stop and terminal passed.", flush=True)
            if args.native:
                with launcher() as url:
                    exercise(browser, url, native=True)
                print("Local compiler run, tests, streamed output and terminal passed.")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
