"""Compare two Bloide builds in the same Chromium, including DOM layout and Playwright overhead."""

import argparse
import json
import os
from pathlib import Path
from statistics import median
from time import perf_counter_ns

from playwright.sync_api import sync_playwright


def trial(browser, build, lines, count, browser_time=False):
    page = browser.new_page(viewport={"width": 1360, "height": 900}, service_workers="block")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    # Use the same origin and project, isolated profiles and no network.
    url = "https://local.test/bloide/"
    # Extend a valid symbol on the first line with a mix of expressions,
    # numbers and calls below it so both lexers have real work to do.
    prefix = "namespace bench"
    source = prefix + "".join(
        f"\nfn sample_{i}(n: u64) -> u64 {{ n + {i}u64 }}" for i in range(lines - 1)
    )
    path = "src/main.blood"
    project = dict(active=path, tabs=[path], files=[dict(path=path, text=source, caret=len(prefix))])
    page.add_init_script("localStorage.setItem('bloide.project.1'," + json.dumps(json.dumps(project)) + ")")
    page.route("**/*", lambda r: r.fulfill(path=build) if r.request.url == url else r.abort())
    try:
        page.goto(url)
        editor = page.locator("#editor .cm-content")
        editor.focus()
        page.keyboard.press("Control+Home")
        page.keyboard.press("End")
        page.wait_for_timeout(250)
        if browser_time:
            # Start before the editor sees the event. An editor may update the
            # contenteditable itself or let the browser do it after beforeinput.
            # Observe the resulting text and synchronise layout in either case.
            editor.evaluate("""el => {
                let expected = el.firstElementChild.textContent;
                let started;
                window.benchSamples = [];
                el.addEventListener('beforeinput', e => {
                    if (started != null) throw Error('Previous input not displayed');
                    started = performance.now();
                    expected += e.data;
                }, true);
                new MutationObserver(() => {
                    if (started == null || el.firstElementChild.textContent !== expected) return;
                    el.firstElementChild.getBoundingClientRect();
                    window.benchSamples.push(performance.now() - started);
                    started = null;
                }).observe(el, {characterData:true,childList:true,subtree:true});
            }""")
        samples = []
        for i in range(10 + count):
            start = perf_counter_ns()
            page.keyboard.insert_text("x")
            page.evaluate("document.querySelector('#editor .cm-line').getBoundingClientRect().width")
            if i >= 10:
                samples.append((perf_counter_ns() - start) / 1e6)
        if browser_time:
            samples = page.evaluate("window.benchSamples.slice(10)")
            assert len(samples) == count, (build, len(samples), count)
        # Reject dropped characters, stale editor views and broken persistence.
        expected = prefix + "x" * (10 + count) + source[len(prefix):]
        assert page.locator("#editor .cm-line").first.text_content() == expected.split("\n", 1)[0]
        page.wait_for_function("""text => JSON.parse(localStorage['bloide.project.1']).files[0].text === text""",
                               arg=expected, timeout=5000)
        assert not errors, errors
        return samples
    finally:
        page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--rows", nargs="+", type=int, default=[50, 5000])
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--keys", type=int, default=60)
    parser.add_argument("--browser-time", action="store_true",
                        help="Measure beforeinput to DOM text and layout inside Chromium, excluding Playwright")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        print("Chromium", browser.version)
        print("beforeinput to DOM layout" if args.browser_time else "wall time including Playwright")
        for lines in args.rows:
            results = {args.baseline: [], args.candidate: []}
            for run in range(args.runs):
                order = list(results)[::1 if run % 2 == 0 else -1]
                for build in order:
                    results[build].extend(trial(browser, build, lines, args.keys, args.browser_time))
            for build, samples in results.items():
                p95 = sorted(samples)[int(0.95 * len(samples))]
                print(f"{build}  {lines} rows  {len(samples)} keys  median {median(samples):.2f} ms  p95 {p95:.2f} ms")
        browser.close()


if __name__ == "__main__":
    main()
