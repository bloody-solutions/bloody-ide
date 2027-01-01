# Bloide for WebAssembly

Studio and [desktop](../desktop/README.md) compile the same [Bloody Editor](https://github.com/bloody-solutions/bloody-editor) sources. A separate worker loads the Blood compiler on the first run, test, debug command or background check.

## Use it

- Open the standalone HTML in Chromium to work offline. On Pages, use **File > Open ZIP project** to import UTF-8 files with relative paths.
- Save and autosave use browser storage. Export a ZIP before leaving a private window or moving the HTML file. A different file URL can use a separate store.
- Use **View > Extensions** for themes, syntax and icons. **Import JSON** accepts [desktop packs](../desktop/extensions.md). Export packs separately from projects.
- **Classic** keeps a separate workspace but shares installed packs on the same origin. Transfer projects by ZIP. Classic includes [web previews](../doc/web-apps.md), multiple carets and the subset exporter.

| Action | Key or control |
| --- | --- |
| Open a file in the project | Ctrl+P |
| Search commands | Ctrl+Shift+P |
| Extensions | Ctrl+Shift+X |
| Find and replace | Ctrl+F |
| Go to a line | Ctrl+G |
| Complete a word | Ctrl+Space |
| Definition, references, rename | F12, Shift+F12, F2 |
| Format file or selection | Shift+Alt+F or Ctrl+Alt+F |
| Run, check, test | Ctrl+Enter or toolbar controls |
| Toggle a breakpoint | Click the line number |
| Start or resume debugging | F5 |
| Step in, over, out | F11, F10, Shift+F11 |
| Stop the worker | Shift+F5 |

Use the menus if the browser intercepts a shortcut. Undo applies to the current file. Bloide declines ambiguous renames. Formatting checks delimiters and token preservation. **Check** runs the compiler.

## Limits

- The compiler accepts 256 files and 1.5 million UTF-16 units. The outline shows up to 300 declarations.
- ZIP import allows 256 files, 6 MB per file and 12 MB of text overall. Browser storage may be smaller.

## Package and test

From the repository root, `make check-web` builds and tests Studio and Classic. Move any existing `Bloide-Pages.zip` first. See the [build requirements](build.md).

## Rebuild the application

Run `make wasm` to compile Studio. Git ignores the generated `wasm/studio.wasm.gz`. The [build guide](build.md#build-targets) covers checks, tests and development builds.

## Runtime boundary

Blood handles edits, commands and row layout. JavaScript connects the browser to the app and the isolated compiler worker. See [how an edit reaches the screen](build.md#runtime-boundary).
