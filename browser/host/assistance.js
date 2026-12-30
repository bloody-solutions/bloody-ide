import {
  hoverTooltip,
  activateHover,
  closeHoverTooltips,
  EditorView,
  ViewPlugin,
} from '@codemirror/view';
import {
  autocompletion,
  completionStatus,
  closeCompletion,
  snippet,
  snippetCompletion,
  setSelectedCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import { context, argNames } from './symbols.js';
import { reference } from './reference.js';
import { records } from './wasm.js';
import { colourBindings, colourCount, drawColour } from './bindings.js';
import { Facet } from '@codemirror/state';

// Each tab owns the lookup and navigation callbacks used by F1 and F12.
// The context menu can target a position other than the main cursor.
export const symbolActions = Facet.define({ combine: (providers) => providers[0] });

function part(tag, cls, text) {
  const n = document.createElement(tag);
  n.className = cls;
  n.textContent = text;
  return n;
}

// Use the editor's Blood lexer and binding colours without creating another
// editor. Keep unmarked whitespace, and treat all project text as plain text.
function codeFragment(node, parameters, ownerKind) {
  const source = node.textContent;
  if (!source || source.length > 4096) return node;
  let data, embedded;
  try {
    data = records(source);
    embedded = colourBindings(source, data);
  } catch {
    return node;
  }
  const content = document.createDocumentFragment();
  let cursor = 0;
  function addToken(tag, from, to) {
    const token = source.slice(from, to);
    // A bare owner lacks its declaration keyword. Keep the lexer's colours
    // on any qualified prefix, and colour the last identifier by its role.
    if (ownerKind && to === source.length) tag = ownerKind === 'function' ? 3 : 2;
    else if (tag === 8) parameters.add(token);
    else if ((tag === 14 || tag === 15) && parameters.has(token)) tag = 8;
    if (from > cursor) content.append(source.slice(cursor, from));
    content.append(part('span', 'tok' + tag, token));
    cursor = to;
  }
  for (let i = 0; i < data.length; i += 3)
    if (data[i] < colourCount) drawColour(data, i, embedded, addToken);
  if (cursor < source.length) content.append(source.slice(cursor));
  node.replaceChildren(content);
  return node;
}

function docCard(item, action) {
  const card = part('div', 'symbol-doc', '');
  const head = part('div', 'doc-head', '');
  head.append(
    part('span', 'doc-kind ' + item.kind, item.kind),
    part(
      'span',
      'doc-origin',
      item.web ? 'blood-web v4' : item.library ? 'Blood 0.0.26' : item.file ? item.path + ' · ' + item.line : 'Blood',
    ),
  );
  const parameters = new Set(item.kind === 'parameter' ? [item.name] : []);
  const signature = codeFragment(part('div', 'doc-signature', item.signature), parameters);
  const desc = part('div', 'doc-description', '');
  if (item.relation) {
    const { label, name, kind } = item.relation;
    desc.append(label, codeFragment(part('code', '', name), parameters, kind), '.');
  } else {
    const explanation = item.description || '';
    for (const [i, s] of explanation.split('`').entries())
      desc.append(i % 2 ? codeFragment(part('code', '', s), parameters) : document.createTextNode(s));
  }
  card.append(head, signature, desc);
  if (action) {
    const jump = part('button', 'doc-link', action.label);
    jump.append(
      part('kbd', '', /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ + click' : 'Ctrl + click'),
    );
    jump.addEventListener('mousedown', (e) => e.preventDefault());
    jump.onclick = action.run;
    card.append(jump);
  }
  return card;
}

function pausedValue(hit, frame, doc) {
  const binding = hit.binding;
  if (!binding || !frame?.locals) return;
  let value = frame.locals.find((v) => v.name === binding.name);
  if (!value) return;
  // Match the exact binding, including shadowed names in the same function.
  if (value.from != null) {
    if (value.from !== binding.pos) return;
  } else {
    // Older native probes provide just the name and a rendered value.
    if (!frame.line || frame.line > doc.lines) return;
    const line = doc.line(frame.line);
    if (line.to < binding.pos || line.from > binding.to) return;
  }
  for (const key of hit.fields || []) {
    value = value.children?.find((field) => field.name === key);
    if (!value) return;
  }
  return value;
}

function valueRows(node, depth = 0) {
  const rows = part('div', depth ? 'debug-fields' : 'debug-value', '');
  const fields = node.children?.length ? node.children : [{ name: 'Value', value: node.value }];
  for (const field of fields) {
    const expandable = field.children?.length;
    const row = part(expandable ? 'summary' : 'div', 'debug-row', '');
    const key = /^\d+$/.test(field.name) ? '[' + field.name + ']' : field.name;
    const str = String(field.value);
    const colour = str.startsWith('"')
      ? 'tok4'
      : /^-?\d/.test(str)
        ? 'tok5'
        : /^(true|false)$/.test(str)
          ? 'tok10'
          : 'tok2';
    row.append(part('span', 'debug-key', key), part('code', colour, str));
    if (expandable) {
      const details = part('details', '', '');
      details.append(row);
      details.addEventListener('toggle', () => {
        if (details.open && details.childElementCount === 1)
          details.append(valueRows(field, depth + 1));
      });
      rows.append(details);
    } else rows.append(row);
  }
  if (node.truncated) rows.append(part('div', 'debug-more', '…'));
  return rows;
}

function hoverCard(view, hit, action, currentFrame) {
  const dom = docCard(hit.item, action);
  if (!hit.binding) return { dom };
  const signature = dom.querySelector('.doc-signature');
  const kind = dom.querySelector('.doc-kind');
  let previous, details;
  function update() {
    const frame = currentFrame();
    if (frame === previous) return;
    previous = frame;
    details?.remove();
    const value = pausedValue(hit, frame, view.state.doc);
    kind.classList.toggle('doc-paused', !!value);
    if (!value) return;
    details = valueRows(value);
    details.setAttribute('aria-label', 'Paused in ' + frame.name + ', line ' + frame.line);
    signature.after(details);
  }
  update();
  return { dom, update };
}

function completion(item, model, addCall) {
  const type = item.type || (item.kind === 'variable' ? model.resolveType(item) : '');
  const call = ['method', 'function'].includes(item.kind);
  const some = item.qualified === 'std.Option.Some';
  const c = {
    label: item.name,
    displayLabel: item.insertName,
    type:
      {
        struct: 'class',
        trait: 'interface',
        parameter: 'variable',
        variant: 'enum',
        field: 'property',
        attribute: 'keyword',
        service: 'class',
      }[item.kind] || item.kind,
    detail: item.returns ? '→ ' + item.returns : type && type !== item.name ? type : item.kind,
    boost: item.named ? 18 :
      item.kind === 'variable' || item.kind === 'parameter'
        ? 14
        : item.file
          ? 9
          : item.library
            ? -Math.min(15, Math.floor(item.name.length / 2))
            : 0,
    info: () => docCard(model.describe(item)),
  };
  if ((call || some) && addCall)
    c.apply = (view, choice, from, to) => {
      const params = some ? ['value'] : item.args
        ? item.args.slice(item.instance ? 1 : 0)
        : argNames(item.signature, item.instance);
      const block = item.instance && item.options === 'web.Attrs' && params.at(-1) === 'body';
      if (block) params.pop();
      const args = params.map((x) => '$' + '{' + x + '}').join(', ');
      const template =
        (item.insertName || item.name) +
        (block && !params.length ? '' : '(' + args + ')') +
        (block ? ' { v =>\n\t${}\n}' : params.length ? '$' + '{}' : '');
      snippet(template)(view, choice, from, to);
    };
  else if (item.insertName) c.apply = item.insertName;
  return c;
}
export function mouseSelect(view) {
  function choose(e) {
    const row = e.target.closest('.cm-tooltip-autocomplete li[role="option"]');
    if (!row || row.hasAttribute('aria-selected')) return;
    const idx = Number(row.id.split('-').pop());
    if (Number.isInteger(idx) && completionStatus(view.state) === 'active')
      view.dispatch({ effects: setSelectedCompletion(idx) });
  }
  view.dom.addEventListener('pointermove', choose);
  return {
    destroy() {
      view.dom.removeEventListener('pointermove', choose);
    },
  };
}
export function languageHelp(file, host, analysis, snippets) {
  const lookup = (state, pos) => {
    const { src, data } = state.field(analysis);
    return context(file, host.files(), src, data, pos, analysis);
  };
  function symbol(state, pos) {
    const { src, limit } = state.field(analysis);
    if (limit || !/[@\w]/.test(src.slice(Math.max(0, pos - 1), pos + 1))) return;
    return lookup(state, pos).at(pos);
  }
  const go = (item, origin) => {
    if (!item?.file && !item?.path) return false;
    host.open(item, origin);
    return true;
  };
  const isDeclaration = (hit) => hit?.item.file === file && hit.item.pos === hit.from;
  // A queued hover timer can fire after modifier-click has already opened Search.
  // Ignore it until the mouse moves again or the user explicitly requests help.
  let dismissed = false;
  // The hover button and modifier-click always act on the same occurrence.
  function navigation(view, hit) {
    if (!hit || (!hit.item.file && !hit.item.path)) return;
    const { item, from } = hit;
    const declaration = isDeclaration(hit);
    return {
      label: declaration ? 'Find usages' : 'Go to definition',
      run() {
        dismissed = true;
        if (view.state.field(hover.active).length) view.dispatch({ effects: closeHoverTooltips });
        if (declaration) host.findUsages(item.name, hit);
        else go(item, from);
      },
    };
  }
  const moved = (tr) => tr.docChanged || (tr.selection && !tr.selection.eq(tr.startState.selection));
  const hover = hoverTooltip(
    (view, pos, side) => {
      if (dismissed || completionStatus(view.state) || document.getElementById('pop')?.hidden === false)
        return null;
      const hit = symbol(view.state, pos);
      if (!hit || (hit.from === pos && side < 0) || (hit.to === pos && side > 0)) return null;
      return {
        pos: hit.from,
        end: hit.to,
        above: true,
        create: () => hoverCard(view, hit, navigation(view, hit), () => host.debugFrame?.(file.path)),
      };
    },
    { hoverTime: 180, hideOn: moved },
  );
  const complete = (ctx) => {
    const term = ctx.matchBefore(/@?\w*/);
    if (!term || ctx.state.field(analysis).limit) return null;
    const { src } = ctx.state.field(analysis);
    if (!term.text && !ctx.explicit && src[term.from - 1] !== '.') return null;
    const model = lookup(ctx.state, ctx.pos);
    const entries = model.suggest(term.from, term.text, ctx.explicit);
    if (!entries.length) return null;
    const to = ctx.pos + (src.slice(ctx.pos).match(/^\w+/)?.[0].length || 0);
    const addCall = !/^\s*[(<]/.test(src.slice(to));
    const options = entries.map((item) => completion(item, model, addCall));
    if (
      model.receiver(term.from) === null &&
      !term.text.startsWith('@') &&
      !/(?:->|:)\s*$/.test(src.slice(Math.max(0, term.from - 20), term.from))
    ) {
      for (const [label, detail, t] of snippets) {
        if (entries.some((i) => i.file && i.name === label)) continue;
        options.push(
          snippetCompletion(t, {
            label,
            detail,
            type: 'snippet',
            boost: -3,
            info: () =>
              docCard({
                kind: 'snippet',
                signature: t.replace(/\$\{([^}]*)\}/g, '$1').replaceAll('\t', '    '),
                description: reference[label] || reference['@' + label] || detail,
              }),
          }),
        );
      }
    }
    return { from: term.from, to, options, validFor: /^@?\w*$/ };
  };
  function definition(view) {
    const hit = symbol(view.state, view.state.selection.main.head);
    if (!go(hit?.item)) host.toast('No definition found here');
    return true;
  }
  function rename(view, hit = symbol(view.state, view.state.selection.main.head)) {
    dismissed = true;
    host.renameSymbol(hit);
    return true;
  }
  function show(view, pos = view.state.selection.main.head) {
    const hit = symbol(view.state, pos);
    if (!hit) {
      host.toast('Place the cursor on a name or keyword');
      return true;
    }
    dismissed = false;
    closeCompletion(view);
    activateHover(view, hit.from, 1, {
      tooltip: hover,
      until: moved,
    });
    return true;
  }
  const links = EditorView.domEventHandlers({
    mousedown(e, view) {
      if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return false;
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
      if (pos == null) return false;
      const action = navigation(view, symbol(view.state, pos));
      if (!action) return false;
      e.preventDefault();
      queueMicrotask(action.run);
      return true;
    },
    mousemove(e, view) {
      if (e.movementX || e.movementY) dismissed = false;
      view.contentDOM.classList.toggle('go-mod', e.ctrlKey || e.metaKey);
    },
    mouseleave(e, view) {
      dismissed = false;
      view.contentDOM.classList.remove('go-mod');
    },
    keydown(e, view) {
      if (e.key === 'Control' || e.key === 'Meta') view.contentDOM.classList.add('go-mod');
    },
    keyup(e, view) {
      if (e.key === 'Control' || e.key === 'Meta') view.contentDOM.classList.remove('go-mod');
    },
    blur(e, view) {
      view.contentDOM.classList.remove('go-mod');
    },
  });
  const commands = [
    { key: 'F12', run: definition },
    { key: 'F1', run: show },
    { key: 'F2', run: rename },
    { key: 'Ctrl-Space', run: startCompletion },
    {
      key: 'Escape',
      run: (v) => {
        if (!v.state.field(hover.active).length) return false;
        v.dispatch({ effects: closeHoverTooltips });
        return true;
      },
    },
  ];
  const extensions = [
    symbolActions.of({ symbol, go, show, isDeclaration, rename }),
    hover,
    links,
    ViewPlugin.define(mouseSelect),
    autocompletion({
      override: [complete],
      icons: true,
      activateOnTyping: true,
      activateOnTypingDelay: 75,
      interactionDelay: 25,
      maxRenderedOptions: 45,
    }),
  ];
  return { commands, extensions };
}
