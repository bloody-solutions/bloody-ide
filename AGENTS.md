# Bloide

- Follow the [shared guidelines](https://github.com/bloody-solutions/.github/blob/main/AGENTS.md). Use Blood for scripting.
- Keep the sole [Bloody Editor](https://github.com/bloody-solutions/bloody-editor) commit in `editor/revision`. Test all three frontends when it changes.
- Use Blood 0.0.26, Clang 19, wasm-ld 19, GNU Make 4.2+, Git and Node.js 24.
- For web tests use the legacy Playwright 1.62.0 suite with Chromium. Move any existing Bloide-Pages.zip before running it.
- Run `make check-web` to compile the WASM app from source and test both browser editors.
- Run `make check-desktop` to check, test and build the native app with the [desktop dependencies](desktop/README.md#build-from-the-repository).
- Run `make benchmark` to compare the pinned document module with CodeMirror.
