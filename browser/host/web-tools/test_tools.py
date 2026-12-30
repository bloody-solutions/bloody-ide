"""Verify the release kit and exercise its Blood server when BLOIDE_LAUNCHER is set."""

import base64
from contextlib import closing
import http.client
import io
import json
from pathlib import Path
import os
import tempfile
import threading
import time
import unittest
from urllib.parse import urlsplit
import zipfile

from launcher_client import Client
from package import package

# A stand-in for the command-line boundary, not a simulator of the Blood language.
CLI = r'''#!/usr/bin/env python3
from pathlib import Path
import sys
import time

db, store, action, *args = sys.argv[1:]
assert db == "--db" and not Path(store).is_relative_to(Path.cwd())
assert Path('pkg/web/lib.blood').read_text() == "web"
if action == "build":
    name, flag, output, *opts = args
    assert flag == "-o"
    if name == "timeout.main":
        time.sleep(120)
    if name == "error.main":
        sys.exit("Compiler error")
    if name == "foo.bw_call":
        assert Path('workspace.blood').read_text() == 'Workspace { members: [".","pkg/web"] }'
    if opts != ["--dev"]:
        assert opts == ["--emit","cdylib","--target","wasm32-unknown-unknown","--opt","z","--lto","full"]
        data = Path("examples/counter/source.blood").read_bytes()
        Path(output).write_bytes(b"\x00asm\x01\x00\x00\x00" + data)
    elif name == "landing.main":
        assert Path("target/counter.wasm").is_file()
        Path(output).write_text("""#!/usr/bin/env python3
from pathlib import Path
import sys
root = Path(sys.argv[1])
root.mkdir(parents=True)
(root / "index.html").write_text("Landing")
(root / "c.wasm").write_bytes(Path("target/counter.wasm").read_bytes())
(root / "demo").mkdir()
(root / "demo/index.html").write_text("Demo")
(root / "app.js").write_text("void 0")
(root / "gem.svg").write_text("<svg/>")
""")
        Path(output).chmod(0o700)
    elif name in ("todo.dev.main", "app.main"):
        Path(output).write_text("""#!/usr/bin/env python3
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        if self.path == '/__bw_dev/status':
            assert '--cache-dir' in sys.argv and '--blood' in sys.argv
            self.wfile.write(b'{"active_port":1234,"last_error":""}')
        else:
            self.wfile.write(Path("examples/counter/source.blood").read_bytes())

assert sys.argv[1] == "--port"
HTTPServer(("127.0.0.1", int(sys.argv[2])), Site).serve_forever()
""")
        Path(output).chmod(0o700)
    else:
        sys.exit("Unexpected target")
elif action == "check":
    assert args == ["--all-errors"]
    print("checked")
elif action == "test":
    assert args == ["--engine", "native"]
    print("tested")
else:
    sys.exit("Unexpected command")
'''

TARGET = {"path": "counter.wasm", "entry": "counter.bw_call"}
SOURCE = "examples/counter/source.blood"


class TestDistribution(unittest.TestCase):
    def test_native_kit(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "index.html").write_text("Bloide")
            (root / "blood-compiler.wasm.gz").write_bytes(b"compiler")
            with zipfile.ZipFile(package(root)) as kit:
                self.assertIsNone(kit.testzip())
                self.assertEqual(len(kit.namelist()), len(set(kit.namelist())))
                self.assertFalse(any(name.endswith(".py") for name in kit.namelist()))
                self.assertEqual(kit.read("Bloide.html"), b"Bloide")
                self.assertEqual(kit.read("blood-compiler.wasm.gz"), b"compiler")
                self.assertIn(b'members: ["launcher",', kit.read("workspace.blood"))
                self.assertIn(b'bloide.launcher.main', kit.read("launcher/package.blood"))
                for item in (Path(__file__).parent / "launcher").glob("*.blood"):
                    self.assertEqual(kit.read("launcher/" + item.name), item.read_bytes())


