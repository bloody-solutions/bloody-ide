import { EditorSelection } from './blood-editor/session.js';
import { selectAll } from './blood-editor/session.js';
import { symbolActions } from './assistance.js';
import { webDocs } from './web-assistance.js';
import { hidePopups } from './editing.js';
import { points, togglePoint } from './breakpoints.js';

function qualifiedName(item) {
  if (!item.file) return item.qualified;
  if (item.kind === 'variable' || item.kind === 'parameter') return;
  const namespace = item.file.text.match(/^\s*namespace\s+([\w.]+)/m)?.[1];
  return [namespace, item.owner, item.name].filter(Boolean).join('.');
}

// Local HTML and embedded pages can deny access to the async clipboard API.
export async function copyText(text, toast) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const input = document.createElement('textarea');
    const active = document.activeElement;
    input.style.cssText = 'position:fixed;left:-10000px;top:0';
    input.value = text;
    document.body.append(input);
    try {
      input.select();
      if (document.execCommand('copy')) return true;
    } catch {
      // The browser may also disallow the legacy clipboard command.
    } finally {
      input.remove();
      active?.focus({ preventScroll: true });
    }
    toast('Clipboard access denied. Select the text and use the copy shortcut.');
    return false;
  }
}

// Do not edit a new tab or selection after a clipboard permission prompt.
async function clipboard(action, view, read, toast) {
  const { state } = view;
  let input;
  if (action === 'paste') {
    try {
      input = await navigator.clipboard.readText();
    } catch {
      toast(
        'Press ' + (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ V' : 'Ctrl V') + ' to paste.',
      );
      return;
    }
    if (!input) return;
  } else {
    const text = state.selection.ranges
      .map((r) => state.sliceDoc(r.from, r.to))
      .join(state.lineBreak);
    if (!(await copyText(text, toast)) || action === 'copy') return;
    input = '';
  }
  if (read() !== view || view.state.doc !== state.doc || !view.state.selection.eq(state.selection))
    return;
  const lines = input.split(/\r\n?|\n/);
  const split = lines.length === state.selection.ranges.length;
  let i = 0;
  const change = state.changeByRange(({ from, to }) => {
    const insert = state.toText(split ? lines[i++] : input);
    return { changes: { from, to, insert }, range: EditorSelection.cursor(from + insert.length) };
  });
  view.dispatch(change, {
    scrollIntoView: true,
    userEvent: action === 'paste' ? 'input.paste' : 'delete.cut',
  });
}

export function installContextMenu({
  read,
  format,
  formatSelection,
  formatProject,
  popup,
  hide,
  toast,
  findUsages,
  getFix,
  symbols,
  workspaceMenu,
}) {
  const pop = document.getElementById('pop');
  const opened = () => !pop.hidden && pop.hasAttribute('data-context');
  let opener;
  function display(anchor, items, keyboard, owner, context = {}) {
    opener = owner;
    popup(anchor, items, context);
    pop.scrollTop = 0;
    const commands = new Map(items.filter(Boolean).map((item) => [item[0], item[4]]));
    for (const button of pop.querySelectorAll('button')) {
      button.onclick = (event) => {
        event.stopPropagation();
        hide();
        commands.get(button.dataset.act)();
      };
    }
    if (keyboard) pop.querySelector('button').focus({ preventScroll: true });
  }
  function open(event, keyboard) {
    const view = read();
    const menu = workspaceMenu(event.target);
    if (menu) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (view) hidePopups(view);
      const anchor = keyboard
        ? menu.opener.getBoundingClientRect()
        : { left: event.clientX, bottom: event.clientY };
      display(anchor, menu.items, keyboard, menu.opener, menu);
      return;
    }
    if (!view) return;
    const row = event.target.closest('#outline [data-symbol]');
    const outline = row && symbols()[Number(row.dataset.symbol)];
    if (!outline && !view.contentDOM.contains(event.target) && event.target !== view.scrollDOM)
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const mouse = { x: event.clientX, y: event.clientY };
    const pos =
      outline?.pos ?? (keyboard ? view.state.selection.main.head : view.posAtCoords(mouse, false));
    const anchor = keyboard
      ? row?.getBoundingClientRect() || view.coordsAtPos(pos) || view.dom.getBoundingClientRect()
      : { left: mouse.x, bottom: mouse.y };
    hidePopups(view);
    if (!row) {
      // Leave every range intact when the pointer is inside any selection.
      if (!view.state.selection.ranges.some((r) => r.from <= pos && pos <= r.to))
        view.dispatch({ selection: { anchor: pos } });
      view.focus();
    }

    const { state } = view;
    const service = state.facet(symbolActions);
    const hit = service?.symbol(state, pos);
    const item = hit?.item;
    const name = item?.name || outline?.name;
    const items = [];
    function add(id, title, icon, key, fn) {
      items.push([
        'ctx' + id,
        title,
        key,
        icon,
        () => {
          if (read() !== view || view.state.doc !== state.doc) return;
          view.focus();
          fn();
        },
      ]);
    }
    const docs = state.facet(webDocs);
    if (docs?.describe(state, pos))
      add('Help', 'Show documentation', 'BookOpen', 'F1', () => docs.show(view, pos));
    const fix = getFix?.(view, pos);
    if (fix) {
      add('Fix', fix.name, 'Check', '', () => fix.apply());
      items.push(null);
    }
    if (name) {
      const onDeclaration = !row && service?.isDeclaration(hit);
      const usages = () =>
        add('Usages', 'Find usages', 'FileSearch', '', () => findUsages(name, hit));
      if (onDeclaration) usages();
      else if (item?.file || item?.path)
        add('Definition', 'Go to definition', 'Waypoints', 'F12', () => service.go(item, hit.from));
      else if (outline)
        add('Definition', 'Go to definition', 'Waypoints', '', () =>
          view.dispatch({ selection: { anchor: pos }, scrollIntoView: true }),
        );
      if (hit)
        add('Help', 'Show documentation', 'BookOpen', 'F1', () => {
          if (row) view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
          service.show(view, pos);
        });
      if (!onDeclaration) usages();
      if (item?.file && !item.library)
        add('Rename', 'Rename symbol', 'Pencil', 'F2', () => service.rename(view, hit));
      add('Name', 'Copy symbol name', 'Copy', '', () => copyText(name, toast));
      const full = item && qualifiedName(item);
      if (full && full !== name)
        add('Qualified', 'Copy qualified name', 'AtSign', '', () => copyText(full, toast));
    }
    const breaks = state.field(points, false);
    if (breaks) {
      const set = breaks.includes(state.doc.lineAt(pos).number);
      add('Breakpoint', set ? 'Remove breakpoint' : 'Add breakpoint', 'CircleDot', 'F9', () =>
        togglePoint(view, pos),
      );
    }
    if (!row) {
      if (items.length && items.at(-1)) items.push(null);
      if (service) {
        if (state.selection.ranges.some((r) => !r.empty))
          add('FormatSelection', 'Format selection', 'TextSelect', 'Ctrl Alt F', formatSelection);
        add('Format', 'Format document', 'Code', 'Shift Alt F', format);
        add('FormatProject', 'Format project', 'Folder', '', formatProject);
        items.push(null);
      }
      if (state.selection.ranges.some((r) => !r.empty)) {
        add('Cut', 'Cut', 'Scissors', 'Ctrl X', () => clipboard('cut', view, read, toast));
        add('Copy', 'Copy', 'Copy', 'Ctrl C', () => clipboard('copy', view, read, toast));
      }
      add('Paste', 'Paste', 'Clipboard', 'Ctrl V', () => clipboard('paste', view, read, toast));
      add('Select', 'Select all', 'TextSelect', 'Ctrl A', () => selectAll(view));
    }

    display(anchor, items, keyboard, row || view.contentDOM);
  }
  // Suppress native right-button selection changes before the contextmenu
  // event. The normal browser menu remains available in forms and the terminal.
  document.addEventListener(
    'mousedown',
    (e) => {
      if (e.button === 2 && read()?.contentDOM.contains(e.target)) e.preventDefault();
    },
    true,
  );
  document.addEventListener(
    'contextmenu',
    (e) => {
      if (!pop.hidden && pop.contains(e.target)) e.preventDefault();
      else open(e, e.button === 0 && !e.clientX && !e.clientY);
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        open(e, true);
        return;
      }
      if (!opened()) return;
      const buttons = [...pop.querySelectorAll('button')];
      const index = buttons.indexOf(document.activeElement);
      const last = buttons.length - 1;
      let next;
      switch (e.key) {
        case 'ArrowDown':
          next = index === last ? 0 : index + 1;
          break;
        case 'ArrowUp':
          next = index <= 0 ? last : index - 1;
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = last;
          break;
        case 'Enter':
        case ' ':
          buttons[Math.max(index, 0)].click();
          break;
        case 'Escape':
          hide();
          opener?.focus({ preventScroll: true });
          break;
        default:
          if (!['Control', 'Alt', 'Meta', 'Shift'].includes(e.key)) {
            hide();
            if (index >= 0) opener?.focus({ preventScroll: true });
          }
          return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (next != null) buttons[next].focus();
    },
    true,
  );
  window.addEventListener('blur', () => {
    if (opened()) hide();
  });
  return (button) => {
    const menu = workspaceMenu(button);
    if (menu) display(button, menu.items, false, button, menu);
  };
}
