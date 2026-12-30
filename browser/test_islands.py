"""Exercise offline blood-web v4, hot reload, exports and the searchable reference."""

from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import expect


def exercise(page):
    def create(template):
        page.click('#menubar [data-act="File"]')
        page.click('#pop [data-act="project"]')
        page.click(f'[data-template="{template}"]')
        page.press("#projectName", "Enter")

    create("islands")
    status = page.locator("#web-status")
    expect(status).to_have_text("Live")
    frame = page.frame_locator("#web-frame")
    value = frame.locator(".counter__val")
    frame.locator('[aria-label="Increment"]').click()
    expect(value).to_have_text("1")
    frame.locator(".todo__input").fill("Publish a demo")
    frame.locator(".todo__add").click()
    expect(frame.locator(".todo__list")).to_contain_text("Publish a demo")
    frame.locator(".hint").click()
    expect(frame.locator("#about")).to_be_visible()

    source = {f["path"]: f["text"] for f in page.evaluate("JSON.parse(localStorage['bloide.project.1']).files")}

    def edit(path, text):
        page.locator("#tabs .tab").filter(has_text=Path(path).name).locator("[data-file]").click()
        page.locator("#editor .cm-content").focus()
        page.keyboard.press("Control+a")
        page.keyboard.insert_text(text)
        page.keyboard.press("Escape")

    edit("style.css", source["style.css"] + "\nh1 { color: #fedcba }")
    expect(frame.locator("h1")).to_have_css("color", "rgb(254, 220, 186)")
    edit("index.html", source["index.html"].replace("Night shift", "My app"))
    expect(frame.locator("h1")).to_have_text("My app")
    expect(value).to_have_text("1")
    expect(frame.locator(".todo__list")).to_contain_text("Publish a demo")

    def export():
        with page.expect_download() as exported:
            page.click('#web-preview [data-act="exportSite"]')
        return ZipFile(exported.value.path())

    with TemporaryDirectory() as folder, export() as site:
        for name in ("counter.wasm", "todo-mini.wasm"):
            assert site.read(name).startswith(b"\x00asm")
        assert "app.js" in site.namelist()
        site.extractall(folder)
        standalone = page.context.browser.new_page(offline=True)
        try:
            standalone.goto((Path(folder) / "index.html").as_uri())
            standalone.locator('[aria-label="Increment"]').click()
            expect(standalone.locator(".counter__val")).to_have_text("1")
            expect(standalone.locator(".todo__input")).to_be_visible()
        finally:
            standalone.close()

    counter = "examples/counter/counter.blood"
    edit(counter, source[counter].replace("s.count += 1i64", "s.count += 3i64"))
    expect(page.locator("#web-error")).to_contain_text("Web Tools")
    expect(value).to_have_text("1")
    edit(counter, source[counter])
    expect(status).to_have_text("Live")
    expect(value).to_have_text("1")

    page.click('#menubar [data-act="Help"]')
    page.click('#pop [data-act="webDocs"]')
    page.fill("#web-reference input", "web.View.button")
    expect(page.locator("#guide-api h3")).to_have_text("web.View.button")
    expect(page.locator("#guide-api pre")).to_contain_text("button")
    page.click("#guide-source")
    expect(page.locator("#library-reader .cm-content")).to_have_attribute("contenteditable", "false")
    page.keyboard.press("Escape")

    for template in ("site", "server"):
        create(template)
        expect(status).to_have_text("Local build")
        expect(page.locator("#web-launch button")).to_be_visible()

    create("web")
    expect(status).to_have_text("Live")
    edit("index.html", '<button data-bw-tap="toggle" data-bw-target="note">Show</button><p id="note" hidden>Hi</p>')
    frame.locator("button").filter(has_text="Show").click()
    expect(frame.locator("#note")).to_be_visible()
    with export() as site:
        assert "blood-tap.min.js" in site.namelist()
        assert "app.js" not in site.namelist()
    edit("index.html", "<h1>Static site</h1>")
    expect(frame.locator("h1")).to_have_text("Static site")
    with export() as site:
        assert b"<script" not in site.read("index.html")
        assert not any(name.endswith((".wasm", ".js")) for name in site.namelist())
