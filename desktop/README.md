# Bloide desktop

On Linux x86-64, extract the complete archive. Open a terminal in the extracted `Bloide-v11` directory and run the launcher.

```sh
./bloide
```

This opens the bundled example in a native Blood window. Pass a project directory or a UTF-8 file to work on your own code. When launched without arguments from another directory, Bloide opens that directory. Keep the `runtime` folder next to the launcher.

## Which renderer is running?

Check the bottom bar or the terminal line beginning with `Bloide renderer`. Both report the adapter used to create the window. `GPU` means a hardware adapter, `CPU` means software rendering (usually llvmpipe), and `Unknown` means the backend could not identify it.

The default launcher tries system Vulkan first when a device or configured driver is visible. On NixOS it looks for manifests under `/run/opengl-driver` and uses the system shell's matching loader and glibc when compatible. If that fails and a render node is accessible, it tries isolated Mesa drivers for AMD, Intel, Nouveau and Virtio. Finally it uses bundled Lavapipe on the CPU. Systems with no visible device or driver go straight to software. GPU support depends on the kernel driver, permissions and hardware. Proprietary NVIDIA drivers must come from the system.

A Wayland or X11 desktop is required. Wayland and X11 clients, keyboard layouts, Compose tables, fonts and Vulkan are included. For diagnostics, run `./bloide --graphics` to print the paths and attempts while opening the editor. `--system-gpu` disables the bundled fallback and `--software` forces the CPU. Put switches before the project path.

The Linux archive includes the Blood compiler. Run, Check, Test and Debug work offline.

## Editor settings

Press `Ctrl+,` or select the settings icon in the sidebar. You can also choose **View > Settings**. Changes apply immediately and are saved per project. Use Tab or Shift+Tab to move between controls, Enter to open a list, the arrow keys to select a value and Enter to apply it. Space toggles a checkbox. Escape closes the list or panel.

- **Theme** offers Blood Dracula, Blood, Light and your installed themes. The Linux package shares the web editor's OpenMono typefaces, blackletter headings, pixel art and icons.
- **Font size** ranges from 10 to 36. **Indent size** accepts 2, 4 or 8 spaces.
- **Format on save** is on by default for edited `.blood` files. Turn it off to preserve your exact spacing. If the formatter cannot process a file, Bloide saves the edit and reports `Saved without formatting`.
- **Line numbers**, **Word wrap** and **Minimap** control the code view. Wrapping leaves the file's line breaks intact. The minimap hides when lines wrap, the window is too narrow or a file exceeds 1.5 million UTF-16 units.
- **Dracula animations** and **Dracula button sounds** apply to Blood Dracula. Click the heart beside Bloide to toggle the heartbeat separately. Linux audio uses the bundled PulseAudio client with your session's PulseAudio or PipeWire Pulse server. If no server is available, editing continues silently.

## Desktop extensions

Open **View > Extensions** or press `Ctrl+Shift+X`. You can also use the cube in the activity bar, the **Extensions** button in Settings or the command palette.

- Select a pack to see its themes, file types and icons. Up and Down step through the list. Home and End jump to either end. Escape closes the panel.
- Select **Moonlit Ink** and click **Install**, then **Use theme**. Select **Indigo Icons** and click **Install** to add its file and settings icons. You can preview both packs before installing them. Enter installs a bundled pack or applies the first theme in an installed pack.
- **Copy path** copies the full extensions directory path. Choose **Reload** after adding or editing a JSON file there. You can see which packs loaded, which are disabled and which need attention. Reload leaves open tabs and editor text intact. Reopen the project to discover additional files with a newly supported suffix.

You can also install packs from the extracted directory in a terminal.

```sh
./bloide --install-extension extensions/moonlit-ink.json
./bloide --install-extension extensions/indigo-icons.json
./bloide --list-extensions
./bloide extensions/example.ink
```

Open **Settings** with `Ctrl+,` and select **Moonlit Ink**. File icons and language highlighting apply automatically. These are Bloide JSON files. Bloide reads installed files on startup and on reload. It never runs code from a pack. Language packs supply syntax highlighting only.

The installer copies the file to `$XDG_CONFIG_HOME/bloide/extensions` or `~/.config/bloide/extensions` and refuses to overwrite an existing file. You can also put your own JSON files there. Set `"enabled": false` at the top level to disable a pack, edit the installed copy to update it, or remove it to uninstall. Click **Reload** in Extensions after changes. Projects fall back to Blood Dracula if their selected theme is missing.

