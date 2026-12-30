"""Package the offline editor with the native Blood launcher and its workspace."""
from pathlib import Path
import sys
import zipfile

TOOLS = Path(__file__).parent
SNAPSHOT = TOOLS.parent / "blood-web/workspace.zip"


def package(stage):
    output = stage / "Bloide-Web.zip"
    with zipfile.ZipFile(SNAPSHOT) as snapshot, zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as kit:
        for name in snapshot.namelist():
            data = snapshot.read(name)
            if name == "workspace.blood":
                if data.count(b"members: [") != 1:
                    raise ValueError("Check upstream workspace before adding the launcher")
                data = data.replace(b"members: [", b'members: ["launcher",', 1)
            kit.writestr(name, data)
        for source in sorted((TOOLS / "launcher").glob("*.blood")):
            kit.write(source, "launcher/" + source.name)
        kit.write(stage / "index.html", "Bloide.html")
        for item in (TOOLS / "WEB-TOOLS.md", *stage.glob("*.wasm.gz")):
            kit.write(item, item.name)
    return output


if __name__ == "__main__":
    package(Path(sys.argv[1]))
