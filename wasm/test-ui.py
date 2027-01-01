"""Black-box editing tests for the standalone app, optionally with a timing sample."""

import argparse
import os
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright


def exercise(page):
    key = page.keyboard.press
    active = page.locator(".line.active code")
    current = page.locator("#tabs .current")
    entry = page.locator("#entry")

    def click(action):
        page.locator(f'[data-act="{action}"]:visible').first.click()

    def answer(value):
        page.locator("#response").fill(value)
        key("Enter")

    expect(entry).to_be_focused()
    expect(current).to_contain_text("main.blood")
    click("view-menu")
    click("live")  # Disable background compilation during the editing checks.
    key("Control+Home")
    key("End")
    page.keyboard.insert_text(" 🦇")
    expect(active).to_have_text("namespace bloide 🦇")
    key("Control+z")
    expect(active).to_have_text("namespace bloide")
    key("Control+f")
    page.locator("#query").fill("nearest_second")
    key("Enter")
    key("Escape")
    key("F12")
    expect(current).to_contain_text("math.blood")
    key("Alt+ArrowLeft")
    expect(current).to_contain_text("main.blood")
    key("F2")
    answer("round_seconds")
    key("Control+p")
    answer("math")
    expect(page.locator("#paper")).to_contain_text("fn round_seconds")
    key("Control+p")
    answer("main")
    expect(page.locator("#paper")).to_contain_text("round_seconds(")
    key("Control+g")
    answer("13")
    key("End")
    page.keyboard.type(" tra")
    key("Control+Space")
    expect(page.locator("#popup")).to_contain_text("travel_time")
    key("Enter")
    expect(active).to_contain_text(" travel_time")
    key("Control+z")
    expect(active).to_contain_text(" tra")

    click("new")
    answer("src/util.blood")
    page.keyboard.insert_text("fn double(x:u32)->u32 {x*2}")
    key("Alt+Shift+f")
    expect(page.locator("#paper")).to_contain_text("x * 2")
    key("Control+s")
    page.reload()
    expect(current).to_contain_text("util.blood")
    with page.expect_download() as downloaded:
        click("export")
    path = downloaded.value.path()
    with ZipFile(path) as archive:
        assert archive.read("src/util.blood") == b"fn double(x: u32) -> u32 {\n    x * 2\n}\n"
        assert b"fn round_seconds" in archive.read("src/math.blood")
    page.locator("#zip").set_input_files({
        "name": "project.zip", "mimeType": "application/zip", "buffer": path.read_bytes()
    })
    page.locator("#prompt button").click()
    expect(current).to_contain_text("main.blood")
    expect(page.locator("#tree")).to_contain_text("util.blood")

    # Large clipboard input exercises an output buffer resize without replay.
    key("Control+a")
    page.locator("#entry").evaluate("""(entry,text) => {
        const data = new DataTransfer();
        data.setData("text/plain", text);
        entry.dispatchEvent(new ClipboardEvent("paste", {clipboardData:data, cancelable:true}));
    }""", "// <img src=x onerror=alert(1)> 🍀\n" + "// line\n" * 5000)
    key("Control+Home")
    expect(active).to_have_text("// <img src=x onerror=alert(1)> 🍀")
    expect(page.locator("#paper img")).to_have_count(0)
    assert page.locator("#paper code").count() < 60
    key("Control+End")
    expect(page.locator("#position")).to_contain_text("Ln 5002")
    key("Control+s")
    assert page.evaluate("""() => JSON.parse(localStorage.getItem(document.getElementById('app').dataset.key))
                        .files.find(f=>f.path==='src/main.blood').text.split('\\n').length""") == 5002


