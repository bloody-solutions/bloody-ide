# Web apps

Choose **File → New project**. Export your current project first if you need to keep its sources.

| Template | What to try | Build location |
| --- | --- | --- |
| Web App | Change the increment in `src/main.blood` while the counter is running | Browser, using Bloide's subset compiler |
| Web Islands | Add a task, change the filter and click the independent counter | Browser for the included modules, local compiler for edited Blood |
| Static Site | Generate multiple pages with static HTML, taps and interactive islands | Local compiler |
| Full Stack | Run a server with SSR, SQLite, event streams and live updates | Local compiler |

**Help → Web documentation** opens the offline guides and searchable [blood-web v4](https://github.com/anomalyco/blood-web/tree/7455e0ebf55a8fe4691380ed100dc1eef2054687) API. Try searching `web.View.button` and opening its source. Use Ctrl+Space in HTML, CSS and Blood, F1 for contextual help and F12 on Blood declarations. Suggestions include inline CSS, custom properties, classes, IDs, file paths, `data-bw-*` attributes and configured WASM outputs.

Inside inline SVG, hover a name such as `viewBox`, `path` or `stroke-width` for its description. F1, right-click help and Ctrl+Space use the same offline SVG catalogue. HTML suggestions resume inside `foreignObject`.

## Browser preview

Open a folder with an `index.html` at its root, or choose **View → Live preview**. Use **Run** to restart. Linked local stylesheets update in place. HTML edits preserve unchanged islands. The preview keeps the last working page if a build fails.

- Plain HTML and CSS need no runtime. Try `<button data-bw-tap="toggle" data-bw-target="note">Show</button><p id="note" hidden>Hello</p>` for declarative interaction without WASM.
- The small **Web App** template connects `data-bw-action` and `data-bw-value` inside `#app` to `init() -> i64`, `update(state: i64, action: i64) -> i64` and `draw(state: i64) -> str`.
- For **Web Islands**, use one root per instance, for example `<div data-bw-island="counter" data-bw-src="counter.wasm"></div>`. You can import your own zero-import blood-web WASM modules. For stateful hot reload, use the framework's snapshot-capable `web.host.dispatch` entry point.
- The browser sanitises the page and isolates it from editor storage. The preview blocks external requests and arbitrary scripts. Use embedded images or inline SVG. For server APIs, use the local tools.

**Export** rebuilds the site ZIP with the required CSS, JS, WASM and licences. Extract the browser-built site and open `index.html` offline or publish its contents. **Ctrl+S** saves in browser storage. **Export project as ZIP** keeps the editable sources.

## Native builds

Choose **Run → Download Web Tools + project** to include the current sources, or [download the blank kit](https://natalie-o-perret.github.io/bloide/Bloide-Web.zip). Extract it and follow [the Web Tools guide](../browser/host/web-tools/WEB-TOOLS.md) for Blood 0.0.26, Clang and wasm-ld. Only launch trusted projects. Native builds, tests, generators and servers run with your computer's permissions.

The kit overlays your files on the pinned workspace. `blood-web.json` maps WASM paths to Blood entry points, selects a site generator or configures a server. Use **Run → Check web workspace** or **Run → Run tests** to check the native workspace. Export the sources before stopping the launcher. Each session has a temporary server database and can use a different local storage origin.

## Maintaining the web bundle

`browser/host/web-tools/prepare.py` reproduces the pinned `blood-web/workspace.zip` from the two verified source archives. The browser build checks its digest, indexes the Blood packages and bundles the examples. The counter and to-do templates use `web.host.dispatch` in place of `web.host.dispatch_bare`. To regenerate the two shipped WASM files, open **Web Islands** in the local editor, export the site and copy `counter.wasm` and `todo-mini.wasm` into `browser/host/blood-web/`. Set `BLOIDE_NATIVE_WEB=1` for the additional native integration checks on Ubuntu with the pinned Linux toolchain.
