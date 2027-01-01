# Bloide for WebAssembly

The browser opens a Blood application and starts a second Blood module on demand to check, run, test or debug the project. Both modules have zero WebAssembly imports. The packager verifies the exports and sealed standard library. The editor uses the same document pages, selection, history, commands, lexer and file buffer as the native desktop build.

## Use it

Open the standalone HTML in a current Chromium browser. It works offline. On Pages the compiler loads on the first compiler command or background check. Use **File > Open ZIP project** to import UTF-8 files with relative paths. **Save** and automatic saves use browser storage. Keep a ZIP backup, especially when using private windows or moving the HTML. Different file URLs can have different browser storage.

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

The browser handles some key combinations itself. The menus provide alternatives. The compiler accepts up to 256 source files and 1.5 million UTF-16 units. ZIP import allows up to 256 files, 6 MB per file and 12 MB of text overall. Browser storage can be smaller. The outline shows up to 300 declarations. Symbol lookup uses lexical scope and declines ambiguous renames. Undo applies to the current file. Formatting checks delimiters and token preservation. Use **Check** to run the compiler.

Use **View > Extensions** or the box in the activity bar. Install **Moonlit Ink** for its theme and .ink syntax highlighting or **Indigo Icons** for file and settings icons. **Import JSON** accepts desktop Bloide packs. Use **View > Switch colour theme** to search installed and built-in themes. Changes apply immediately. Export your packs separately from project ZIPs.

On Pages, **Classic** opens the earlier editor and its original saved workspace. Both editors share installed packs on the same origin and keep separate workspaces. Transfer work with ZIP export and import. Classic retains the web preview tools, subset interpreter and exporter, multiple carets and Countess sequences. These features are outside the standalone Blood build.

## Package and test

From `projects/bloide`, use Node 24, npm, Bash, gzip, Python and Playwright with Chromium. The bundled release module is checked in so packaging needs no native toolchain.

```sh
npm ci --prefix browser/host --ignore-scripts
mkdir -p .build
bash pages/compiler.sh "$PWD/.build/compiler.wasm"
gzip -9nc .build/compiler.wasm > .build/compiler.wasm.gz
node wasm/package.mjs .build/compiler.wasm.gz .build/Bloide-WASM.html
python3 -B wasm/test-ui.py .build/Bloide-WASM.html --bench
python3 -B wasm/test-compiler.py .build/Bloide-WASM.html
```

For HTTP hosting, use `node wasm/package.mjs .build/compiler.wasm.gz .build/web/index.html --split` and serve the entire output directory. The repository Pages build uses `--pages` to share Classic's hashed compiler and expose the Classic link. Offline HTML embeds the compiler and blocks network connections.

The optional timing sample runs 20 warm-up edits and 100 measured edits at each size. Each measurement starts at a synthetic beforeinput event and includes the Blood edit, DOM update and synchronous layout. The test verifies one row change per edit and the saved document. It excludes hardware input, painting to screen, background jobs and network time.

## Rebuild the application

Use Blood 0.0.26, Clang, wasm-ld, Node.js and unzip. Set `BLOOD_SOURCE` to a matching upstream checkout to build offline. Otherwise the script downloads and verifies a pinned source archive for the Blood ZIP package. The extension panel uses the pinned Blood web packages in `browser/host/blood-web/workspace.zip`. Run these steps before packaging a source change.

```sh
bash wasm/build.sh check
bash wasm/build.sh test
bash wasm/build.sh release
```

The release uses optimisation level 3 and full link-time optimisation. Commit the regenerated `wasm/studio.wasm.gz` with the sources. The development build uses level 1.

## Runtime boundary

- `src/bridge.blood` exposes create, event and drain. Each event returns a sequence of three length-prefixed UTF-8 fields per effect. A larger output buffer drains the previous result without repeating an edit.
- `src/studio.blood`, `actions.blood`, `commands.blood` and `project.blood` own application state, key bindings, editing policy, project validation, serialisation, imports and exports.
- `src/paint.blood` keeps a visible row cache indexed by line number and lexer state. It updates only affected rows for ordinary typing. `shell.blood` produces the UI markup. `symbols.blood` and `format.blood` handle language tools.
- `src/jobs.blood` owns entry selection, checks, test discovery, sequencing, diagnostics, breakpoints and debugger actions.
- `extensions/` shares pack validation and highlighting with desktop. Both browser editors use the same Blood panel, controller and styles from `browser/host/blood-ui/extension_*.blood` and the browser adapter in `browser/host/extension-host.js`.
- `host.js` adapts browser events, geometry, DOM, storage, timers, clipboard, file APIs and WebAssembly memory. `worker.js` loads isolated compiler instances and marshals the compiler ABI. No JS editor framework, parser, interpreter or application model ships in the new target.
