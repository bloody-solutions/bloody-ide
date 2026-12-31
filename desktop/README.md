# Bloide desktop

On Linux x86-64, extract the complete archive. Open a terminal in the extracted `Bloide-v3` directory and run the launcher.

```sh
./bloide
```

This opens the bundled example in a native Blood window. Pass a project directory or a UTF-8 file to work on your own code. When launched without arguments from another directory, Bloide opens that directory. Keep the `runtime` folder next to the launcher.

The package includes the Wayland and X11 clients, keyboard layouts, Compose tables, fonts, a Vulkan loader and Mesa's Lavapipe software driver. A working Wayland or X11 desktop is required. Editing works without a separately installed compiler or Vulkan driver.

On machines with a GPU, the launcher tries the system graphics driver first. If window creation returns exit code 2, it retries with the bundled CPU renderer. On systems with no visible GPU or configured driver it starts directly on the CPU. The CPU path uses more processing power. Use `./bloide --software` to skip the system driver or `./bloide --system-gpu` to disable the retry. Put these switches before the project path.

To check, test or run a project, put [Blood 0.0.26](https://github.com/anomalyco/blood/releases/tag/v0.0.26) and Clang on your PATH.

## Editing

Choose a file in Explorer. Each file keeps its own history, selection and scroll position. Sources load on first use. Opening an empty folder starts a new `main.blood` buffer. Saving creates it on disk.

| Action | Shortcut |
| --- | --- |
| Save the file or all edited files | Ctrl+S or Ctrl+Shift+S |
| Find text or find the next match | Ctrl+F or F3 |
| Undo or redo | Ctrl+Z or Ctrl+Shift+Z |
| Run or stop | F5 |

Command works on macOS. Find wraps around. The editor uses Bloide's Blood engine for UTF-16 offsets, grapheme movement, indexed line lookup, indentation, pairing, search and undo. The shared syntax lexer highlights the visible slice, so a multiline token starting above the viewport can have the wrong colour. Editing uses a fixed character grid. Wide glyphs and combining characters can affect pointer and caret alignment.

Save checks the previous contents before replacing a file. If another program changed it, copy your edits before reloading. Explorer lists up to 2,048 Blood files through 12 directory levels. Individual files are limited to 32 MiB.

## Native commands

Open the folder containing `package.blood` or `workspace.blood` to use **Check**, **Test** and **Run**. The first command asks you to trust the project for this session. These actions save all edits and launch the installed compiler with your permissions. Only approve projects you trust. Output retains the last 64 KiB. Stop ends the job. Interactive stdin, the debugger, web previews and the Dracula theme remain in the browser edition.

## Build from the repository

From `projects/bloide`, use Bash, Blood 0.0.26, curl and tar. The script verifies a pinned upstream archive for Blood's UI packages. You can instead set `BLOOD_SOURCE` to a local Blood 0.0.26 checkout.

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

The build stages the same Blood sources as the web build in an isolated workspace. It drops the WebAssembly export annotations in the temporary copy so Blood can call the functions directly. Only the application and its two shared packages enter this workspace alongside the required upstream libraries.

### Package Linux x86-64

After building the Linux release with `BLOIDE_FETCH_WGPU=1`, run `bash desktop/package-linux.sh` to create `.build/Bloide-Linux-x86_64-v3.tar.gz`. Packaging requires GNU tar, gzip, sha256sum, readelf and dpkg-deb. The script verifies the Debian packages against `linux-runtime.lock` and checks library resolution with the system loader cache disabled. The lock lists the SHA-256 digest, binary URL and corresponding source URL for each package. The extracted archive includes these records and the licences in `licences/`.
