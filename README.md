# Bloide

[Open Bloide](https://natalie-o-perret.github.io/bloide/) to write and run Blood in the browser. The example calculates how long sunlight takes to reach each planet. Delete a row in `src/catalog.blood` to see the array length diagnostic, then undo the change and run the project.

## How Bloide runs

The browser loads the [blood-web interface](browser/host/blood-ui), [Blood editor](browser/host/blood-editor) and [formatter](browser/host/blood-format) as WebAssembly. The interface renders navigation, menus, editor tools, settings, diagnostics and the debugger with blood-web. Each tab has its own indexed text buffer and undo history. Use Ctrl+D to select the next occurrence, Alt+click for another caret, and Ctrl+F for search and replace. CodeMirror is no longer a dependency.

The local [Web Tools launcher](browser/host/web-tools/launcher) is a native Blood program. From the extracted kit, start it with `blood run bloide.launcher.main -- --trust-projects` for projects you trust. It needs no Python installation.

JavaScript still connects the browser to the modules, paints visible text, coordinates the project, implements language services and provides the optional interpreter and standalone subset exporter. The HTML, CSS and JavaScript grammars use Lezer. Python is used in repository tests and packaging.

## Build and test

Run these commands from `projects/bloide` on Linux with Node.js 24, npm, Python 3.10+, Bash, gzip and sha256sum. The repository includes the Blood 0.0.26 WebAssembly compiler, parser, lexer, standard library and reference catalogue. The build reassembles the compiler and its sealed library components from `wasm-port/prebuilt/` and verifies the module before use. You can build the web editor without a native Blood installation.

```sh
npm ci --prefix browser/host --ignore-scripts
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install playwright==1.62.0
python3 -m playwright install chromium
bash pages/check.sh
```

Set `CHROMIUM` to an existing Chrome or Chromium executable to skip the browser download. The checks exercise the compiler, parser, editor and debugger. Browser tests serve the ZIP at a nested URL, including tests for background type checking, Ctrl+wheel, formatting and project-wide rename.

To build without running the checks, run `bash pages/build.sh`. Both commands create `Bloide-Pages.zip` and refuse to overwrite an existing archive. Move the previous ZIP before rebuilding.

```sh
unzip Bloide-Pages.zip -d dist
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [the local preview](http://127.0.0.1:8000/). Keep `index.html` beside its compressed compiler, `Bloide-Web.zip` and the MP4 clips. The [project workflow](../../.github/workflows/bloide-pages.yml) tests pull requests. After a merge to main, it sends the tested site to the [shared publisher](../../.github/workflows/publish-site.yml) for `site/bloide`. The main Pages workflow serves that branch at `/bloide/`.

### Rebuild Blood modules

The normal build uses the checked-in WebAssembly modules. To regenerate them, install Blood 0.0.26, Clang, wasm-ld and unzip, then run these commands after installing npm dependencies.

```sh
bash browser/host/blood-editor/build.sh
bash browser/host/blood-format/build.sh
bash browser/host/blood-ui/build.sh
```

For reproducible [document benchmarks](browser/host/blood-editor/README.md) keep the comparison packages in a separate directory. For an end-to-end comparison, supply the HTML files from the two Pages builds to `python3 browser/benchmark_editor.py old/index.html new/index.html`. This measures typing into a Blood file, including Playwright and a synchronous browser layout read, with a warm-up and alternating run order. It verifies the displayed line and the entire saved file. It excludes network and compiler downloads and does not measure screen presentation.

Run the same comparison with `--browser-time` to isolate the interval inside Chromium from `beforeinput` until the edited line contains the expected text and layout has been synchronised. Both modes extend the first identifier in 50- and 5,000-line files. They exclude delayed completion, type checking and the next screen refresh.

## Editing

Use the **Back** and **Forward** arrows beside the tabs or press **Alt+Left** and **Alt+Right** to revisit files, definitions, search matches and diagnostics. A new jump after going back starts a new path.

Close all tabs in **Blood Dracula** to see the animated castle. The animation continues in **Focus mode** (Ctrl+Shift+Enter) and stops when you open a file. Turn off **Dracula animations** in **Editor settings** or enable reduced motion on your device for the still version. The side buttons, Run and Debug have short arcade sounds in this theme. **Dracula button sounds** controls these effects and the welcome screen audio separately from the heartbeat.

Click the castle for the Countess. Her first visit is a laugh. Click again for a new line or strike a bat to change her next reply. The two torn flags move with the wind. Pages loads one short film per encounter, with 52 clips in all, including eight profane taunts. Offline, in the standalone HTML or when playback fails, four embedded performances keep working. Reduced motion uses a still portrait with captions.

The `*.rgba.mp4` clips pack two matching 392 x 326 planes into each 392 x 652 frame. The upper half contains straight colour and the lower half contains the greyscale opacity mask. Bloide composites the decoded portrait over the live landscape. Keep both planes in the same frame when replacing a performance so dropped frames cannot separate the hair or hand from its mask.

The hair edge is stabilised before encoding. Smooth the tracked contour across seven frames, then filter the premultiplied colour and opacity together across five frames at the rim. Keep the centre of the face and the hand out of the filter, and preserve the original fade timing.

Click inside the code and hold **Ctrl** while scrolling down to enlarge the text or up to shrink it. On macOS, Command works too. Bloide saves the size locally across editor tabs. You can also choose it in **Editor settings**.

Use **Edit** or right-click the code to format the **selection** (Ctrl+Alt+F), **document** (Shift+Alt+F) or **project**. Project formatting includes unopened Blood files and skips malformed files. One undo reverses the whole operation. Bloide's formatter uses your indent size and keeps comments and string contents intact.

**Save** (Ctrl+S or Command+S) immediately saves the workspace in this browser and formats the active Blood file by default. Turn off **Format on save** in Editor settings for manual formatting only. Background autosave never reformats your work.

For a copy on disk, open the arrow beside **Save** and choose **Download file** or **Export project as ZIP**. These commands export the current contents without formatting them. If browser storage is full or unavailable, export before closing the tab.

### Generic functions and Option

Hover a parameter to see the name of its function in the same colour as in the editor. Hover a type parameter to see its declaration. Ctrl+click jumps to it and F2 renames it within its scope. When you write an unbound `Some(x)`, Bloide underlines the call in the current file, even inside a function that nobody calls. Hover or right-click **Some** and choose **Qualify as Option.Some**. Patterns such as `.Some(x) => x` stay intact.

**Run**, **Check**, **Run tests** and **Debug** use the same Blood compiler for generic functions, structs and enums, custom trait bounds, exhaustive matching and ownership checks. Each command checks the code reachable from its selected entry point. For example, an invalid call inside a test is reported by **Run tests** even when it is unreachable from `main`.

A generic function returning a value of type `T` can accept a fallback of that same type. Use `move` on parameters whose ownership the function takes.

```blood
fn proot<T>(move tata: Option<T>, move fallback: T) -> T {
    match tata {
        .Some(x) => x
        .None => fallback
    }
}

test "fallback" {
    assert proot(Option.Some(42i32), 0i32) == 42i32
    assert proot<i32>(Option.None, 7i32) == 7i32
}
```

## Web apps

Choose **File → New project**. Export your current project first if you need to keep its sources.

| Template | What to try | Build location |
| --- | --- | --- |
| Web App | Change the increment in `src/main.blood` while the counter is running | Browser, using Bloide's subset compiler |
| Web Islands | Add a task, change the filter and click the independent counter | Browser for the included modules, local compiler for edited Blood |
| Static Site | Generate multiple pages with static HTML, taps and interactive islands | Local compiler |
| Full Stack | Run a server with SSR, SQLite, event streams and live updates | Local compiler |

**Help → Web documentation** opens the offline guides and searchable [blood-web v4](https://github.com/anomalyco/blood-web/tree/7455e0ebf55a8fe4691380ed100dc1eef2054687) API. Try searching `web.View.button` and opening its source. Use Ctrl+Space in HTML, CSS and Blood, F1 for contextual help and F12 on Blood declarations. Suggestions include inline CSS, custom properties, classes, IDs, file paths, `data-bw-*` attributes and configured WASM outputs.

Inside inline SVG, hover a name such as `viewBox`, `path` or `stroke-width` for its description. F1, right-click help and Ctrl+Space use the same offline SVG catalogue. HTML suggestions resume inside `foreignObject`.

### Browser preview

Open a folder with an `index.html` at its root, or choose **View → Live preview**. Use **Run** to restart. Linked local stylesheets update in place. HTML edits preserve unchanged islands. The preview keeps the last working page if a build fails.

- Plain HTML and CSS need no runtime. Try `<button data-bw-tap="toggle" data-bw-target="note">Show</button><p id="note" hidden>Hello</p>` for declarative interaction without WASM.
- The small **Web App** template connects `data-bw-action` and `data-bw-value` inside `#app` to `init() -> i64`, `update(state: i64, action: i64) -> i64` and `draw(state: i64) -> str`.
- For **Web Islands**, use one root per instance, for example `<div data-bw-island="counter" data-bw-src="counter.wasm"></div>`. You can import your own zero-import blood-web WASM modules. For stateful hot reload, use the framework's snapshot-capable `web.host.dispatch` entry point.
- The browser sanitises the page and isolates it from editor storage. The preview blocks external requests and arbitrary scripts. Use embedded images or inline SVG. For server APIs, use the local tools.

**Export** rebuilds the site ZIP with the required CSS, JS, WASM and licences. Extract the browser-built site and open `index.html` offline or publish its contents. **Ctrl+S** saves in browser storage. **Export project as ZIP** keeps the editable sources.

### Native builds

Choose **Run → Download Web Tools + project** to include the current sources, or [download the blank kit](https://natalie-o-perret.github.io/bloide/Bloide-Web.zip). Extract it and follow [the Web Tools guide](browser/host/web-tools/WEB-TOOLS.md) for Blood 0.0.26, Clang and wasm-ld. Only launch trusted projects. Native builds, tests, generators and servers run with your computer's permissions.

The kit overlays your files on the pinned workspace. `blood-web.json` maps WASM paths to Blood entry points, selects a site generator or configures a server. Use **Run → Check web workspace** or **Run → Run tests** to check the native workspace. Export the sources before stopping the launcher. Each session has a temporary server database and can use a different local storage origin.

### Maintaining the web bundle

`browser/host/web-tools/prepare.py` reproduces the pinned `blood-web/workspace.zip` from the two verified source archives. The browser build checks its digest, indexes the Blood packages and bundles the examples. The counter and to-do templates use `web.host.dispatch` in place of `web.host.dispatch_bare`. To regenerate the two shipped WASM files, open **Web Islands** in the local editor, export the site and copy `counter.wasm` and `todo-mini.wasm` into `browser/host/blood-web/`. Set `BLOIDE_NATIVE_WEB=1` for the additional native integration checks on Ubuntu with the pinned Linux toolchain.

## Running Blood

**Run** or Ctrl+F5 invokes the port of the Blood 0.0.26 compiler. The first compiler command fetches its compressed module beside the editor on Pages. The self-contained HTML embeds the module. Subsequent checks and runs reuse the compiled module with fresh linear memory and a fresh simulated disk. Files and terminal output stay in the tab. Stop discards the worker.

Bloide checks syntax as you type. After a 600 ms pause, Blood WASM checks the entry point and the definitions it reaches in the background. The same check runs when restoring a modified project. It never executes the program or opens the terminal. The first check can take longer while the compiler loads. Choose **Check with Blood WASM** for a manual check and full terminal output.

**Run tests** discovers declarations with the Blood parser, including inline tests and suites without `main`. It compiles each selected test once in a fresh WASM instance. A failure links to its source and later tests still run. The totals count declarations. Beside each name, the terminal shows the number of cases or trials.

```blood
test "seeds" (seed: u64, x: i32, b: bool, bytes: [u8; 3]) {
    assert seed < 8u64
}

@seed(42)
@trials(12)
prop "positive" (x: u8) where x > 0u8 {
    assert x != 0u8
}
```

- A parameterised `test` starts with a `u64` seed. Blood runs seeds 0 through 7. Other inputs can be integers, booleans, fixed byte arrays and an optional final `mut t: std.Tape`.
- A `prop` uses Blood's generator and shrinker. The first attempt uses all-zero draws. Further attempts use the declared seed or a deterministic seed derived from the name. The default is 100 accepted trials. A `where` guard filters inputs. Exhausting the rejection budget fails the property.
- On failure the terminal shows the seed and original replay token when available. If Blood finds a smaller failing input it also shows a reduced token. For command-line replay use `blood test --replay '<token>' --engine vm` in the same project.
- The browser provides draws for integers, booleans, strings, `Option` and `Vec`. Custom types can implement `std.Draw` and `std.Show`. Generators requiring host services still need native Blood.

**Debug** compiles the program once, then suspends the VM at source locations. Press F5 to start or continue, F10 to step over, F11 to step into and Shift+F11 to step out. Without breakpoints the VM stops at the first executable line. Selecting a stack frame shows its live values. Compiler-generated instructions may share a line or have no source location. The inspector shows bounded previews of available slots and direct fields, including the active enum variant.

**Run with interpreter** and **Run** with interactive console input use the separate subset interpreter. Debug and tests never retry a compiler failure in the interpreter. The terminal badge identifies the engine.

The editor underlines syntax errors and checks the entry named in `package.blood` as you type. If a single zero-argument function looks like a spelling mistake, hover or right-click it for a rename suggestion. Run and Check also mark compiler errors where Blood provides enough detail. For a type mismatch, hover the marked expression to compare the expected and actual types. If the returned array length differs from its fixed return annotation, you can apply the suggested length from the tooltip. If the compiler only identifies a function, Bloide marks that declaration. Errors without an identifiable location stay in the terminal. Use F8 and Shift+F8 to navigate a file's errors or Ctrl+Shift+M to open Problems.

Hover or Ctrl+click a declaration to find its usages. On a reference the same action opens the definition. On macOS use Command+click. Right-click a symbol in the editor or outline for related actions. Shift+F10 opens the menu at the cursor. The browser may require permission to paste from the menu. The standard paste shortcut still works.

Press **F2** on a declaration or use, or right-click it and choose **Rename symbol**. Review the affected files and press Enter to rename the symbol. Bloide follows resolved references across open and closed files, including tests and string interpolations. It leaves plain text, comments and other bindings alone. A matching entry in `package.blood` is updated too. Blood requires a binary entry with `needs` to be named `main`.

Undo or redo from any affected file applies to the whole rename while that edit is next in all the affected histories. If you've edited another affected file since then, undo the later changes there first. Renaming uses the editor's symbol index. Check unfamiliar constructs or ambiguous receivers with the compiler before exporting.

Right-click a folder, the project name or a blank area in Explorer to create files and folders. A folder menu can also search inside the folder, rename it, copy its relative path or download it as a ZIP. Renaming a folder keeps open tabs and unsaved edits. Removing items only affects the browser workspace. A tab's menu can reveal the file in Explorer or close a group of tabs.

While paused, hover a local, parameter or field to inspect its value in the selected stack frame. Press F1 on a name for the same view. Expand a struct or enum to inspect up to 12 direct fields. Values are bounded previews taken at the breakpoint, so hovering does not execute user code.

**Export .wasm (subset)** uses the independent Bloide exporter. This produces a standalone, import-free WebAssembly binary for supported functions, arrays, structs, loops, integers, strings and output. It does not expose a general Blood to WASM backend. Call the exported `main()` for an exit status. Read `stdout_len.value` bytes of UTF-8 at `stdout.value` in the exported memory.

## Scope of the port

The editor passes local application sources as separate units in a single package. It honours the root manifest's entry name or looks for a zero-argument `main`. Keep test files under `tests/` or use the `_tests.blood` or `_spec.blood` suffix. Run, Check, Debug and Run tests share the Blood 0.0.26 standard library. The compiler download includes the sealed library image, so no additional endpoint or package installation is needed. The standalone HTML also contains this image.

`browser_std.py` prepares all 388 production Blood units from the upstream `std` package. Two units have browser adaptations. `sys/host.blood` sends standard output and errors to the terminal. `gen.blood` keeps generator state in the isolated VM heap. Blood builds a separate standard library store for this guest. `embed_std.py` packs its manifest, genesis, backing store and name table into the `bloide.std.v1` custom section. `web_std.blood` mounts that image in a fresh simulated filesystem and loads definitions as the compiler needs them. Project files stay in the untrusted application package.

The library includes APIs with platform requirements. The browser VM has no native FFI, host filesystem, sockets or process access. An operation that needs them can fail at compile or execution time. Use native Blood for those operations, external packages or full workspace configuration. Interactive console input still selects the separate subset interpreter.

The official compiler builds and links Blood intermediate representation in memory and its VM executes the resulting program. The compiler and VM are prebuilt as WebAssembly. `wasm-port/prepare.py` adapts Blood's in-memory K2 test entry points to the production compiler. The simulated disk has no host files or descriptors. The query runs in read-only mode. The VM uses Blood's `OmitImplicit` link policy to avoid compiling native runtime roots and the native test wrapper for each edit. Explicit calls and task-box requirements still go through the linker. `debug.py` retains compiler source maps by unit id and exposes a yield point in the VM dispatch loop. The debugger keeps a session handle in the worker, including the live stack, heap and remaining step budget. It needs no shared memory or cross-origin isolation. `output.patch` adds terminal capture and keeps the property generator's tape alive across VM calls. `web_cases.blood` runs the compiler's selected-test dispatcher and reports its verdict.

Each job accepts up to 256 user files and 1.5 million UTF-16 code units in aggregate. The VM has a two-million-step budget per execution or trial, a combined 1 MiB output limit and a 60-second worker timeout for compilation and execution. Debug output is delivered at each pause and on completion. Time spent inspecting a paused program does not count towards the worker timeout. Native features and large builds may exceed these limits.

## Compiler and single-file builds

The browser loads the bundled compiler only when needed. Its source is [Blood v0.0.26](https://github.com/anomalyco/blood/tree/v0.0.26) with the adapters under [wasm-port](wasm-port). See the [MIT licence](terminal/BLOOD-LICENSE.txt), [third-party notices](BLOOD-NOTICES.txt), [Unicode licence](UNICODE-LICENSE.txt) and the font licences under `browser/host/fonts`.

To rebuild the compiler, use Blood 0.0.26, Clang 19, wasm-ld 19 and patch. Allow several minutes and roughly 10 GiB of RAM for a cold build.

```sh
git clone --branch v0.0.26 --depth 1 https://github.com/anomalyco/blood.git upstream
bash wasm-port/build.sh upstream
node wasm-port/test.mjs
bash pages/build.sh .build/port/blood.wasm .build/rebuilt.zip
```

To produce a single HTML file that even works from disk with no network, use the bundled compiler and the npm dependencies from the first step.

```sh
mkdir -p .build
bash pages/compiler.sh .build/offline.wasm
(cd browser/host && BLOIDE_INLINE=1 BLOIDE_COMPILER=../../.build/offline.wasm node build.mjs)
```

The output is `Bloide.html`. The editor checks and stores files in the browser. Export a project ZIP to back up your work.
