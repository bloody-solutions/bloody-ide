"""Check the Web App template, live updates and exported site."""

import re
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import expect


def exercise(page):
    downloads = []
    page.on("download", lambda file: downloads.append(file.suggested_filename))
    page.click('#menubar [data-act="File"]')
    page.click('#pop [data-act="project"]')
    page.click('[data-template="web"]')
    page.fill("#projectName", "ruby_test")
    page.press("#projectName", "Enter")

    frame = page.frame_locator("#web-frame")
    status = page.locator("#web-status")
    error = page.locator("#web-error")
    add = 'button[data-bw-action="1"]'
    value = "output[data-bw-value]"
    expect(status).to_have_text("Live")
    expect(page.locator("#web-frame")).to_have_attribute("sandbox", "allow-scripts allow-forms")
    expect(frame.locator('meta[http-equiv="Content-Security-Policy"]')).to_have_attribute(
        "content", re.compile("form-action 'none'"))
    expect(frame.locator("h1")).to_have_text("Ruby Counter")
    frame.locator(add).click()
    expect(frame.locator(value)).to_have_text("1")
    page.click('[data-act="expandWeb"]')
    expect(page.locator("#editor")).to_be_hidden()
    page.click('[data-act="expandWeb"]')
    expect(page.locator("#editor")).to_be_visible()

    # Read full sources before editing. CodeMirror only renders visible lines.
    files = page.evaluate("JSON.parse(localStorage['bloide.project.1']).files")
    source = {f["path"]: f["text"] for f in files}
    editor = page.locator("#editor .cm-content")

    def edit(path, text):
        page.locator("#tabs .tab").filter(has_text=Path(path).name).locator("[data-file]").click()
        editor.focus()
        page.keyboard.press("Control+a")
        page.keyboard.insert_text(text)
        page.keyboard.press("Escape")

    edit("style.css", source["style.css"] + "\nbody { background: #123456 }\n")
    expect(editor.locator(".tok3").filter(has_text="background").last).to_be_visible()
    expect(frame.locator("body")).to_have_css("background-color", "rgb(18, 52, 86)")
    expect(frame.locator(value)).to_have_text("1")

    edit("index.html", source["index.html"].replace("Ruby Counter", "Live demo"))
    expect(editor.locator(".tok1").filter(has_text="html").first).to_be_visible()
    expect(frame.locator("h1")).to_have_text("Live demo")
    expect(frame.locator(value)).to_have_text("1")
    page.keyboard.press("Control+s")
    expect(page.locator("#toast")).to_have_text("Saved locally")
    assert not downloads
    edit("index.html", source["index.html"].replace("style.css", "missing.css"))
    expect(error).to_contain_text("missing.css")
    expect(frame.locator(value)).to_have_text("1")
    edit("index.html", source["index.html"].replace("Ruby Counter", "Live demo"))
    expect(error).to_be_hidden()

    # An invalid edit must leave the last working island and its state intact.
    blood = source["src/main.blood"]
    edit("src/main.blood", blood.replace("return count + 1", "return count + )"))
    expect(error).to_be_visible()
    expect(frame.locator(value)).to_have_text("1")
    edit("src/main.blood", blood.replace("return count + 1", "return count + 5"))
    expect(error).to_be_hidden()
    expect(status).to_have_text("Live")
    frame.locator(add).click()
    expect(frame.locator(value)).to_have_text("6")
    frame.locator('button[data-bw-action="3"]').click()
    expect(frame.locator(value)).to_have_text("0")

    with page.expect_download() as exported:
        page.click('#web-preview [data-act="exportSite"]')
    archive = exported.value
    assert downloads == [archive.suggested_filename] and archive.suggested_filename.endswith("-site.zip")
    with TemporaryDirectory() as folder, ZipFile(archive.path()) as site:
        assert {"index.html", "style.css", "app.js", "app.wasm", "blood-web-LICENSE.txt"} <= set(site.namelist())
        assert not any(name.endswith(".blood") for name in site.namelist())
        assert site.read("app.wasm").startswith(b"\x00asm")
        site.extractall(folder)
        standalone = page.context.browser.new_page(offline=True)
        try:
            standalone.goto((Path(folder) / "index.html").as_uri())
            expect(standalone.locator("h1")).to_have_text("Live demo")
            expect(standalone.locator("body")).to_have_css("background-color", "rgb(18, 52, 86)")
            standalone.locator(add).click()
            expect(standalone.locator(value)).to_have_text("5")
        finally:
            standalone.close()

        hosted = page.context.browser.new_page()
        try:
            requests = []

            def serve(route):
                name = route.request.url.split("/demo/")[-1] or "index.html"
                requests.append(name)
                route.fulfill(path=Path(folder) / name)

            hosted.route("https://site.test/demo/**", serve)
            hosted.goto("https://site.test/demo/")
            expect(hosted.locator("body")).to_have_css("background-color", "rgb(18, 52, 86)")
            expect(hosted.locator("#app")).to_have_attribute("data-bw-state", "0")
            hosted.locator(add).click()
            expect(hosted.locator(value)).to_have_text("5")
            assert "app.wasm" in requests
        finally:
            hosted.close()