def extensions(page):
    key = page.keyboard.press
    modal = page.locator("#modal")
    language = page.locator("#language")
    mark = page.locator('#tabs [data-pack-file="src/story.ink"]')

    def choose_theme(name):
        page.locator('nav [data-act="view-menu"]').click()
        page.locator('#menu [data-act="theme"]').click()
        page.locator("#response").fill(name)
        key("Enter")

    page.locator('#side [data-act="new"]').click()
    page.locator("#response").fill("src/story.ink")
    key("Enter")
    page.keyboard.insert_text("chapter Scene ;; hello")
    expect(language).to_have_text("Plain text")
    key("Control+Shift+x")
    expect(modal).to_be_visible()
    expect(modal.locator('.pack-row[aria-pressed=true]')).to_contain_text("Moonlit Ink")
    key("Enter")
    modal.locator('[data-pack="theme"]').click()
    key("ArrowDown")
    expect(modal.locator("#pack-details")).to_contain_text("Indigo Icons")
    modal.locator('[data-pack="install"]').click()
    expect(mark).to_have_css("mask-image", "none")
    expect(language).to_have_text("Ink")
    expect(page.locator("#paper .k")).to_have_css("color", "rgb(214, 160, 255)")
    expect(page.locator("#paper .t")).to_have_text("Scene")
    expect(page.locator("#paper .c")).to_have_text(";; hello")
    key("Escape")
    expect(page.locator("#entry")).to_be_focused()
    page.reload()
    expect(language).to_have_text("Ink")
    expect(page.locator("#workspace")).to_have_css("background-color", "rgb(16, 15, 28)")
    choose_theme("light")
    expect(page.locator("html")).to_have_attribute("data-theme", "light")
    choose_theme("moonlit")
    expect(page.locator("#workspace")).to_have_css("background-color", "rgb(16, 15, 28)")
    page.locator('nav [data-act="view-menu"]').click()
    page.locator('#menu [data-act="extensions"]').click()
    modal.locator(".pack-row", has_text="Moonlit Ink").click()
    modal.locator('[data-pack="toggle"]').click()
    expect(language).to_have_text("Plain text")
    expect(page.locator("#paper .k")).to_have_count(0)
    expect(page.locator("html")).to_have_attribute("data-theme", "dracula")
    modal.locator('[data-pack="close"]').click()
    page.locator('#rail [data-act="extensions"]').click()
    expect(modal.locator("#pack-details")).to_contain_text("Enable")
    key("Escape")


def benchmark(page):
    # Time a synchronous input event, Blood edit, DOM patch and forced layout.
    # Excludes compiler, autosave, compositor, keyboard and automation latency.
    for lines in (50, 5000, 50000):
        page.evaluate("""lines=>{
            const sample=JSON.parse(document.getElementById('sample').textContent);
            sample.files.find(x=>x.path===sample.active).text=
                'namespace bloide\\n'+'    let item = 50\\n'.repeat(lines-2)+'// last';
            localStorage.setItem(document.getElementById('app').dataset.key,JSON.stringify(sample))
        }""", lines)
        page.reload()
        expect(page.locator("#entry")).to_be_focused()
        page.evaluate("document.fonts.ready")
        result = page.evaluate("""() => {
            const entry = document.getElementById('entry'), times = [];
            const paper = document.getElementById('paper');
            const observer = new MutationObserver(()=>{});
            observer.observe(paper, {childList:true, subtree:true});
            let paints=0;
            for (let i=0; i<120; ++i) {
                const e = new InputEvent('beforeinput',{data:'x',inputType:'insertText',cancelable:true});
                const t = performance.now();
                entry.dispatchEvent(e);
                document.getElementById('caret').getBoundingClientRect();
                if (i>=20) times.push(performance.now()-t);
                paints+=observer.takeRecords().length;
            }
            observer.disconnect();
            times.sort((a,b)=>a-b);
            return {median:times[49], p95:times[94], paints};
        }""")
        assert result["paints"] == 120, result
        page.keyboard.press("Control+s")
        text = page.evaluate("""() => JSON.parse(localStorage.getItem(document.getElementById('app').dataset.key))
                              .files.find(f=>f.path==='src/main.blood').text""")
        assert text == "x" * 120 + "namespace bloide\n" + "    let item = 50\n" * (lines-2) + "// last"
        print(f'{lines:,} lines, median {result["median"]:.2f} ms, p95 {result["p95"]:.2f} ms, one row per edit')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path)
    parser.add_argument("--bench", action="store_true")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
        page = browser.new_page(offline=True, viewport={"width": 1280, "height": 800})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        try:
            page.goto(args.html.resolve().as_uri())
            exercise(page)
            extensions(page)
            if args.bench:
                benchmark(page)
            assert not errors, errors
        finally:
            browser.close()
    print("Offline editing, navigation, rename, completion, formatting, extensions and project round trip passed.")


if __name__ == "__main__":
    main()
