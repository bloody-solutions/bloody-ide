#!/usr/bin/env python3
"""Compare the hosted Blood editor with ./bloide example --bench-editor.

Install Playwright for Python and its Chromium browser. By default the script
opens the live site in a new disposable browser context. Pass --html FILE to
replay an exact, self-contained Pages response without fetching any resources.
The measured interval covers synchronous input handling and layout. It excludes
browser automation, paint, GPU submission, display and deferred compiler work.
"""
import argparse
import hashlib
from pathlib import Path

from playwright.sync_api import sync_playwright


URL = "https://natalie-o-perret.github.io/bloide/"

# Match dispatch.blood's in-memory text events. Chromium's execCommand
# bypasses Bloide's beforeinput handler and can change just the visible DOM.
MEASURE = """
async editor => {
    const samples = [];
    editor.getBoundingClientRect();
    for (let i = 0; i < 120; i++) {
        const input = new InputEvent('beforeinput', {
            bubbles: true, cancelable: true, inputType: 'insertText', data: 'x'
        });
        if (document.activeElement !== editor) throw Error('Editor lost focus');
        const start = performance.now();
        editor.dispatchEvent(input);
        const bounds = editor.getBoundingClientRect();
        const elapsed = performance.now() - start;
        if (!input.defaultPrevented || !bounds.height) throw Error('Edit was not handled');
        if (i >= 20) samples.push(Math.round(elapsed * 1000));
        await Promise.resolve();
    }
    const first = editor.querySelector('.cm-line');
    if (!first || first.textContent !== 'x'.repeat(120) + 'namespace bloide') {
        throw Error('Rendered first line did not match');
    }
    samples.sort((a, b) => a - b);
    return [samples[49], samples[94]];
}
"""

# The visible rows are virtualised. Read the editor's complete selected
# document through its own copy handler without touching the OS clipboard.
COPY = """
editor => {
    const data = new DataTransfer();
    const event = new ClipboardEvent('copy', {
        cancelable: true, bubbles: true, clipboardData: data
    });
    editor.dispatchEvent(event);
    if (!event.defaultPrevented) throw Error('Copy was not handled by the editor');
    return data.getData('text/plain');
}
"""


def verify(page, editor, expected):
    page.keyboard.press("Control+a")
    actual = editor.evaluate(COPY)
    if actual != expected:
        raise RuntimeError(f"Document differs, expected {len(expected)} bytes, got {len(actual)}")


def benchmark(page, lines):
    editor = page.locator('.cm-editor[data-engine="blood"] .cm-content[contenteditable="true"]').first
    source = "namespace bloide\n" + "    let item = 50\n" * (lines - 2) + "// last"
    editor.focus()
    page.keyboard.press("Control+a")
    page.keyboard.insert_text(source)
    verify(page, editor, source)
    page.keyboard.press("Control+Home")
    # Settle the initial scroll and any analysis triggered by loading the fixture.
    page.wait_for_timeout(1000)
    median, p95 = editor.evaluate(MEASURE)
    verify(page, editor, "x" * 120 + source)
    print(f"{lines} lines, median {median} us, p95 {p95} us, verified", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--html", type=Path, help="Local copy of the hosted single-file HTML")
    parser.add_argument("--chromium", help="Override the Chromium executable path")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium)
        page = browser.new_page(viewport={"width": 1280, "height": 800}, device_scale_factor=1,
                                service_workers="block")
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        if args.html:
            payload = args.html.read_bytes()
            page.route("**/*", lambda route: (
                route.fulfill(body=payload, content_type="text/html; charset=utf-8")
                if route.request.url == URL else route.abort()
            ))
        response = page.goto(URL)
        if response is None or not response.ok:
            raise RuntimeError(f"Could not load {URL}")
        digest = hashlib.sha256(response.body()).hexdigest()
        print(f"Chromium {browser.version}, page SHA-256 {digest}", flush=True)
        for lines in (50, 5000, 50000):
            benchmark(page, lines)
            if errors:
                raise RuntimeError(errors[0])
        browser.close()


if __name__ == "__main__":
    main()
