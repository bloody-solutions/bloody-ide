- Before starting work, read and follow the [Bloody Solutions guidelines](https://github.com/bloody-solutions/.github/blob/main/AGENTS.md).
- If offline, use `AGENTS.md` from a local clone of `bloody-solutions/.github`.

## Web

- Use Node.js 24 and Python 3.12. Run the following in a fresh checkout.
- Install Playwright in a virtual environment with `python3 -m pip install playwright==1.62.0`.
- Install Chromium with `python3 -m playwright install --with-deps chromium`.
- Run `make check-web` to install npm dependencies, build and test both editors.
- To build only, run `npm ci --prefix browser/host --ignore-scripts` and `bash pages/build.sh`.
- Move any existing `Bloide-Pages.zip` before rebuilding.

## Desktop

- Install the [native dependencies](desktop/README.md#build-from-the-repository).
- Use the Blood version in `desktop/workspace.blood`.
- On Linux, set `BLOOD_CC=/usr/bin/clang-19` if Clang is versioned.
- Run `make check-desktop` to type-check and test the staged desktop app.
- Build with `BLOIDE_FETCH_WGPU=1 bash desktop/build.sh release`.

## Performance

- Run `make benchmark` to compare the bundled Blood document engine with CodeMirror.
- Rebuild changed Blood modules before comparing them. See the [editor guide](browser/host/blood-editor/README.md).
