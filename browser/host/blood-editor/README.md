# Blood document engine

The Blood module owns the mutable UTF-16 document, selection, grouped undo and redo, keyboard movement, literal search, and viewport calculations. Tabs share a WebAssembly instance with separate handles. The host adapts browser events, renders the visible rows, and maintains immutable snapshots for the compiler and autosave.

- `pages.blood` stores 1,024-unit pages, each with a sorted index of LF offsets. A two-column Fenwick tree counts code units and line breaks. Ordinary edits touch one page and update its ancestors. Splits and cross-page edits preserve unaffected page storage and rebuild the top-level index.
- `document.blood` stores changes and selection pairs. History keeps the latest group intact and evicts older groups above 4,096 edits or 16 MiB of text.
- `movement.blood` uses Blood's Unicode grapheme support for horizontal navigation. Vertical movement keeps the preferred UTF-16 column. The host uses LF line endings.
- `search.blood` does streaming forward and backward literal search across pages. Case-insensitive search uses simple folding of individual UTF-16 code units.
- `commands.blood` plans line comments, indentation, next occurrences and grouped deletions. `completion.blood` filters and ranks suggestions, expands templates and calculates tab stops.
- `layout.blood` computes the visible rows, fold state, gutters and clipping. `paint.blood` combines token styles with diagnostics, whitespace, search and selection spans. The DOM adapter reuses visible nodes and preserves the browser caret.
- `../../engine/roles.blood` resolves scope, shadowing, parameter and field colours and interpolated expressions in the lexer module. The scanner records safe boundaries for incremental edits. Uncertain boundaries trigger a full scan.
- `../blood-ui/keys.blood` routes keyboard commands and gives suggestions, search, snippets and read-only views their own precedence. Rebuild that module separately with `bash ../blood-ui/build.sh`.

## Build and test

After installing Blood 0.0.26, Clang and wasm-ld and running `npm ci` in the parent directory, use `bash build.sh` here to regenerate the two committed modules. For an installed toolchain under a custom path use `BLOOD_CC` and `BLOOD_WASM_LD`. The usual browser build consumes both prebuilt modules directly.

Run `node test-document.mjs` and `node ../../test_incremental.mjs` to test without compiling.

## Compare document operations

Use a separate temporary directory to measure the old dependencies. The editor build has no CodeMirror runtime dependency.

```sh
baseline=$(mktemp -d)
npm install --prefix "$baseline" --ignore-scripts --no-audit --no-fund @codemirror/state@6.7.6 @codemirror/commands@6.11.2
node benchmark.mjs "$baseline"
```

The benchmark uses Node.js, a 960,000-code-unit document, 12,000 edits per trial, two warm-ups and nine timed trials with rotating order. It compares document operations against CodeMirror Text and EditorState with history. It verifies the final text and lookup checksums. Line reads use the current source snapshot with the Blood line index. It excludes initial construction, snapshot generation, parsing, browser input, layout and painting. The results describe these workloads only.

## Compare viewport planning

Save the previous `document.wasm` outside the checkout, then run `node benchmark-frames.mjs /path/to/previous.wasm document.wasm` from this directory. The script compares complete frame plans before timing 10,000 calls over 64 visible rows of a 960,000-unit document. It measures both ordinary scrolling and a fold spanning the whole document, including the JS to Wasm call and output copy. It excludes DOM layout, painting and compiler work.