@unittest.skipUnless(os.environ.get("BLOIDE_LAUNCHER"), "Set BLOIDE_LAUNCHER to the compiled binary")
class TestTools(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name, text in {
            SOURCE: "initial",
            "workspace.blood": 'Workspace { members: ["pkg/web"] }',
            "package.lock": "lock",
            "Bloide.html": "editor",
            "pkg/web/lib.blood": "web",
            "blood": CLI,
        }.items():
            file = self.root / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text)
        blood = self.root / "blood"
        blood.chmod(0o700)
        self.builder = Client(self.root, blood, 2)
        self.addCleanup(self.builder.close)

    def test_build(self):
        result = self.builder.request({
            "mode": "build",
            "files": [{"path": SOURCE, "text": "edited"}, {"path": "package.blood", "text": "foo"}],
            "targets": [TARGET, {"path": "target/nested/f.wasm", "entry": "foo.bw_call"}],
        })
        self.assertTrue(result["ok"], result)
        self.assertEqual(list(result["modules"]), ["counter.wasm", "target/nested/f.wasm"])
        self.assertTrue(base64.b64decode(result["modules"]["counter.wasm"]).endswith(b"edited"))
        self.assertEqual((self.root / SOURCE).read_text(), "initial")

    def test_site(self):
        result = self.builder.request({"mode": "site", "targets": [TARGET], "entry": "landing.main"})
        self.assertTrue(result["ok"], result)
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(result["site"]))) as site:
            self.assertEqual(site.read("index.html"), b"Landing")
            self.assertTrue(site.read("c.wasm").endswith(b"initial"))

    def test_preview(self):
        result = self.builder.request({"mode": "preview", "targets": [TARGET], "entry": "landing.main"})
        self.assertTrue(result["ok"], result)
        url = urlsplit(result["url"])
        for path, mime in (("/", "text/html"), ("/demo/", "text/html"), ("/app.js", "text/javascript"),
                           ("/gem.svg", "image/svg+xml"), ("/c.wasm?2", "application/wasm")):
            with closing(http.client.HTTPConnection(url.netloc, timeout=2)) as conn:
                conn.request("GET", path)
                response = conn.getresponse()
                self.assertEqual(response.status, 200)
                self.assertEqual(response.headers.get_content_type(), mime)
        with closing(http.client.HTTPConnection(url.netloc, timeout=2)) as conn:
            conn.request("GET", "/../../package.lock")
            self.assertEqual(conn.getresponse().status, 404)
        self.builder.stop()
        with self.assertRaises(OSError):
            conn.connect()

    def test_serve_sync_stop(self):
        for entry in ("todo.dev.main", "app.main"):
            result = self.builder.request({"mode": "serve", "entry": entry})
            self.assertTrue(result["ok"], result)
            url = urlsplit(result["url"])
            self.assertEqual(url.hostname, "127.0.0.1")
            sync = self.builder.request({"mode": "sync", "files": [{"path": SOURCE, "text": "live"}]})
            self.assertTrue(sync["ok"], sync)
            with closing(http.client.HTTPConnection(url.netloc, timeout=2)) as conn:
                conn.request("GET", "/")
                self.assertEqual(conn.getresponse().read(), b"live")
            self.assertTrue(self.builder.request({"mode": "stop"})["ok"])
            with self.assertRaises(OSError):
                conn.connect()
            self.assertFalse(self.builder.request({"mode": "sync", "files": []})["ok"])

    def test_paths_and_names(self):
        for path in ("../escape", "/absolute", "folder/../file", "target/data", ".git/config",
                     "C:/file", "examples//file", "examples/NUL.txt", "a\\b", "foo..", "name "):
            self.assertFalse(self.builder.request({"mode": "check", "files": [{"path": path, "text": ""}]})["ok"])
        self.assertFalse(self.builder.request({"mode": "check", "files": [
            {"path": "main.blood", "text": ""}, {"path": "MAIN.blood", "text": ""}]})["ok"])
        for entry in ("a.1", "x..y", "", "2x", "foo()"):
            self.assertFalse(self.builder.request({"mode": "serve", "entry": entry})["ok"])
        symlink = self.root / "pkg" / "web" / "extra.blood"
        symlink.symlink_to(self.root / "Bloide.html")
        self.assertFalse(self.builder.request({"mode": "check"})["ok"])

    def test_failed_calls(self):
        for item in ({"mode": "run"}, {"mode": "build", "targets": []},
                     {"mode": "check", "files": [{"path": "../bad", "text": ""}]},
                     {"mode": "test", "files": [{"path": "/test", "text": ""}]},
                     {"mode": "serve", "entry": "--version"},
                     {"mode": "build", "targets": [dict(TARGET, path="../bad.wasm")]},
                     {"mode": "build", "targets": [dict(TARGET, entry="error.main")]}):
            self.assertFalse(self.builder.request(item)["ok"], item)
        result = self.builder.request({"mode": "serve", "entry": "timeout.main"})
        self.assertIn("timed out", result["message"])

    def test_cancel(self):
        replies = []
        def build():
            replies.append(self.builder.request({"mode": "serve", "entry": "timeout.main"}))
        worker = threading.Thread(target=build)
        worker.start()
        time.sleep(.15)
        self.builder.stop()
        worker.join(timeout=2)
        self.assertFalse(worker.is_alive())
        self.assertEqual(replies[0]["message"], "Build stopped.")

    def test_local_api(self):
        server = self.builder

        def request(path, data=None, **headers):
            with closing(http.client.HTTPConnection(server.authority, timeout=2)) as conn:
                if data is None:
                    conn.request("GET", path)
                else:
                    conn.request("POST", path, json.dumps(data), headers)
                response = conn.getresponse()
                self.assertIsNone(response.getheader("Access-Control-Allow-Origin"))
                return response.status, response.read()

        self.assertEqual(request("/"), (200, b"editor"))
        self.assertEqual(request("/package.lock")[0], 404)
        args = {"Origin": server.origin, "X-Bloide-Web": server.token, "Content-Type": "application/json"}
        for k, v in (("Host", "elsewhere"), ("Origin", "https://other.invalid"), ("X-Bloide-Web", "")):
            self.assertEqual(request("/build", {"mode": "check"}, **{**args, k: v})[0], 403)
            self.assertEqual(request("/project", {}, **{**args, k: v})[0], 403)
        with closing(http.client.HTTPConnection(server.authority, timeout=2)) as conn:
            conn.putrequest("POST", "/build")
            for key, value in args.items():
                conn.putheader(key, value)
            conn.putheader("X-Bloide-Web", server.token)
            conn.putheader("Content-Length", "2")
            conn.endheaders(b"{}")
            self.assertEqual(conn.getresponse().status, 403)
        self.assertIsNone(json.loads(request("/project", {}, **args)[1])["project"])
        payload = {"name": "web", "files": [{"path": SOURCE, "text": "edited"}]}
        (self.root / "Bloide-project.json").write_text(json.dumps(payload))
        self.assertEqual(request("/Bloide-project.json")[0], 404)
        self.assertEqual(json.loads(request("/project", {}, **args)[1]), {"ok": True, "project": payload})
        for action in ("check", "test"):
            status, body = request("/build", {"mode": action}, **args)
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body), {"ok": True, "message": action + "ed"})


if __name__ == "__main__":
    unittest.main()
