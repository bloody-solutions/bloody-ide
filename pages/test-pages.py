"""Test a Bloide Pages ZIP under a nested URL, with all off-site requests blocked."""

import argparse
import base64
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import mimetypes
import os
from pathlib import Path
import re
import sys
from threading import Thread
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "browser"))
from test_execution import check_debugger, check_example, check_terminal
from test_auto_check import exercise as check_auto
from test_format import exercise as check_format
from test_web import exercise as check_web
from test_web_help import exercise as check_web_help
from test_islands import exercise as check_islands
from test_format_scope import exercise as check_format_scope
from test_editor_zoom import exercise as check_zoom
from test_blood_editor import exercise as check_editor
from test_mismatch import exercise as check_mismatch
from test_generics import exercise as check_generics
from test_gothic import verify as check_gothic
from test_arcade import exercise as check_arcade
from test_properties import exercise as check_properties
from test_easter import exercise as check_easter
from test_castle_films import exercise as check_castle_films
from test_stdlib import exercise as check_stdlib
from test_wasm_modes import exercise as check_wasm_modes
from test_debug_hover import exercise as check_debug_hover
from test_navigation import exercise as check_navigation
from test_rename import exercise as check_rename
from test_tabs import check_touch_icons


@contextmanager
def serve(archive):
    # Serve directly from the ZIP so the checkout cannot mask a missing asset.
    prefix = "/bloide-test/"
    with ZipFile(archive) as site:
        names = set(site.namelist())
        assert {"index.html", "classic.html", ".nojekyll"} <= names, names

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                path = unquote(urlsplit(self.path).path)
                name = path.removeprefix(prefix) or "index.html"
                if not path.startswith(prefix) or name not in names:
                    self.send_error(404)
                    return
                body = site.read(name)
                mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                yield f"http://127.0.0.1:{server.server_port}{prefix}"
            finally:
                server.shutdown()
                thread.join()


def check_export(page):
    page.click('[data-act="runMenu"]')
    with page.expect_download() as download:
        page.click('#pop [data-act="exportWasm"]')
    file = download.value
    assert file.suggested_filename.endswith(".wasm"), file.suggested_filename
    data = base64.b64encode(file.path().read_bytes()).decode("ascii")
    result = page.evaluate("""
        async encoded => {
            const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
            const {instance: {exports: x}} = await WebAssembly.instantiate(bytes);
            const code = Number(x.main());
            const stdout = new Uint8Array(x.memory.buffer, x.stdout.value, x.stdout_len.value);
            return {code, text: new TextDecoder().decode(stdout)};
        }
    """, data)
    assert result["code"] == 0, result
    assert "Earth  8 min 19 s" in result["text"], result
    assert "Neptune  4 h 11 min 0 s" in result["text"], result


def check_compiler(page):
    # Keep the existing package so this also tests selection of a loose root file.
    page.click('#menubar [data-act="File"]')
    page.click('#pop [data-act="new"]')
    page.fill("#answer", "app.blood")
    page.keyboard.press("Enter")
    expect(page.locator("#tabs .active")).to_contain_text("app.blood")
    editor = page.locator(".cm-content")
    output = page.locator("#output")

    def run(source):
        editor.click()
        page.keyboard.press("Control+a")
        page.keyboard.insert_text(source)
        expect(editor).to_contain_text(source.splitlines()[-1])
        page.click("#run-now")

    run("namespace app\nfn main() -> u64 { 40u64 + 2u64 }")
    expect(page.locator(".runtime-badge")).to_have_text("Blood WASM")
    # Ignore digits inside the terminal's elapsed time.
    expect(output).to_contain_text(re.compile(r"(?<![\d.])42(?![\d.])"))
    expect(page.locator("#run-now")).to_have_attribute("data-act", "run")
    run("namespace app\nfn main() -> u64 { false }")
    expect(output).to_contain_text("type_mismatch")
    expect(output.locator(".location")).to_contain_text("app.blood:2")
    page.click('[data-act="runMenu"]')
    page.click('#pop [data-act="checkProject"]')
    expect(output).to_contain_text("files checked for syntax")
    expect(output).to_contain_text("type_mismatch")
    expect(page.locator("#run-state")).to_have_text("Failed")


