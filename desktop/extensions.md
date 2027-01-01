# Desktop extension packs

Open **View > Extensions** or press Ctrl+Shift+X. Bloide accepts the same JSON packs as the [browser editor](../wasm/README.md).

## Install and update

- Preview a pack with the arrow keys. Enter installs a bundled pack or applies its first installed theme.
- **Moonlit Ink** adds a theme and highlights [this example](extensions/example.ink). **Indigo Icons** adds file and settings icons.
- Use **Copy path** to locate the extensions directory under `$XDG_CONFIG_HOME/bloide/extensions` or `~/.config/bloide/extensions`.
- The launcher accepts `--install-extension` followed by a JSON path. It refuses to overwrite an existing pack. Use `--list-extensions` to inspect loaded files and warnings.
- Edit the installed copy to update it. Set `"enabled": false` to disable it or remove the file to uninstall it.
- **Reload** keeps open tabs and edits. Reopen the project to discover files with newly supported suffixes.
- Bloide falls back to Blood Dracula if the selected theme disappears.

## Writing a pack

Set `name` and `"version": 1` at the top level, then include any combination of these arrays.

- `themes` items need a unique name and a base of `blood`, `light` or `blood dracula`. Override the `#RRGGBB` fields in [Moonlit Ink](extensions/moonlit-ink.json). Other colours inherit from the base.
- `languages` items need a name and a list of suffixes without dots in `extensions`. The base defaults to `plain`. Choose `generic` or a built-in scanner such as `python`. The Blood scanner is reserved.
- Language packs only highlight syntax. Supply case-sensitive `keywords` and `types` and a punctuation string for `line_comment`.
- `icons` items use a built-in key such as `settings`, `folder` or `close`, or a suffix such as `ext:ink`. The longest matching suffix wins.
- Each [Indigo Icons](extensions/indigo-icons.json) grid has 16 rows of 16 characters. Use `.` for transparency, `#` for Bloide red and digits 0 to 9 for entries in the `colours` array.

## Limits

Bloide reads the first 32 visible regular JSON files in filename order, up to 256 KiB each. The first valid definition wins. All packs together can add 32 themes, 32 languages, 128 suffixes and 12 icons.
