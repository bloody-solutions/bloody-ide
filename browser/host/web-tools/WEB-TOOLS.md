# Bloide Web Tools

Open this edition to compile blood-web v4 projects with the native Blood toolchain. The ZIP includes the editor, framework packages, JavaScript runtime and examples. The launcher in `launcher/` and the compiler run on your computer. The first run builds the launcher from source. Only open projects you trust. Builds, generators, tests and servers run with your operating system permissions.

## Start a session

1. Install [Blood 0.0.26](https://github.com/anomalyco/blood/releases/tag/v0.0.26), Clang with WebAssembly support and LLD including `wasm-ld`. Native programs also need your platform's development tools and linker. On Linux, Clang 19 and LLD 19 work together.
2. Extract the whole ZIP. In a terminal, change to the directory containing `workspace.blood` and `Bloide.html`.
3. Check the tools and start the launcher.

```sh
blood --version
clang --version
wasm-ld --version
blood run bloide.launcher.main -- --trust-projects
```

Blood opens the editor in your default browser. If it does not open, use the local editor URL printed by the launcher. Keep the entire URL private. Its fragment contains a session key. **Run → Download Web Tools + project** in the browser edition includes a snapshot in `Bloide-project.json`. The launcher loads it into a fresh session. You can also use **File → Open folder** or create a new project.

**Export project as ZIP before ending a session.** Ctrl+S saves to browser storage for the current origin. The launcher chooses a fresh loopback port and key at startup, so the next session may use different storage. Press Ctrl+C in the terminal to stop the service and its preview.

## Try two islands

Choose **File → New project → Web Islands** for a ready-made example. The browser edition runs the bundled modules offline and lets you change HTML and CSS. Use the local editor to rebuild edited Blood sources. The simpler **Web App** template compiles its counter in the browser.

To set up the two islands manually, create an `index.html` at the project root and add these elements.

```html
<div data-bw-island="counter" data-bw-src="counter.wasm"></div>
<div data-bw-island="todo-mini" data-bw-src="todo-mini.wasm"></div>
```

Create `blood-web.json` beside it. Each target pairs a WebAssembly output path with a Blood function that exports `bw_call`.

```json
{
  "targets": [
    { "path": "counter.wasm", "entry": "counter.bw_call" },
    { "path": "todo-mini.wasm", "entry": "todo_mini.bw_call" }
  ]
}
```

Press **Run** in the local editor. The compiler builds the two packages from the bundled examples. Edit a file at its exact project path, such as `examples/counter/counter.blood`, to replace that source in the temporary workspace. The module path in HTML must match its target path. The Run menu offers **Check web workspace** and **Run tests** for projects with `blood-web.json`.

While the preview is open, CSS updates in place and Blood edits trigger a rebuild. The runtime tries to restore compatible state on a module swap. Changing the island markup can remount it. Pressing **Run** again resets the preview.

The HTML preview blocks external network access. The exported site uses the same sanitised markup and linked local CSS. For a Worker project, set the top-level `worker` field to the path of a declared Worker target. **Export** packages the worker for deployment on a compatible host.

Press Ctrl+Space for suggestions in HTML, CSS and Blood, or F1 on a name for inline documentation. Open **Help → Web documentation** to search the framework API.

## Generate a static site

Choose **File → New project → Static Site**, or keep the two targets above and add a top-level `site` field for the bundled multi-page generator.

```json
{
  "targets": [
    { "path": "counter.wasm", "entry": "counter.bw_call" },
    { "path": "todo-mini.wasm", "entry": "todo_mini.bw_call" }
  ],
  "site": { "entry": "landing.main", "dist": "target/landing-dist" }
}
```

Press **Run** to build the site. The generator receives the destination directory as its first argument. The local preview serves only the generated files on a separate port. Edits rebuild the site and reload the preview. Try `/privacy/` for static HTML and `/demo/` for both islands. Export the site ZIP to publish the generated files. The landing example uses root-relative asset URLs, so serve it at the root of an HTTP site.

## Run a full-stack server

Choose **File → New project → Full Stack**, or use this configuration in a separate project for the bundled To-Do development supervisor.

```json
{
  "server": { "entry": "todo.dev.main" }
}
```

Press **Run**, then **Open in browser**. The server renders HTML, stores tasks in a temporary SQLite database and streams events. The supervisor watches the temporary workspace for edits synced from Bloide. Closing the preview or restarting the server deletes that database. To run the server directly without the supervisor, use the following configuration.

```json
{
  "targets": [{ "path": "todo.wasm", "entry": "todo.wasm.bw_call" }],
  "server": { "entry": "todo.server.main" }
}
```

A custom server must accept `--port NUMBER` and listen on `127.0.0.1`. Omit `server.port` to choose an available port automatically. Server code needs a native host for deployment.

## Project layout and troubleshooting

- Each build starts with a temporary copy of the bundled workspace. Your text files overlay that copy. A root `package.blood` joins the default workspace. Supply your own `workspace.blood` for custom members and grants. Use `Dep { name: "web" }` to refer to a workspace member. External dependencies may require network access.
- Keep generated output under `target/`. Stopping a server deletes its temporary project and database. The compiler's own package and object caches can persist between sessions.
- If the compiler is outside your PATH, pass `--blood /path/to/blood`. Use `BLOOD_CC` and `BLOOD_WASM_LD` for non-default Clang and wasm-ld paths. Leave enough free space for native build intermediates. On Linux and macOS, set `TMPDIR` to an existing writable directory on a larger disk and `BLOOD_CACHE_DIR` to move the compiler cache.
- Slow first build? Try `blood run bloide.launcher.main -- --trust-projects --timeout 600`. The default limit is 300 seconds per build or server startup. Use `--no-browser` to print the session URL without opening a browser.
- The launcher uses development builds for temporary native executables and size-optimised WASM for island exports. On Linux x86-64, set `BLOOD_DEV_BACKEND=x64` to use Blood's x64 development backend, including for the To-Do supervisor. Set `BLOOD_JOBS=2` to limit compiler parallelism on smaller machines.
- If a request returns HTTP 403, reopen the exact URL printed by the running launcher. A previous session's key or an editor opened from disk cannot authorise local builds.

## Source versions

The [blood-web source](https://github.com/anomalyco/blood-web/tree/7455e0ebf55a8fe4691380ed100dc1eef2054687) is paired with [Blood 0.0.26](https://github.com/anomalyco/blood/tree/5e39bf1df33b6f948a10ad29dc8060682bf0233d). The offline snapshot uses the dependency packages pinned by the upstream lockfile as local workspace members. See `LICENSE`, `BLOOD-LICENSE`, `BLOOD-THIRD-PARTY-NOTICES.md` and `UNICODE-LICENSE.txt`.
