# Desktop editing

Use Command in place of Ctrl on macOS. Find starts with the selection and wraps at the end of the file.

| Action | Shortcut |
| --- | --- |
| Settings or extensions | Ctrl+, or Ctrl+Shift+X |
| Focus Explorer | Ctrl+Shift+E |
| Save current file or all edited files | Ctrl+S or Ctrl+Shift+S |
| Find and replace, next or previous match | Ctrl+F, F3 or Shift+F3 |
| Search project | Ctrl+Shift+F |
| Command palette | Ctrl+Shift+P |
| Open a file or jump to a line | Ctrl+P or Ctrl+G |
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
| Show symbol information | F1 |
| Jump to a definition or list references | F12 or Shift+F12 |
| Rename a symbol | F2, type, Enter |
| Undo or redo | Ctrl+Z or Ctrl+Shift+Z |
| Run, check or test | Ctrl+Enter, Ctrl+Shift+B or Ctrl+Shift+T |
| Debug or continue, stop | F5, Shift+F5 |
| Toggle a breakpoint | Click the line number or press F9 |
| Step over, into or out | F10, F11 or Shift+F11 |

## Tabs and folds

- Each file keeps its history, selection and scroll position. Closing a tab leaves unsaved edits in Explorer.
- Drag a tab to reorder it. Hold it near an edge to scroll. Escape cancels the drag. Middle-click closes a tab.
- Click the fold marks beside line numbers or use **View > Fold all**. Editing clears the folds.

## Symbols

- Hover over a symbol or press F1 for its signature, documentation and source location. Ctrl+click opens the definition. Escape closes the read-only library viewer.
- Ambiguous receiver types can prevent a match. Review project renames before saving all files.
- The outline covers 262,144 UTF-16 units. Larger files use a local hover scan plus up to 48 distant matches per file within 1.5 million units.
- Project symbol actions scan up to 256 files and 2 MiB.
- Wide glyphs can shift the caret on the fixed grid. Scrolling past cached lines can lose the start of a multiline token.
