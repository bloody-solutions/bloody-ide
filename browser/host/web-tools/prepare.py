#!/usr/bin/env python3
"""Regenerate the offline blood-web workspace for the companion.

The Pages build consumes the prepared snapshot directly. Only maintainers
refreshing it need to download the two pinned source archives.
"""

import argparse
import hashlib
import io
from pathlib import Path, PurePosixPath
import re
import tarfile
import urllib.request
import zipfile


BLOOD = (
    "blood", "5e39bf1df33b6f948a10ad29dc8060682bf0233d",
    "36fb208d58bd6f8c749ca3d540fd16a3fa39a9d50f78456350c7fe72bf13f6ac",
)
WEB = (
    "blood-web", "7455e0ebf55a8fe4691380ed100dc1eef2054687",
    "7f097028f64257e37c8715fb9ba29bafae19e0a2d604e8cb8bd232df0f55dc10",
)


def files(source, path, keep):
    repo, commit, checksum = source
    if path:
        raw = path.read_bytes()
    else:
        url = f"https://codeload.github.com/anomalyco/{repo}/tar.gz/{commit}"
        with urllib.request.urlopen(url, timeout=120) as response:
            raw = response.read()
    if hashlib.sha256(raw).hexdigest() != checksum:
        raise ValueError(f"{repo} archive checksum mismatch")
    result = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r|gz") as archive:
        for member in archive:
            if not member.isfile():
                continue
            prefix, _, name = member.name.partition("/")
            if prefix != f"{repo}-{commit}" or ".." in name.split("/") or name.startswith("/"):
                raise ValueError("Invalid archive layout")
            if keep(name):
                result[name] = archive.extractfile(member).read()
    return result


def snapshot(web_path, blood_path):
    web = files(WEB, web_path, lambda name: (
        name in ("package.lock", "workspace.blood", "LICENSE")
        or (name.startswith(("js/", "pkg/", "examples/"))
            and not name.startswith("examples/blood-lang/"))))
    # Resolve exactly the dependency packages recorded by this blood-web
    # revision, then reference them as workspace members instead of Git deps.
    lock = web.pop("package.lock").decode()
    if set(re.findall(r'commit: "([a-f0-9]+)"', lock)) != {BLOOD[1]}:
        raise ValueError("Check upstream package.lock before vendoring new dependencies")
    deps = set(re.findall(r'path: "(pkg/[^"]+)"', lock))
    notices = {"LICENSE": "BLOOD-LICENSE", "THIRD-PARTY-NOTICES.md": "BLOOD-THIRD-PARTY-NOTICES.md",
               "UNICODE-LICENSE.txt": "UNICODE-LICENSE.txt"}
    blood = files(BLOOD, blood_path, lambda name: name in notices or (
        name.startswith("pkg/") and name.endswith(".blood")
        and not name.endswith(("_tests.blood", "_spec.blood", "/tests.blood"))
        and any(name.startswith(d + "/") for d in deps)))
    for src, dest in notices.items():
        web[dest] = blood.pop(src)
    if not deps or any(f"{d}/package.blood" not in blood for d in deps):
        raise ValueError("Incomplete Blood dependency tree")
    # Keep nested packages only if selected (sql.sqlite yes, sql.pg no).
    for name, body in blood.items():
        owner = next(d for d in PurePosixPath(name).parents if str(d / "package.blood") in blood)
        if str(owner) in deps:
            web[name] = body
    added = "".join(f'        "{d}",\n' for d in sorted(deps))
    web["workspace.blood"] = web["workspace.blood"].replace(
        b"members: [", b"members: [\n" + added.encode(), 1)
    for name in web:
        if name.endswith("/package.blood"):
            web[name] = web[name].replace(b", source: .Blood", b"")
    return web


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--web", type=Path, help="Local copy of the pinned blood-web .tar.gz")
    parser.add_argument("--blood", type=Path, help="Local copy of the pinned Blood .tar.gz")
    parser.add_argument("output", type=Path, nargs="?", default=Path("complete-web"),
                        help="New directory or .zip file")
    opts = parser.parse_args()
    if opts.output.exists():
        parser.error(f"{opts.output} already exists")
    content = snapshot(opts.web, opts.blood)
    if opts.output.suffix == ".zip":
        with zipfile.ZipFile(opts.output, mode="x") as archive:
            for name in sorted(content):
                entry = zipfile.ZipInfo(name)
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, content[name], zipfile.ZIP_DEFLATED, 9)
    else:
        opts.output.mkdir(parents=True)
        for name, body in content.items():
            dest = opts.output / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(body)
    print(f"Wrote {len(content)} files to {opts.output}")


if __name__ == "__main__":
    main()
