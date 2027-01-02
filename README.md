# Bloide

Write, check and debug Blood on desktop or in a browser. Try the solar system project in [example](example/).

[Open the WASM playground](https://bloody-solutions.github.io/bloody-ide/play/). Edit `main.blood` and press **Run** to try the solar system example. Export a ZIP to keep a copy.

## One document engine

- [Bloody Editor](https://github.com/bloody-solutions/bloody-editor) handles text, history, search, navigation and visible row planning.
- [One revision](editor/revision) supplies desktop and WASM with Blood sources. Classic uses the same revision's browser bindings and document module.
- Bloide owns the UI, syntax, files, extensions, debugger and compiler. The packaged desktop app runs the compiler in Wasmtime. The web app runs it in a worker.
- Use `make editor` to fetch the dependency once. Subsequent builds reuse that checkout. Never edit generated files under `.build`.

## Build and test

Use Linux x86-64, GNU Make 4.2+, Git, Blood 0.0.26 and Clang 19. Set `BLOOD_CC` and `BLOOD_WASM_LD` if the executables are versioned.

- [Desktop](desktop/README.md) needs the native development libraries. Run `make check-desktop` then `.build/bloide example`.
- [Browser](wasm/README.md) needs wasm-ld, Node.js 24, npm, gzip and unzip. The existing browser tests need Playwright 1.62.0, Python 3.12 and Chromium.
- Run `make check-web` to rebuild Studio, stage Classic, package both editors and run the test suites. Move any existing Bloide-Pages.zip first.
- Run `make benchmark` to repeat the pinned editor's [CodeMirror comparison](https://github.com/bloody-solutions/bloody-editor/blob/main/BENCHMARKS.md).

## Use the editor

- Press Ctrl+P for files, Ctrl+Shift+P for commands and F5 to debug.
- [Classic](doc/editing.md) keeps multiple carets, [web previews](doc/web-apps.md) and its own saved workspace. Export a ZIP to transfer a project to the new editor.
- Open Extensions with Ctrl+Shift+X. Both browser frontends and desktop accept the same [extension packs](desktop/README.md#desktop-extensions).
