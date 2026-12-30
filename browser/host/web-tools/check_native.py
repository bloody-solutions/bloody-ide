#!/usr/bin/env python3
"""Exercise the companion against the real Blood toolchain and pinned offline workspace."""

import argparse
from contextlib import closing
from html.parser import HTMLParser
import http.client
import json
import os
from pathlib import Path
import shutil
import subprocess
from urllib.parse import urlsplit

from launcher_client import Client


class Markup(HTMLParser):
    def __init__(self, content):
        super().__init__()
        self.islands = {}
        self.scripts = []
        self.feed(content.decode("utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        info = dict(attrs)
        if "data-bw-island" in info:
            self.islands[info["data-bw-island"]] = info["data-bw-src"]
        if tag == "script":
            self.scripts.append(info.get("src"))


def fetch(url, path, mime=None):
    origin = urlsplit(url)
    assert origin.scheme == "http" and origin.hostname == "127.0.0.1"
    with closing(http.client.HTTPConnection(origin.netloc, timeout=30)) as conn:
        conn.request("GET", path)
        response = conn.getresponse()
        data = response.read()
        assert response.status == 200, (path, response.status, data[:500])
        if mime:
            assert response.headers.get_content_type() == mime, (path, response.headers)
        return data


def wasm(url, src):
    data = fetch(url, src, "application/wasm")
    # Verify a real import-free blood-web module, not only its magic bytes.
    subprocess.run(["node", "-e", """
        const mod = new WebAssembly.Module(require("node:fs").readFileSync(0));
        if (WebAssembly.Module.imports(mod).length ||
            !WebAssembly.Module.exports(mod).some(e => e.name === 'bw_call' && e.kind === 'function'))
            throw Error("Expected an import-free blood-web island");
    """], input=data, check=True)


def run(builder, mode, **kwargs):
    print(f"Testing Blood {mode}", flush=True)
    response = builder.request({"mode": mode, **kwargs})
    if not response["ok"]:
        raise RuntimeError(response["message"])
    return response.get("url")


def landing(builder):
    url = run(builder, "preview", entry="landing.main", targets=[
        {"entry": "counter.bw_call", "path": "counter.wasm"},
        {"entry": "todo_mini.bw_call", "path": "todo-mini.wasm"},
    ])
    manifest = json.loads(fetch(url, "/build-manifest.json"))
    assert {page["tier"] for page in manifest["pages"]} == {0, 1, 2}
    assert not Markup(fetch(url, "/privacy/", "text/html")).scripts
    home = Markup(fetch(url, "/", "text/html"))
    assert manifest["tap_runtime"] in home.scripts and not home.islands
    demo = Markup(fetch(url, "/demo/", "text/html"))
    assert manifest["boot_runtime"] in demo.scripts
    assert demo.islands == {name: manifest["assets"][name + ".wasm"] for name in ("counter", "todo-mini")}
    for path in demo.islands.values():
        wasm(url, path)
    builder.stop()
    print("Tier 0, tap and two real landing page WASM islands passed.", flush=True)


def fullstack(builder):
    url = run(builder, "serve", entry="todo.server.main",
              targets=[{"entry": "todo.wasm.bw_call", "path": "todo.wasm"}])
    assert fetch(url, "/__health").strip() == b"ok"
    home = fetch(url, "/", "text/html")
    assert b"Tasks" in home
    assert Markup(home).islands == {"todo-app": "/assets/todo.wasm"}
    wasm(url, "/assets/todo.wasm")
    no_js = fetch(url, "/?nojs=1", "text/html")
    assert b"Tasks" in no_js and not Markup(no_js).scripts
    print("Full-stack HTTP, SSR, no-JS and real To-Do WASM passed.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, required=True, help="Prepared blood-web root directory")
    parser.add_argument("--blood", default=os.environ.get("BLOOD_BIN", "blood"))
    parser.add_argument("--timeout", type=int, default=600, help="Per-build limit in seconds")
    options = parser.parse_args()
    blood = shutil.which(options.blood)
    if not blood:
        parser.error("Blood 0.0.26 is required")
    print(subprocess.check_output([blood, "--version"], text=True).strip(), flush=True)
    builder = Client(options.workspace, os.path.abspath(blood), options.timeout)
    try:
        run(builder, "check")
        landing(builder)
        fullstack(builder)
    finally:
        builder.close()


if __name__ == "__main__":
    main()
