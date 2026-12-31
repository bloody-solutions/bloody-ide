# Bloide desktop

On Linux x86-64, extract the complete archive. Open a terminal in the extracted `Bloide-v4` directory and run the launcher.

```sh
./bloide
```

This opens the bundled example in a native Blood window. Pass a project directory or a UTF-8 file to work on your own code. When launched without arguments from another directory, Bloide opens that directory. Keep the `runtime` folder next to the launcher.

## Which renderer is running?

Check the bottom bar or the terminal line beginning with `Bloide renderer`. Both report the adapter used to create the window. `GPU` means a hardware adapter, `CPU` means software rendering (usually llvmpipe), and `Unknown` means the backend could not identify it.

The default launcher tries system Vulkan first when a device or configured driver is visible. On NixOS it looks for manifests under `/run/opengl-driver` and uses the system shell's matching loader and glibc when compatible. If that fails and a render node is accessible, it tries isolated Mesa drivers for AMD, Intel, Nouveau and Virtio. Finally it uses bundled Lavapipe on the CPU. Systems with no visible device or driver go straight to software. GPU support depends on the kernel driver, permissions and hardware. Proprietary NVIDIA drivers must come from the system.

A Wayland or X11 desktop is required. Wayland and X11 clients, keyboard layouts, Compose tables, fonts and Vulkan are included. For diagnostics, run `./bloide --graphics` to print the paths and attempts while opening the editor. `--system-gpu` disables the bundled fallback and `--software` forces the CPU. Put switches before the project path.

To check, test or run a project, put [Blood 0.0.26](https://github.com/anomalyco/blood/releases/tag/v0.0.26) and Clang on your PATH.

## Editing

The packaged Linux app shares the WASM editor's OpenMono typefaces, blackletter headings, pixel art and icons. Use **View** to show or hide the castle and sidebar. The bottom bar also identifies the renderer. Select its name to see the full device details.

Choose a file in Explorer. Each file keeps its own history, selection and scroll position. Sources load on first use. Opening an empty folder starts a new `main.blood` buffer. Saving creates it on disk. Use **File** to start a new Blood file or create a folder. A file can be in the project root or an existing folder one level below it. A folder is created immediately. New files are created on the first save.

| Action | Shortcut |
| --- | --- |
| Save the file or all edited files | Ctrl+S or Ctrl+Shift+S |
| Find text or find the next match | Ctrl+F or F3 |
| Open the first matching project path | Ctrl+P, type, Enter |
| Go to a line | Ctrl+G, type, Enter |
| Switch to the previous buffer | Ctrl+Tab |
| Format the document | Alt+Shift+F |
| Toggle line comments | Ctrl+/ |
| Indent or outdent | Ctrl+] or Ctrl+[ |
| Complete a symbol | Ctrl+Space |
| Jump to a definition or list references | F12 or Shift+F12 |
| Rename a symbol | F2, type, Enter |
| Undo or redo | Ctrl+Z or Ctrl+Shift+Z |
| Run or stop | F5 |

Click a recent tab to go back to that buffer. Click an outline entry to jump there. The outline refreshes after a short pause in typing and is limited to 262,144 UTF-16 units. Project symbol actions scan up to 256 files and 2 MiB. Review in-memory renames before saving all files. Escape returns focus to the code.

Command works on macOS. Find wraps around. The editor uses Bloide's Blood engine for UTF-16 offsets, grapheme movement, indexed line lookup, indentation, pairing, search and undo. The shared syntax lexer highlights the visible slice, so a multiline token starting above the viewport can have the wrong colour. Editing uses a fixed character grid. Wide glyphs and combining characters can affect pointer and caret alignment.

Save checks the previous contents before replacing a file. If another program changed it, copy your edits before reloading. Explorer lists up to 2,048 Blood files through 12 directory levels. Individual files are limited to 32 MiB.

## Native commands

Open the folder containing `package.blood` or `workspace.blood` to use **Check**, **Test**, **Run** and **Debug**. The first command asks you to trust the project for this session. These actions save all edits and launch the installed compiler with your permissions. Only approve projects you trust. Output retains the last 64 KiB. Stop ends the job. **Debug** runs `blood run --dev --symbols`. Interactive stdin, the step debugger and web previews remain in the browser edition.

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

The build stages the same Blood sources as the web build in an isolated workspace. It drops the WebAssembly export annotations in the temporary copy so Blood can call the functions directly. Both targets use the same Blood sources for document editing, syntax, formatting and symbol lookup. A small patch exposes the active Linux adapter through the staged UI host.

### Package Linux x86-64

After building the Linux release with `BLOIDE_FETCH_WGPU=1`, run `bash desktop/package-linux.sh` to create `.build/Bloide-Linux-x86_64-v4.tar.gz`. Packaging requires GNU tar, gzip, sha256sum, readelf, dpkg-deb, Node.js 24 and Python 3 with fontTools and Brotli. Set `BLOIDE_PYTHON` to select the interpreter. Run `npm install --prefix browser/host --no-save --no-package-lock sharp@0.35.6` before packaging. This installs the browser project's dependencies and the SVG rasteriser for the packaging step. The native app uses the generated pixel art and fonts without JavaScript, Python or a browser. The script verifies the Debian packages against `linux-runtime.lock` and checks library resolution with the system loader cache disabled. The lock lists the SHA-256 digest, binary URL and corresponding source URL for each package. The extracted archive includes these records and the licences in `licences/`.
