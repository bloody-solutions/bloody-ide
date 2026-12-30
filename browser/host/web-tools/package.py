"""Attach the offline workspace and local companion to this exact editor build."""
from pathlib import Path
import shutil
import sys
import zipfile

tools = Path(__file__).parent
stage = Path(sys.argv[1])
output = stage / "Bloide-Web.zip"
shutil.copyfile(tools.parent / "blood-web/workspace.zip", output)
with zipfile.ZipFile(output, "a", compression=zipfile.ZIP_DEFLATED) as kit:
    kit.write(stage / "index.html", "Bloide.html")
    for item in (tools / "bloide_web.py", tools / "WEB-TOOLS.md", *stage.glob("*.wasm.gz")):
        kit.write(item, item.name)
