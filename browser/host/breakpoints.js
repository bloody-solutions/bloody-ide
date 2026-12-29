import { StateField, StateEffect, RangeSet } from '@codemirror/state';
import { GutterMarker, lineNumberMarkers, Decoration, EditorView } from '@codemirror/view';

const toggle = StateEffect.define();
const paused = StateEffect.define();
const marker = new (class extends GutterMarker {
  elementClass = 'breakpoint';
})();
const highlight = Decoration.line({ class: 'paused-line' });

export const points = StateField.define({
  create: () => [],
  update(lines, tr) {
    if (tr.docChanged && lines.length) {
      const positions = lines.map((n) => tr.changes.mapPos(tr.startState.doc.line(n).from, 1));
      lines = [...new Set(positions.map((at) => tr.newDoc.lineAt(at).number))];
    }
    for (const effect of tr.effects)
      if (effect.is(toggle)) {
        const n = effect.value;
        lines = lines.includes(n) ? lines.filter((x) => x !== n) : [...lines, n];
      }
    return lines;
  },
  provide: (field) =>
    lineNumberMarkers.compute(['doc', field], (state) =>
      RangeSet.of(
        state.field(field).map((n) => marker.range(state.doc.line(n).from)),
        true,
      ),
    ),
});
const executionLine = StateField.define({
  create: () => 0,
  update(n, tr) {
    if (tr.docChanged) n = 0;
    for (const effect of tr.effects) if (effect.is(paused)) n = effect.value;
    return n;
  },
  provide: (field) =>
    EditorView.decorations.compute(['doc', field], (state) => {
      const n = state.field(field);
      return n && n <= state.doc.lines
        ? Decoration.set([highlight.range(state.doc.line(n).from)])
        : Decoration.none;
    }),
});
export function debugExtensions(file) {
  return [
    executionLine,
    points.init((state) =>
      (file.breakpoints || []).filter((n) => Number.isInteger(n) && n > 0 && n <= state.doc.lines),
    ),
  ];
}
export function setPaused(view, n) {
  const old = view?.state.field(executionLine, false);
  if (old != null && old !== n) view.dispatch({ effects: paused.of(n) });
}
export function togglePoint(view, pos) {
  if (view?.state.field(points, false) == null) return false;
  const line = view.state.doc.lineAt(pos ?? view.state.selection.main.head).number;
  view.dispatch({ effects: toggle.of(line) });
  return true;
}
export const numberEvents = {
  domEventHandlers: {
    mousedown(view, line, event) {
      if (event.button !== 0 || event.shiftKey) return false;
      return togglePoint(view, line.from);
    },
  },
};
