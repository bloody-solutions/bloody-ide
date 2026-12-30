"""Black-box test client for the compiled Blood launcher. Never shipped to users."""

from contextlib import closing
import http.client
import json
import os
import subprocess
from urllib.parse import urlsplit


class Client:
    def __init__(self, bundle, blood, timeout, launcher=None):
        cmd = [launcher or os.environ["BLOIDE_LAUNCHER"], "--root", str(bundle), "--blood", str(blood),
               "--timeout", str(timeout), "--no-browser", "--trust-projects"]
        self.process = subprocess.Popen(cmd, stdout=subprocess.PIPE, text=True)
        self.timeout = timeout
        try:
            url = urlsplit(self.process.stdout.readline().strip())
            assert url.hostname == "127.0.0.1" and url.scheme == "http" and url.fragment.startswith("bloide-web=")
            self.authority = url.netloc
            self.origin = "http://" + self.authority
            self.token = url.fragment.split("=")[1]
            assert len(self.token) == 43
        except BaseException:
            self.close()
            raise

    def request(self, data):
        with closing(http.client.HTTPConnection(self.authority, timeout=self.timeout + 10)) as conn:
            path = "/stop" if data["mode"] == "stop" else "/build"
            conn.request("POST", path, json.dumps(data), {
                "Origin": self.origin,
                "X-Bloide-Web": self.token,
                "Content-Type": "application/json",
            })
            response = conn.getresponse()
            body = response.read()
            assert response.status == 200, (response.status, body[:200])
            return json.loads(body)

    def stop(self):
        return self.request({"mode": "stop"})

    def close(self):
        self.process.stdout.close()
        if self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
                raise

