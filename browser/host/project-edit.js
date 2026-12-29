import { StateEffect } from '@codemirror/state';
import { invertedEffects, isolateHistory, undo, redo } from '@codemirror/commands';

// The same marker travels through every participating CodeMirror history.
// A weak set keeps deleted files (and their editor states) collectible.
const projectEdit = StateEffect.define();
const marker = (tr) => tr.effects.find((e) => e.is(projectEdit));
export const rememberProjectEdit = invertedEffects.of((tr) =>
  tr.effects.filter((e) => e.is(projectEdit)),
);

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
    const effect = projectEdit.of(new WeakSet(changes.keys()));
    const pending = new Map();
    for (const [file, edits] of changes)
      pending.set(
        file,
        stateOf(file).update({
          changes: edits,
          annotations: isolateHistory.of('full'),
          effects: effect,
          userEvent,
        }),
      );
    commit(active, pending);
  }
  function dispatchTransactions(transactions, active) {
    const tr = transactions.length === 1 && transactions[0];
    const group = tr && marker(tr)?.value;
    if (!group || !(tr.isUserEvent('undo') || tr.isUserEvent('redo'))) {
      active.update(transactions);
      return;
    }
    const command = tr.isUserEvent('undo') ? undo : redo;
    const pending = new Map([[activeFile(active), tr]]);
    for (const file of files()) {
      if (!group.has(file) || pending.has(file)) continue;
      let other;
      command({ state: stateOf(file), dispatch: (t) => (other = t) });
      if (!other || marker(other)?.value !== group) {
        toast('Edit history differs in ' + file.path + '. No files changed.');
        return;
      }
      pending.set(file, other);
    }
    commit(active, pending);
  }
  return { apply, dispatchTransactions };
}