### Writing a pack

Copy one of the samples. Give it a `name`, use `"version": 1` and include any combination of the following arrays.

- `themes` items have a unique `name` and a `base` of `blood`, `light` or `blood dracula`. Override any of the `#RRGGBB` fields in `moonlit-ink.json`. Omitted colours inherit from the base. The Dracula base keeps the castle and Countess.
- `languages` items have a `name` and an `extensions` array of suffixes without dots. The optional `base` defaults to `plain`. Use `generic` or a built-in scanner such as `python` to inherit its syntax. Supply case-sensitive `keywords` and `types` lists and a punctuation string for `line_comment`. Blood's own scanner is reserved.
- `icons` items use a built-in key such as `settings`, `folder` or `close`, or a file suffix like `ext:ink`. The longest matching suffix wins. Provide 16 `rows` of 16 characters, with `.` for transparency, `#` for Bloide red and digits 0 to 9 for entries in the `colours` array of `#RRGGBB` strings. See `indigo-icons.json`.

Bloide reads the first 32 visible regular `.json` files in filename order, up to 256 KiB each. The first valid definition wins. The combined limits are 32 themes, 32 languages, 128 language suffixes and 12 icons. Run `./bloide --list-extensions` to see the directory, recognised files and warnings.

## Editing

Use **View** to toggle the sidebar, focus mode, wrapping, minimap, terminal or problems. Click the fold marks beside line numbers to collapse nested blocks. View also has Fold all and Unfold all. Editing the text clears its folds. Click the renderer in the bottom bar to see the full device details.

Press `Ctrl+Shift+E` or click the Explorer heading to focus the file tree. Up and Down move through visible entries. Right expands a folder or enters its first child. Left collapses a folder or moves to its parent. Home and End jump to the first and last entries. Enter opens the selected file. Escape or Tab returns to the editor.

Right-click a tab, file, folder, outline item or symbol for its commands. Shift+F10 opens the menu at the caret. In Explorer, **Rename** on a folder changes the directory on disk and refuses an occupied destination, symlinks or untracked contents. **Remove from workspace** hides a folder for the current session and leaves its files on disk. **Download folder as ZIP** writes a new archive containing the selected folder.

Choose a file in Explorer. Each file keeps its own history, selection and scroll position. Sources load on first use. Opening an empty folder starts a new `main.blood` buffer. Saving creates it on disk. Use **File** to start a new Blood file or open a project. Enter a relative path under an existing project folder. Use the command palette to create folders. A folder is created immediately. New files are created on the first save.

