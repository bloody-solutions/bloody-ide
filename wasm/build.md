# Build the browser editor

Run Make from the repository root. Studio uses the [same editor revision](../editor/revision) as desktop. Classic uses that revision's browser bindings and document module.

## Requirements

- Install GNU Make 4.2+, Git, Blood 0.0.26, Clang 19, wasm-ld 19, curl, tar, gzip, unzip and shasum.
- If Clang or wasm-ld has a version suffix, set `BLOOD_CC` and `BLOOD_WASM_LD` to the executable paths.
- Packaging and browser tests need Node.js 24, npm, Python 3.12, Playwright 1.62.0 and Chromium.
- The [Blood build](../wasm-build/packages.blood) verifies a pinned archive for the ZIP package. Set `BLOOD_SOURCE` to an absolute path for a local Blood 0.0.26 checkout.
- The web packages come from the verified `browser/host/blood-web/workspace.zip`. Run `make editor` to cache the editor checkout before working offline.

## Build targets

| Command | Result |
| --- | --- |
| `make -C wasm-build check` | Check the staged app |
| `make -C wasm-build test` | Run its Blood tests |
| `make -C wasm-build dev` | Compile Studio at optimisation level 1 |
| `make wasm` or `make -C wasm-build release` | Compile Studio at level 3 with full link-time optimisation |
| `make classic` | Stage the pinned document module, adapter and tests |
| `make check-web` | Build and test both editors and produce `Bloide-Pages.zip` |

The [build tool](../wasm-build/main.blood) generates `wasm/studio.wasm.gz` for packaging. Leave it out of Git. Move any existing ZIP before running the full checks.

## Packaging

- [The packager](package.mjs) verifies each module's exports, checks for zero imports and requires the sealed standard library.
- Offline HTML embeds the compiler and blocks network connections. Split hosting keeps `compiler.wasm.gz` beside the HTML. Pages shares one versioned compiler with Classic.
- The [UI timing test](test-ui.py) measures synchronous edits from `beforeinput` through layout. At each size it discards 20 warm-ups, measures 100 edits and checks the updated row and saved file. Lower is better.

## Runtime boundary

- [The browser host](host.js) sends events to [the Blood bridge](src/bridge.blood). The bridge exposes create, event and drain. Draining a larger response never repeats the edit.
- [Studio](src/studio.blood) applies commands to the shared [file buffer](../desktop/src/buffer.blood). [Painting](src/paint.blood) reuses rows by line number and lexer state, then sends changed markup to the host.
- [Compiler jobs](src/jobs.blood) manage entry selection, checks, test discovery, breakpoints and debugger actions. [The worker](worker.js) runs the compiler separately from the editor.
- Both browser editors use the same extension panel and [pack adapter](../browser/host/extension-host.js). Desktop shares the Blood pack validation and highlighting.
