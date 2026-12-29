"""Package an existing Bloide browser build for GitHub Pages."""

import argparse
from pathlib import Path
from shutil import copyfile
from zipfile import ZIP_DEFLATED, ZipFile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path, help="built Bloide.html")
    parser.add_argument("-o", "--output", type=Path, default=Path("Bloide-Pages.zip"),
                        help="new .zip file or empty folder (default Bloide-Pages.zip)")
    parser.add_argument("--asset", action="append", type=Path, default=[],
                        help="additional file to place beside index.html (repeatable)")
    args = parser.parse_args()
    files = {"index.html": args.html}
    names = {"index.html", ".nojekyll"}
    for asset in args.asset:
        name = asset.name
        if not name or "\\" in name or name.casefold() in names:
            parser.error(f"Invalid or duplicate asset name {name!r}")
        names.add(name.casefold())
        files[name] = asset
    for source in files.values():
        if not source.is_file():
            parser.error(f"Expected a local file at {source}")

    out = args.output
    try:
        if out.suffix.lower() == ".zip":
            out.parent.mkdir(parents=True, exist_ok=True)
            with ZipFile(out, "x", compression=ZIP_DEFLATED) as archive:
                archive.writestr(".nojekyll", b"")
                for name, source in files.items():
                    archive.write(source, name)
        else:
            out.mkdir(parents=True, exist_ok=True)
            if any(out.iterdir()):
                parser.error(f"Choose an empty output folder to avoid publishing unrelated files in {out}")
            (out / ".nojekyll").touch()
            for name, source in files.items():
                copyfile(source, out / name)
    except OSError as error:
        parser.error(str(error))
    print(f"Packaged {out} with .nojekyll, " + ", ".join(files))


if __name__ == "__main__":
    main()