| Action | Shortcut |
| --- | --- |
| Editor settings | Ctrl+, |
| Show symbol information at the caret | F1 |
| Save the file or all edited files | Ctrl+S or Ctrl+Shift+S |
| Find and replace, next or previous match | Ctrl+F, F3 or Shift+F3 |
| Search project | Ctrl+Shift+F |
| Command palette | Ctrl+Shift+P |
| Select a project path | Ctrl+P, type, arrows, Enter |
| Go to a line | Ctrl+G, type, Enter |
| Next or previous tab | Ctrl+Tab or Ctrl+Shift+Tab |
| Navigate back or forward | Alt+Left or Alt+Right |
| Close a tab | Alt+W or Ctrl+W |
| Focus mode | Ctrl+Shift+Enter |
| Toggle sidebar or word wrap | Ctrl+B or Alt+Z |
| Go to a symbol in the file | Ctrl+Shift+O |
| Open Problems | Ctrl+Shift+M |
| Format the document | Alt+Shift+F |
| Toggle line comments | Ctrl+/ |
| Indent or outdent | Ctrl+] or Ctrl+[ |
| Complete a symbol | Ctrl+Space |
| Jump to a definition or list references | F12 or Shift+F12 |
| Rename a symbol | F2, type, Enter |
| Undo or redo | Ctrl+Z or Ctrl+Shift+Z |
| Run, check or test | Ctrl+Enter, Ctrl+Shift+B or Ctrl+Shift+T |
| Debug, continue or stop | F5 to start or continue, Shift+F5 to stop |
| Toggle a breakpoint | Click the line number or press F9 |
| Step over, into or out | F10, F11 or Shift+F11 |

Click a tab to switch files. Drag it to move it. Neighbouring tabs slide into place. Hold a drag at either edge to scroll through hidden tabs. Press Escape to cancel. Reordering an inactive tab keeps the current editor open. Middle-click a tab to close it. Scroll over the strip to see hidden tabs. Drag the thin scrollbar to move through a file, or click the track to move one page. Closing a tab keeps unsaved changes in Explorer. Closing the final tab leaves the window open.

Hover over a Blood symbol or press F1 at the caret for its signature, documentation and source location when available. The packaged editor looks up declarations, fields, generic types, method chains, named options, keywords and attributes. Choose Go to definition on the card, press F12 or Ctrl+click a reference. Alt+Left takes you back. The standard library and web package open in a separate read-only source viewer. Escape also closes the viewer. On declarations, choose Find usages to list references. If the receiver type is ambiguous, a lookup can still miss. Above 262,144 UTF-16 units the editor scans a window near the pointer. The additional search for distant declarations is limited to 48 hits per file and 1.5 million UTF-16 units.

Click an outline entry to jump there. The outline refreshes after a short pause in typing and is limited to 262,144 UTF-16 units. Project symbol actions scan up to 256 files and 2 MiB. Review in-memory renames before saving all files. Escape returns focus to the code.

Command works on macOS. Find starts with the selected text and wraps around. The editor uses Bloide's Blood engine for UTF-16 offsets, grapheme movement, indexed line lookup, indentation, pairing, search and undo. Both builds select the same lexer by extension. The desktop reuses lexer state across overlapping viewports. Jumping beyond cached lines or scrolling horizontally can still lose the start of a multiline token. Editing uses a fixed character grid. Wide glyphs and combining characters can affect pointer and caret alignment.

Save checks the previous contents before replacing a file. If another program changed it, copy your edits before reloading. Explorer lists up to 2,048 source and text files through 12 directory levels. Individual files are limited to 32 MiB.

## Dracula surprises

In Blood Dracula, point at the castle or a flock of bats behind the code. A hand marks a clickable spot. Click to visit and use Escape or **Back to editor** to return with your tabs intact. Text and the minimap take priority over the artwork.

For the welcome scene, close the last tab in Blood Dracula. Click a bat, then the castle. Let the Countess finish or interrupt her. The twentieth interruption triggers a 36-second horror sequence with sudden cuts and flashing imagery. Turn off Dracula animations for a short still instead. The button sounds setting also mutes dialogue. Linux includes all 64 filmed performances and their dialogue. Blood runs the same encounter script as the web app, composites the frames, tracks facial effects and handles playback. A bundled OpenH264 decoder loads on demand. Reduced motion or an unavailable decoder selects the illustrated version. The ending uses the original scene timings and artwork with native camera movement and no soundtrack.

## Sessions and recovery

Bloide remembers the open tabs, their order, selections, scroll offsets, editor settings, sidebar and automatic check setting for each project. Sessions from v6 retain drafts and font size. New settings start with the web defaults. A private JSON file under `$XDG_STATE_HOME/bloide` (normally `~/.local/state/bloide`) holds the last session. This includes plaintext copies of unsaved drafts and their original contents. The directory is mode 0700 and the files are mode 0600. Drafts are captured after a short pause. Save writes to your project, and Discard removes drafts from the next snapshot. Reopen the same directory or single file to resume.

Recovery is best effort. A session exceeding 6 MB of combined drafts and original text or 12 MB of serialised data is skipped. When the disk version of a draft has changed, Bloide opens the disk file and leaves the previous session file intact for manual recovery. A newer session from another window takes precedence. Keep separate backups of important work.

## Projects and commands

**File > New project** creates a console project in a new directory. **File > Open file** accepts a file or directory path. Opening an existing project file switches tabs and keeps your edits. Opening a ZIP unpacks it into a new sibling folder. The download commands save copies at paths you specify. Delete moves a confirmed file to `.bloide-trash`. Reset example opens a new copy under `~/Bloide-<number>/example`. Save your edits first.

The packaged desktop app runs the same Blood compiler module as the web app. It sends a snapshot of unsaved files to a separate Wasmtime worker. Runs do not save files or launch a project command on your system. The worker accepts up to 2 MiB per request or response. The compiler supports 256 source files and 1.5 million UTF-16 units. Press Stop to end the job. Interactive stdin and web previews are unavailable in this build.

A development build without the bundled worker can use the installed Blood CLI. This path asks for trust before saving and running a project with your permissions. It requires Blood 0.0.26 and Clang on PATH and provides a debug build without interactive stepping.

## Build from the repository

From `projects/bloide`, use Bash, Blood 0.0.26, curl, patch and tar. The script verifies a pinned upstream archive for Blood's UI packages. You can instead set `BLOOD_SOURCE` to a local Blood 0.0.26 checkout.

On Linux, use Clang 19 or newer, lld, unzip and development headers for Wayland, XCB, XCB RandR, xkbcommon, FreeType, HarfBuzz and Fontconfig. Set `BLOOD_CC=clang-19` if needed. Set `BLOIDE_FETCH_WGPU=1` to fetch the verified wgpu-native 29.0.1.1 release for Linux x86-64 or ARM64. On macOS, use Xcode Command Line Tools 16.3 or newer and omit the Linux variable.

```sh
export BLOIDE_FETCH_WGPU=1
bash desktop/build.sh test
bash desktop/build.sh release
.build/bloide example
```

`check` and `dev` are available for shorter development cycles. The release build uses optimisation level 3 and full link-time optimisation. On Linux, exercise the renderer without a display using a Vulkan driver and the following command.

```sh
.build/bloide example --headless-render .build/bloide.png --frames 2
```

The build stages the same Blood sources as the web build in an isolated workspace. It drops the WebAssembly export annotations in the temporary copy so Blood can call the functions directly. Both targets use the same Blood sources for document editing, syntax, formatting, symbol lookup, menus and compiler commands. The staged Linux UI host reports its active adapter and reuses unchanged screen regions on compatible surfaces. Resize, resource changes and unsupported configurations fall back to a full redraw.

For a reproducible editing benchmark, run `./bloide example --bench-editor` in the extracted directory with a display available. The benchmark uses an in-memory copy, tests 50, 5,000 and 50,000 lines, discards 20 warm-up edits and reports the median and 95th percentile of the next 100 edits in microseconds. For the hosted web app run `python3 desktop/bench-live.py` from the source project with Playwright and Chromium installed. Use `--html PATH_TO_SAVED_PAGE` to replay a particular site response. Both benchmarks verify the resulting text and time synchronous edit handling through layout. The hosts defer different work. These results exclude keyboard delivery, deferred analysis, painting and presentation. No benchmark edits are saved.

### Package Linux x86-64

After building the Linux release with `BLOIDE_FETCH_WGPU=1`, run `bash desktop/package-linux.sh` to create `.build/Bloide-Linux-x86_64-v11.tar.gz`. Packaging requires a C11 compiler, xz, GNU tar, gzip, sha256sum, readelf, dpkg-deb, FFmpeg including ffprobe, Node.js 24 and Python 3 with fontTools, Brotli and Playwright. Install Playwright's Chromium or set `BLOIDE_CHROMIUM` to an existing Chromium executable for offline rendering of the web artwork. Build from a full checkout with `browser/host/countess` or set `BLOIDE_FILM_CACHE` to a directory of the original MP4 files. The packager verifies these against `films.lock`, copies the H.264 frames without re-encoding and extracts dialogue as PCM. Set `BLOIDE_PYTHON` to select the interpreter. Run `npm install --prefix browser/host --no-save --no-package-lock sharp@0.35.6` before packaging. This installs the browser project's dependencies and the SVG rasteriser for the packaging step. The native app uses the generated pixel art and fonts without JavaScript, Python or a browser. The packager generates `runtime/hover.idx` from `browser/catalogue/std.json`, `browser/host/reference.js` and `browser/host/web-catalogue.mjs`. It includes offline sources from `browser/catalogue/sources.json` and `browser/host/blood-web/workspace.zip`. It verifies Debian packages against `linux-runtime.lock` and `linux-audio.lock` and checks library resolution with the system loader cache disabled. Each lock lists the SHA-256 digest, binary URL and corresponding source URL for each package. The extracted archive includes these records and the licences in `licences/`.

The packager verifies the Wasmtime 36.0.2 C API archive, compiles the sealed Pages module for baseline x86-64 and checks the resulting code digest. Set `BLOIDE_COMPILER_WASM` and `BLOIDE_WASMTIME_ARCHIVE` to reuse verified local inputs. Run `bash desktop/test-linux.sh` with Xvfb, xauth and xdotool installed to test the packaged loader, worker, software fallback, hover catalogue, settings persistence and editing across restarts.