def exercise(browser, url):
    context = browser.new_context(
        viewport={"width": 1340, "height": 850}, accept_downloads=True, service_workers="block"
    )
    errors = []
    assets = []

    def allow_site_only(route):
        request = route.request
        if request.method == "GET" and request.url.startswith((url, "blob:", "data:")):
            if request.url.endswith(".wasm.gz"):
                assets.append(request.url)
            route.continue_()
        else:
            errors.append(f"Unexpected request {request.method} {request.url}")
            route.abort()

    context.route("**/*", allow_site_only)
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append(f"HTTP {r.status} {r.url}") if r.status >= 400 else None)
    expect.set_options(timeout=30000)
    try:
        page.goto(url + "classic.html")
        expect(page.locator("#diagnostics")).to_have_text("Syntax OK")
        assert not assets, "Opening the untouched example should not fetch the compiler"
        check_example(page, native=False)
        assert len(assets) == 1, assets
        check_export(page)
        check_debugger(page)
        check_terminal(page, native=False)
        # The debugger test reloads the document. The next session gets one
        # more fetch, even with HTTP caching disabled by Playwright routing.
        check_compiler(page)
        assert assets == [assets[0], assets[0]], assets
        assert not errors, errors
    except Exception:
        if page.locator("#output").count():
            print(page.locator("#output").text_content()[-1500:], file=sys.stderr)
        for error in errors:
            print(error, file=sys.stderr)
        raise
    finally:
        context.close()


def check_extensions(browser, url):
    """The two independent WASM apps share packs but keep separate workspaces."""
    page = browser.new_page(accept_downloads=True)
    pack = lambda action: page.locator(f'#modal [data-pack="{action}"]')
    sample = b'{"name":"Fox <3","themes":[{"name":"Fox","base":"light","accent":"#713bc1"}],"languages":[{"name":"Fox","extensions":["fox"],"keywords":["den"]}]}'
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.goto(url + "classic.html")
        page.locator("#rail [data-act=settings]").click()
        page.locator("#modal [data-act=extensions]").click()
        expect(page.locator("#pack-title")).to_have_text("Extensions")
        for data in (b"{}", sample):
            with page.expect_file_chooser() as picker:
                pack("import").click()
            picker.value.set_files({"name": "fox.json", "mimeType": "application/json", "buffer": data})
            if data != sample:
                expect(page.locator(".pack-notice")).to_contain_text("Invalid")
        expect(page.locator("#pack-details")).to_contain_text("Fox <3")
        pack("theme").click()
        expect(page.locator("body")).to_have_attribute("data-colour", "light")
        page.keyboard.press("Escape")
        page.locator("#openfiles").set_input_files({"name": "test.fox", "mimeType": "text/plain", "buffer": b"den"})
        expect(page.locator("#location")).to_contain_text("Fox")
        page.goto(url)
        page.locator("#rail [data-act=extensions]").click()
        expect(page.locator("#pack-details")).to_contain_text("Fox <3")
        with page.expect_download() as downloaded:
            pack("export").click()
        assert downloaded.value.path().read_bytes() == sample
        pack("toggle").click()
        expect(pack("toggle")).to_have_text("Enable")
        page.goto(url + "classic.html")
        page.keyboard.press("Control+Shift+x")
        expect(pack("toggle")).to_have_text("Enable")
        page.once("dialog", lambda dialog: dialog.accept())
        pack("remove").click()
        expect(page.locator(".pack-header")).to_contain_text("0 installed")
        assert not errors, errors
    finally:
        page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="path to Bloide-Pages.zip")
    args = parser.parse_args()
    with serve(args.archive) as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None)
        try:
            # Exercise the new default entry over HTTP with a nested base path.
            page = browser.new_page()
            try:
                requests = []
                page.on("request", lambda r: requests.append(r.url) if r.url.endswith(".wasm.gz") else None)
                page.goto(url)
                expect(page.locator("#tabs .current")).to_contain_text("main.blood")
                expect(page.locator("a.classic")).to_have_attribute("href", "classic.html")
                assert not requests, requests
                page.locator("header [data-act=run]").click()
                expect(page.locator("#output")).to_contain_text("Earth 8 min 19 s", timeout=60000)
                assert len(requests) == 1 and requests[0].startswith(url), requests
            finally:
                page.close()
            check_extensions(browser, url)
            # Preserve the full suite for the previous editor.
            exercise(browser, url)
            check_touch_icons(browser, url + "classic.html")
            for check in (
                check_editor, check_zoom, check_navigation, check_auto, check_mismatch,
                check_rename, check_format, check_format_scope, check_web, check_web_help, check_islands, check_generics,
                check_wasm_modes, check_stdlib, check_debug_hover, check_gothic, check_easter, check_castle_films, check_properties, check_arcade,
            ):
                page = browser.new_page(viewport={"width": 1360, "height": 900})
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                try:
                    page.goto(url + "classic.html")
                    check(page)
                    assert not errors, errors
                    print(check.__module__, "passed")
                finally:
                    page.close()
        finally:
            browser.close()
    print("Pages subpath, example, tests, WASM export, debugger, terminal and compiler passed.")


if __name__ == "__main__":
    main()
