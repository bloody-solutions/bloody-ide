export function projectEdits({ files, editors, stateOf, changed, toast }) {
  // Compute every state before updating any view. Notify the active editor
  // last so its search, diagnostics and autosave see a consistent project.
  function commit(active, pending) {
    for (const [file, tr] of pending) {
      file.state = tr.state;
      if (tr.docChanged) {
        file.text = tr.state.doc.toString();
        file.caret = tr.state.selection.main.head;
        file.dirty = true;
      }
    }
    for (const [file, tr] of pending) {
      const editor = editors.get(file);
      if (editor && editor !== active) editor.update([tr]);
    }
    active.update([pending.get(activeFile(active))]);
    changed(pending);
  }
  function activeFile(view) {
    for (const [file, editor] of editors) if (editor === view) return file;
  }
  function apply(active, changes, userEvent = 'input.rename') {
    // Let Ctrl+Z work in the invoking tab even if only closed files changed.
    const source = activeFile(active);
    if (!changes.has(source)) changes = new Map([...changes, [source, []]]);
    const group = new WeakSet(changes.keys());
    const pending = new Map();
    for (const [file, edits] of changes)
      pending.set(
        file,
        stateOf(file).update({
          changes: edits,
          project: group,
          userEvent,
        }),
      );
    commit(active, pending);
  }
  // Validate every member before moving even one Blood history cursor.
  function replay(active, direction) {
    const stack = direction === 'undo' ? 'past' : 'future';
    const entry = active.state.history[stack].at(-1);
    if (!entry) return false;
    const available = (state, item) => !item.changed ||
      state.doc.buffer[direction === 'undo' ? 'canUndo' : 'canRedo'];
    if (!entry.group) {
      if (!available(active.state,entry)) return false;
      active.dispatch({replay:direction, scrollIntoView:true});
      return true;
    }
    const members = new Map();
    for (const file of files()) {
      if (!entry.group.has(file)) continue;
      const state = stateOf(file), item = state.history[stack].at(-1);
      if (item?.group !== entry.group || !available(state,item)) {
        toast('Edit history differs in ' + file.path + '. No files changed.');
        return false;
      }
      members.set(file,state);
    }
    const pending = new Map();
    for (const [file,state] of members)
      pending.set(file,state.update({replay:direction, scrollIntoView:true}));
    commit(active,pending);
    return true;
  }
  return { apply, replay };
}
