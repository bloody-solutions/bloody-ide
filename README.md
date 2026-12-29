# Bloide

[Open Bloide](https://natalie-o-perret.github.io/bloide/) to write and run Blood in the browser. The example calculates how long sunlight takes to reach each planet. Delete a row in `src/catalog.blood` to see the array length diagnostic, then undo the change and run the project.

## Build and test

Run these commands from `projects/bloide` on Linux with Node.js 24, npm, Python 3.10+, Bash, gzip and sha256sum. The repository includes the Blood 0.0.26 WebAssembly compiler, parser, lexer and standard library catalogue. You can build the web editor without a native Blood installation.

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

Open [the local preview](http://127.0.0.1:8000/). Keep `index.html` beside its compressed compiler. The [project workflow](../../.github/workflows/bloide-pages.yml) tests pull requests. After a merge to main, it sends the tested site to the [shared publisher](../../.github/workflows/publish-site.yml) for `site/bloide`. The main Pages workflow serves that branch at `/bloide/`.

## Editing

Use the **Back** and **Forward** arrows beside the tabs or press **Alt+Left** and **Alt+Right** to revisit files, definitions, search matches and diagnostics. A new jump after going back starts a new path.

Click inside the code and hold **Ctrl** while scrolling down to enlarge the text or up to shrink it. On macOS, Command works too. Bloide saves the size locally across editor tabs. You can also choose it in **Editor settings**.

Use **Edit** or right-click the code to format the **selection** (Ctrl+Alt+F), **document** (Shift+Alt+F) or **project**. Project formatting includes unopened Blood files and skips malformed files. One undo reverses the whole operation. Bloide's formatter uses your indent size and keeps comments and string contents intact.

Saving the active Blood file formats it by default. Turn off **Format on save** in Editor settings for manual formatting only. Background autosave never reformats your work.

### Generic functions and Option

Hover a type parameter to see its declaration. Ctrl+click jumps to it and F2 renames it within its scope. When you write an unbound `Some(x)`, Bloide underlines the call in the current file, even inside a function that nobody calls. Hover or right-click **Some** and choose **Qualify as Option.Some**. Patterns such as `.Some(x) => x` stay intact.

The browser interpreter supports inferred and explicit type arguments, generic structs and matching on `Option` in tests and debugging. It handles a subset of Blood. Use **Check with Blood WASM** for compiler diagnostics on the entry point and the functions it calls.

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

## Running Blood

**Run** or Ctrl+F5 invokes the port of the Blood 0.0.26 compiler. The first check or run fetches its compressed module beside the editor. Subsequent checks and runs reuse the compiled module with fresh linear memory and a fresh simulated disk. Files and terminal output stay in the tab. Stop discards the worker.

Bloide checks syntax as you type. After a 600 ms pause, Blood WASM checks the entry point and the definitions it reaches in the background. The same check runs when restoring a modified project. It never executes the program or opens the terminal. The first check can take longer while the compiler loads. Choose **Check with Blood WASM** for a manual check and full terminal output.

**Debug**, **Run tests**, interactive console input and **Run with interpreter** use Bloide's limited interpreter. The engine is identified in the terminal. Debug offers breakpoints, stepping, stack frames and locals. Compiler errors do not silently trigger another execution.

The editor underlines syntax errors and checks the entry named in `package.blood` as you type. If a single zero-argument function looks like a spelling mistake, hover or right-click it for a rename suggestion. Run and Check also mark compiler errors where Blood provides enough detail. For a type mismatch, hover the marked expression to compare the expected and actual types. If the returned array length differs from its fixed return annotation, you can apply the suggested length from the tooltip. If the compiler only identifies a function, Bloide marks that declaration. Errors without an identifiable location stay in the terminal. Use F8 and Shift+F8 to navigate a file's errors or Ctrl+Shift+M to open Problems.

Hover or Ctrl+click a declaration to find its usages. On a reference the same action opens the definition. On macOS use Command+click. Right-click a symbol in the editor or outline for related actions. Shift+F10 opens the menu at the cursor. The browser may require permission to paste from the menu. The standard paste shortcut still works.

Press **F2** on a declaration or use, or right-click it and choose **Rename symbol**. Review the affected files and press Enter to rename the symbol. Bloide follows resolved references across open and closed files, including tests and string interpolations. It leaves plain text, comments and other bindings alone. A matching entry in `package.blood` is updated too. Blood requires a binary entry with `needs` to be named `main`.

Undo or redo from any affected file applies to the whole rename while that edit is next in all the affected histories. If you've edited another affected file since then, undo the later changes there first. Renaming uses the editor's symbol index. Check unfamiliar constructs or ambiguous receivers with the compiler before exporting.

Right-click a folder, the project name or a blank area in Explorer to create files and folders. A folder menu can also search inside the folder, rename it, copy its relative path or download it as a ZIP. Renaming a folder keeps open tabs and unsaved edits. Removing items only affects the browser workspace. A tab's menu can reveal the file in Explorer or close a group of tabs.

While paused, hover a local, parameter or field to inspect its value in the selected stack frame. Press F1 on a name for the same view. Nested objects can be expanded. Values are bounded previews taken at the breakpoint, so hovering does not execute user code.

**Export .wasm (subset)** uses the independent Bloide exporter. This produces a standalone, import-free WebAssembly binary for supported functions, arrays, structs, loops, integers, strings and output. It does not expose a general Blood to WASM backend. Call the exported `main()` for an exit status. Read `stdout_len.value` bytes of UTF-8 at `stdout.value` in the exported memory.

## Scope of the port

The editor passes local application sources as separate units in a single package. It honours the root manifest's entry name or looks for a zero-argument `main`. Keep test files under `tests/` or use the `_tests.blood` or `_spec.blood` suffix. External dependencies, full workspace configuration, native FFI, OS services and the complete standard library need native Blood. The small guest library in `wasm-port/guest` includes common scalar and text operations and terminal output. The reference browser still describes the full standard library. Unsupported calls can report `unbound_name`.

The official compiler builds and links Blood intermediate representation in memory and its VM executes the resulting program. Only the compiler and VM themselves are prebuilt as WebAssembly. `wasm-port/prepare.py` adapts Blood's in-memory K2 test entry points to the production compiler. The simulated disk has no host files or descriptors. `output.patch` adds terminal capture to the VM's special calls. The guest runtime signatures come from Blood's own compiler fixtures. In-memory string and buffer operations use the VM. These declarations are for the guest VM only.

Each job accepts up to 256 user files and 1.5 million UTF-16 code units in aggregate. The VM has a two-million-step budget, a combined 1 MiB output limit and a 60-second worker timeout for compilation and execution. Output is delivered at the end of a run. Native features and large builds may exceed these limits.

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
gzip -dc wasm-port/blood-0.0.26-9b39fe4776a4.wasm.gz > .build/offline.wasm
(cd browser/host && BLOIDE_INLINE=1 BLOIDE_COMPILER=../../.build/offline.wasm node build.mjs)
```

The output is `Bloide.html`. The editor checks and stores files in the browser. Export a project ZIP to back up your work.
