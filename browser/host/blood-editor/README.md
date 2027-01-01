# Classic browser view

- The [Blood document engine](https://github.com/bloody-solutions/bloody-editor) owns editing, search, history, completion ranking and layout.
- This directory owns the DOM, input events, popups and IDE commands.
- Run `make classic` at the repository root to stage the pinned WASM module and its adapters. Use `make check-web` to test both browser frontends.
- To rebuild the separate lexer in `browser/`, run `blood build bloide.analyse -o bloide.wasm --emit cdylib --target wasm32-unknown-unknown --opt z --lto full`.

## Compare document operations

- Run `make benchmark`. See [the results](https://github.com/bloody-solutions/bloody-editor/blob/main/BENCHMARKS.md).
