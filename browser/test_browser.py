"""Offline smoke tests. Requires Python Playwright and a Chromium installation."""
import os
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    instance = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
    page = instance.new_page(viewport={"width": 1280, "height": 800})
    page.context.set_offline(True)
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
    page.goto((root / "Bloide.html").as_uri())
    key = page.keyboard
    select = page.locator
    click = page.click
    status = select("#diagnostics")
    expect(status).to_have_text("Syntax OK")
    expect(select(".cm-content .tok1").first).to_have_text("namespace")
    expect(select(".cm-content .tok2").first).to_have_text("bloide")
    expect(select(".cm-content .tok3").first).to_have_text("travel_time")
    expect(select(".cm-content .tok5").first).to_have_text("299_792u64")
    click(".triangle:visible")
    expect(select(".cm-foldPlaceholder")).to_have_count(1)
    click(".cm-foldPlaceholder")
    key.press("Control+p")
    key.type("catalog")
    key.press("Enter")
    expect(select(".tab.active")).to_have_text("catalog.blood")
    key.press("Control+f")
    key.type("Mars")
    key.press("Enter")
    expect(select(".cm-searchMatch-selected")).to_have_text("Mars")
    key.press("Escape")
    key.press("Control+Shift+f")
    key.type("planet")
    assert select("#matches .hit").count() > 5
    click('#rail [data-act="files"]')

    click('#menubar [data-act="File"]')
    click('#pop [data-act="project"]')
    page.fill("#projectName", "new_app")
    key.press("Enter")
    expect(select(".cm-content")).to_contain_text("namespace new_app")
    expect(status).to_have_text("Syntax OK")
    click('[data-act="saveOptions"]')
    with page.expect_download() as info:
        click('#pop [data-act="archive"]')
    with ZipFile(info.value.path()) as archive:
        assert set(archive.namelist()) == {"package.blood", "src/main.blood"}
        assert b'Hello, Blood!\\n' in archive.read("src/main.blood")
        if os.getenv("EXPORT_SAMPLE"):
            archive.extractall(os.environ["EXPORT_SAMPLE"])

    click('#tabs [data-act="new"]')
    page.fill("#answer", "draft.blood")
    key.press("Enter")
    key.insert_text("namespace draft\n\npub fn main() ")
    key.type("{")
    key.press("Enter")
    expect(select("#position")).to_have_text("Ln 4, Col 5")
    key.type("let n = 5")
    key.press("Control+z")
    key.press("Control+y")
    expect(select(".cm-content")).to_contain_text("let n = 5")
    key.press("Control+a")
    key.insert_text("// 🌍\nfn f() { let mut n = 1 }")
    expect(status).to_have_text("1 issue")
    click("#diagnostics")
    expect(select(".diagnostic")).to_contain_text("let mut")
    click(".diagnostic")
    expect(select("#position")).to_have_text("Ln 2, Col 14")
    click("#diagnostics")
    key.press("Control+a")
    code = "namespace draft\n\n// 🌍\npub fn main() {\n    let n = 15\n}\n"
    key.insert_text(code)
    expect(status).to_have_text("Syntax OK")
    downloads = []
    page.on("download", lambda file: downloads.append(file.suggested_filename))
    key.press("Control+s")
    expect(select("#toast")).to_have_text("Saved locally")
    page.reload()
    expect(select(".cm-content")).to_contain_text("let n = 15")
    expect(select("#tabs .active.dirty")).to_have_count(0)
    sample = b"namespace sample\r\n\r\npub fn main() {}\r\n"
    page.set_input_files("#openfiles", {"name":"sample.blood", "mimeType":"text/plain", "buffer":sample})
    expect(select(".tab.active")).to_have_text("sample.blood")
    click('.savegroup [data-act="save"]')
    expect(select("#toast")).to_have_text("Saved locally")
    assert not downloads
    click('#menubar [data-act="File"]')
    with page.expect_download() as info:
        click('#pop [data-act="downloadFile"]')
    assert info.value.path().read_bytes() == sample
    assert downloads == ["sample.blood"]
    click(".cm-content")
    key.press("Control+End")
    key.press("Enter")
    key.type("stru")
    expect(select(".cm-tooltip-autocomplete")).to_be_visible()
    key.press("Escape")
    click('[data-act="settings"]')
    page.select_option('select[data-pref="colour"]', 'light')
    page.check('[data-pref="wrap"]')
    click('[data-act="dismiss"]')
    expect(select("body")).to_have_attribute("data-colour","light")
    page.set_viewport_size({"width":390, "height":800})
    expect(select(".phoneMenu")).to_be_visible()
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    assert not errors, errors
    instance.close()
print("Offline browser checks passed")
