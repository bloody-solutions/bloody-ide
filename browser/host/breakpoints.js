export { points } from './blood-editor/session.js';

export function setPaused(view, paused) {
  if (view?.state.points && view.state.paused !== paused) view.dispatch({paused});
}
export function togglePoint(view, pos) {
  const lines = view?.state.points;
  if (!lines) return false;
  const n = view.state.doc.lineAt(pos ?? view.state.selection.main.head).number;
  view.dispatch({ points: lines.includes(n) ? lines.filter(x => x !== n) : [...lines,n] });
  return true;
}
