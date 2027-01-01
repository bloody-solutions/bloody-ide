# Desktop projects

## Files and folders

- **File > New project** creates a console project. **Open file** accepts a file or directory. Opening a ZIP unpacks it into a new sibling folder.
- An empty folder starts with a `main.blood` draft. New files appear on disk at first save. New folders created from the command palette appear immediately.
- Explorer lists up to 2,048 source and text files across 12 directory levels. Individual files can hold up to 32 MiB.
- Press Ctrl+Shift+E to focus Explorer. Right expands a folder or enters it. Left collapses it or moves up. Enter opens the selection. Escape or Tab returns to the editor.
- Right-click a file or folder for commands. Renaming a folder changes it on disk. Bloide rejects occupied destinations, symlinks and untracked contents.
- **Remove from workspace** hides a folder for this session. **Delete** moves a confirmed file to `.bloide-trash`.
- **Reset example** opens a fresh copy under `~/Bloide-<number>/example`. Save your changes first.

## Sessions and recovery

- Reopen the same project or file to restore tabs, selections, scroll offsets, settings and drafts.
- Bloide records drafts after a short pause. **Save** checks for changes on disk first. **Discard** removes the draft from the next snapshot.
- Session JSON contains plaintext drafts and the original files. The usual location is `~/.local/state/bloide`, under `$XDG_STATE_HOME` when set. The directory uses mode 0700 and files use 0600.
- If another program changed a draft on disk, Bloide opens the disk copy and keeps the previous session file for manual recovery. A newer session from another window takes precedence.
- Bloide skips snapshots above 6 MB of combined drafts and original text or 12 MB of serialised data. Keep separate backups.

## Projects and commands

- The packaged app sends unsaved text to the same Blood compiler as the web app, in a separate Wasmtime worker. Runs leave files on disk untouched.
- The worker accepts 2 MiB per request or response. The compiler supports 256 source files and 1.5 million UTF-16 units.
- **Stop** ends the job. Interactive input and web previews are unavailable in the desktop app.
- A development build without the worker asks for trust before saving files and running the installed Blood CLI with your permissions. It needs Blood 0.0.26 and Clang on PATH. This fallback lacks interactive stepping.

See [editing shortcuts](editing.md) for debugging controls.
