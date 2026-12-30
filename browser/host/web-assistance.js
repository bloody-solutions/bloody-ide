// Offline language services share the same parse tree as the editor.
import { snippet } from './blood-editor/popups.js';
import { draw } from './blood-ui/bridge.js';
import { syntaxTree, parsers, localOptions } from './blood-editor/web-syntax.js';
import { getLanguageService, getDefaultHTMLDataProvider, newHTMLDataProvider } from 'vscode-html-languageservice';
import { getCSSLanguageService, getDefaultCSSDataProvider } from 'vscode-css-languageservice';
import { TextDocument } from 'vscode-languageserver-textdocument';

import { configName, settings } from './web-local.js';
import { configDocs, configOptions } from './web-config.js';

export const webDocs = Symbol('webDocs');
const bindings = [
  ['action', 'Send the signed action number to `update(state, action)` on click.'],
  ['value', 'Show the text returned by `draw(state)`. On a `doc-attr` tap, set the value of the named attribute.', true],
  ['island', 'Name this independent interactive area. Register the same name in the Blood application.'],
  ['src', 'Set the URL of the WebAssembly module that provides this island.'],
  ['props', 'Pass initial properties encoded as hexadecimal bytes.'],
  ['build', 'Identify the build that generated this markup.'],
  ['dev', 'Fetch the island module without the browser cache during development.', true],
  ['feat', 'Preload runtime features while loading the island.', {
    motion: 'Preload animation support.', net: 'Preload network support.',
    'motion,net': 'Preload both motion and networking.',
  }],
  ['boot', 'Choose when the island becomes interactive. The default is `eager`.', {
    eager: 'Start immediately when the page loads.',
    visible: 'Start when the island enters the viewport.',
    idle: 'Start during a browser idle period.',
    interact: 'Start on pointer entry, focus or click.',
    manual: 'Wait for an explicit boot request.',
  }],
  ['tap', 'Assign a click behaviour that works without a WebAssembly module.', {
    toggle: 'Show or hide the element named by `data-bw-target`.',
    tab: 'Select a panel in the specified tab group.',
    copy: 'Copy `data-bw-copy` to the clipboard when permitted.',
    'doc-attr': 'Set `data-bw-name` on the document root to `data-bw-value`.',
  }],
  ['target', 'Set the target ID for a toggle. Omit the leading `#`.'],
  ['copy', 'Set the text copied by a `copy` tap.'],
  ['done', 'Show this label briefly after the clipboard write succeeds.'],
  ['group', 'Group related tab buttons. Match `data-bw-panel-group` on the panels.'],
  ['panel', 'Identify the panel shown when this tab is selected. Match its `data-bw-panel-id`.'],
  ['panel-group', 'Group panels controlled by tabs with the same `data-bw-group`.'],
  ['panel-id', 'Identify this panel within its group.'],
  ['query', 'Name the URL parameter that stores the selected tab, where history updates are allowed.'],
  ['name', 'Choose the root attribute for a `doc-attr` tap, such as `data-theme`.'],
  ['remember', 'Save the root attribute in local storage when permitted.', {
    '0': 'Do not persist.', '1': 'Remember the value.',
  }],
].map(([key, description, choices]) => ({
  name: 'data-bw-' + key, description,
  valueSet: choices === true ? 'v' : undefined,
  values: choices && choices !== true
    ? Object.entries(choices).map(([name, description]) => ({ name, description })) : undefined,
}));

const clientCapabilities = { textDocument: {
  completion: { completionItem: { documentationFormat: ['plaintext'] } },
  hover: { contentFormat: ['plaintext'] },
} };
let html, svg, css, properties, pseudos;
// Parse HTML once. Choose the provider per request, since a single document
// can contain both an HTML <title> and the accessible name of an SVG.
function svgContext(tree, pos) {
  const current = tree.findNodeAt(pos);
  for (let n = current; n; n = n.parent) {
    const tag = n.tag?.toLowerCase();
    if (tag === 'svg') return true;
    if (tag === 'foreignobject' && current !== n) return false;
  }
  return false;
}

function markupService(tags, globalAttributes, useDefaultDataProvider) {
  return getLanguageService({
    clientCapabilities, useDefaultDataProvider,
    customDataProviders: [newHTMLDataProvider('blood-web', {
      version: 1.1, tags, globalAttributes: [...bindings, ...globalAttributes],
    })],
  });
}

function service(isCSS) {
  if (isCSS) return css ??= getCSSLanguageService({ clientCapabilities });
  if (!html) {
    const data = JSON.parse(draw('svgCatalogue'));
    const reference = (item, kind) => ({ ...item, references: [{ name: 'MDN Reference',
      url: 'https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/' + kind + '/' + item.name }] });
    const attributes = new Map(data.attributes.map(a => [a.name, reference(a, 'Attribute')]));
    const tags = data.tags.map(tag => ({ ...reference(tag, 'Element'),
      attributes: tag.attributes.map(name => attributes.get(name)) }));
    const globals = getDefaultHTMLDataProvider();
    const shared = globals.provideAttributes('svg').map(a => a.valueSet ?
      { ...a, values: globals.provideValues('svg', a.name) } : a);
    svg = markupService(tags, [...data.presentation.map(a => reference(a, 'Attribute')), ...shared], false);
    html = markupService(tags.filter(t => t.name === 'svg'), [], true);
  }
  return html;
}

// A mouse position is a caret boundary. Prefer a name over the preceding
// bracket, whitespace or colon, while keeping the final caret on the name.
function helpToken(state, pos) {
  const tree = syntaxTree(state);
  const left = tree.resolveInner(pos, -1);
  if (left.to === pos && left.name.endsWith('Name')) return left;
  const right = tree.resolveInner(pos, 1);
  return right.from === pos && right.name.endsWith('Name') ? right : left;
}

function node(tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}

function prose(text) {
  if (Array.isArray(text)) return text.map(prose).join('\n\n');
  return typeof text === 'string' ? text : text?.value || '';
}

// Always create text nodes, even for CSS selectors coming from the workspace.
// Only a reference URL on MDN's own origin can become a clickable link.
function card(name, kind, description, origin) {
  const root = node('div', 'symbol-doc web-help', '');
  const header = node('div', 'doc-head', '');
  header.append(node('span', 'doc-kind ' + kind, kind), node('span', 'doc-origin', origin));
  const signature = node('div', 'doc-signature', '');
  const klass = { tag: 'tok1', attribute: 'tok8', property: 'tok3', value: 'tok4' };
  signature.append(node('span', klass[kind] || 'tok2', kind === 'tag' ? '<' + name + '>' : name));
  const body = node('div', 'doc-description', '');
  for (const paragraph of prose(description).split(/\n\s*\n/)) {
    if (!paragraph || paragraph.includes('across major browsers (Baseline')) continue;
    const url = /^MDN Reference: (https:\/\/developer\.mozilla\.org\/\S+)$/.exec(paragraph);
    if (url) {
      const link = node('a', 'web-mdn', 'MDN Reference ↗');
      link.href = url[1];
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      body.append(link);
    } else if (paragraph.startsWith('Syntax: ')) {
      body.append(node('code', 'web-syntax', paragraph.slice(8)));
    } else {
      const p = node('p', '', '');
      const plain = paragraph.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1').replaceAll('**', '');
      for (const [i, part] of plain.split('`').entries())
        p.append(i % 2 ? node('code', '', part) : part);
      body.append(p);
    }
  }
  root.append(header, signature, body);
  return root;
}

function attribute(doc, n) {
  const name = n.parent.getChild('AttributeName');
  if (!name) return {};
  const quote = n.name === 'AttributeValue';
  const from = n.from + Number(quote);
  const closed = quote && n.to > from && doc[n.to - 1] === doc[n.from];
  return { name: doc.slice(name.from, name.to).toLowerCase(), from, to: n.to - Number(closed) };
}

// Translate positions for CSS inside HTML. A style attribute is a list of
// declarations, so wrap it in a temporary rule before asking the CSS service.
function region(state, pos, htmlFile) {
  if (!htmlFile) return { css: true, from: 0, to: state.doc.length };
  let n = syntaxTree(state).resolve(pos, -1);
  while (n) {
    if (n.name === 'StyleSheet') return { css: true, from: n.from, to: n.to };
    if (n.name === 'OpenTag' && n.to === pos && n.nextSibling?.name === 'StyleSheet')
      return { css: true, from: pos, to: n.nextSibling.to };
    if (n.name === 'AttributeValue' || n.name === 'UnquotedAttributeValue') {
      const attr = attribute(state.doc.toString(), n);
      if (pos >= attr.from && pos <= attr.to) {
        if (attr.name === 'style') return { css: true, inline: true, ...attr };
        return { css: false, from: 0, to: state.doc.length, attr };
      }
    }
    n = n.parent;
  }
  return { css: false, from: 0, to: state.doc.length };
}

const declarations = new WeakMap();
function collect(file) {
  const { text, path } = file;
  const memo = declarations.get(file);
  if (memo?.text === text && memo.path === path) return memo.items;
  const items = [];
  if (/\.(css|html?)$/i.test(path) && typeof text === 'string' && text.length <= 1500000) {
    const lang = /\.css$/i.test(path) ? parsers.CSS : parsers.HTML;
    const add = (kind, name, pos, detail) => items.push({ kind, name, pos, detail });
    lang.parse(text).iterate({ enter(n) {
      if (n.name === 'ClassName') add('class', text.slice(n.from, n.to), n.from);
      if (n.name === 'IdName') add('id', text.slice(n.from + 1, n.to), n.from + 1);
      if (n.name === 'VariableName' && n.node.parent.name === 'Declaration')
        add('variable', text.slice(n.from, n.to), n.from, text.slice(n.from, Math.min(n.node.parent.to, n.from + 180)));
      if (n.name === 'AttributeValue' || n.name === 'UnquotedAttributeValue') {
        const { name, from, to } = attribute(text, n.node);
        if (name === 'class' || name === 'id')
          for (const part of text.slice(from, to).matchAll(/\S+/g)) add(name, part[0], from + part.index);
      }
    } });
  }
  declarations.set(file, { text, path, items });
  return items;
}

function relative(from, to) {
  const base = from.split('/').slice(0, -1), parts = to.split('/');
  while (base.length && base[0] === parts[0]) { base.shift(); parts.shift(); }
  return '../'.repeat(base.length) + parts.join('/');
}

function projectOptions(ctx, file, files, area) {
  const line = ctx.state.doc.lineAt(ctx.pos);
  const left = line.text.slice(Math.max(0, ctx.pos - line.from - 500), ctx.pos - line.from);
  const attr = area.attr?.name;
  const path = /^(?:src|href|poster|data-bw-src)$/.test(attr) ||
    area.css && /(?:url\(\s*['"]?|@import\s+['"])[^"'()\s]*$/i.test(left);
  const fragment = attr === 'href' && /#[\w-]*$/.test(left);
  const variable = area.css && /var\(\s*[\w-]*$/.test(left);
  const useVariable = area.css && /:\s*--[\w-]*$/.test(left);
  const selector = area.css && !area.inline && !/[:{][^{};]*$/.test(left) && left.match(/([.#])[\w-]*$/)?.[1];
  const kind = fragment || /^(?:for|aria-controls|aria-labelledby|aria-describedby|data-bw-target|id)$/.test(attr)
    ? 'id' : attr === 'class' ? 'class' : variable || useVariable ? 'variable'
      : selector === '.' ? 'class' : selector === '#' ? 'id' : '';
  if (!kind && !path) return;
  const word = ctx.matchBefore(kind ? /[\w-]*/ : /[^"'()\s=<>]*/);
  if (!word) return;
  const options = new Map();
  function addPath(path, entry) {
    const name = relative(file.path, path);
    const label = word.text.startsWith('./') ? './' + name : name;
    const detail = entry ? 'WASM target' : 'file';
    const hint = entry ? 'Built from `' + entry + '`.' : 'Local file in this project.';
    options.set(label, { label, type: 'text', detail, boost: 8,
      info: () => card(path, detail, hint, entry ? configName : 'Project') });
  }
  for (const source of files) {
    if (!kind) {
      if (source === file || /\.(?:blood|lock)$/i.test(source.path)) continue;
      if (attr === 'data-bw-src' && !/\.wasm$/i.test(source.path)) continue;
      addPath(source.path);
      continue;
    }
    for (const item of collect(source)) {
      if (item.kind !== kind || (file === source && item.pos === word.from)) continue;
      const label = item.name;
      if (!options.has(label)) options.set(label, {
        label, type: kind, detail: source.path, boost: 10,
        apply: useVariable ? 'var(' + label + ')' : label,
        info: () => card(label, kind, item.detail || 'Defined in ' + source.path, 'Project'),
      });
    }
  }
  if (attr === 'data-bw-src') {
    // Targets take precedence over imported modules with the same path.
    // An unfinished manifest must not disable suggestions for local files.
    let targets = [];
    try { targets = settings(files).targets; } catch {}
    for (const { path, entry } of targets) addPath(path, entry);
  }
  if (!options.size) return;
  const right = line.text.slice(ctx.pos - line.from);
  const rest = right.match(kind ? /^[\w-]*/ : /^[^"'()\s=<>]*/)[0];
  return { from: word.from, to: ctx.pos + rest.length, options: [...options.values()] };
}

function category(item, isCSS) {
  if (!isCSS) return ({ 10: 'tag', 12: 'attribute' })[item.kind] || 'value';
  return ({ 3: 'function', 6: 'variable', 10: 'property', 14: 'keyword', 16: 'colour' })[item.kind] || 'value';
}

// Some input attributes have a value list but no description in the
// upstream HTML dataset. Supply short hints for those missing entries.
const fallback = {
  type: 'Select the behaviour of this element, such as a button action or input control.',
  href: 'URL or local path of the linked resource.',
  src: 'URL or local path of the resource to load.',
  alt: 'A text alternative for the image.',
  rel: 'Describe the relationship between this document and the linked resource.',
  accept: 'Suggest which file types the file picker should show. Validate uploads separately.',
  autocomplete: 'Hint which stored value the browser can fill in for this control.',
  autofocus: 'Request focus when the page loads or the surrounding dialog opens.',
  checked: 'Mark this checkbox or radio button as initially selected.',
  dirname: 'Include the direction of the entered text in the form submission.',
  disabled: 'Disable the control and omit it from the submitted form.',
  form: 'Associate the control with the form that has this ID.',
  formaction: 'Choose the submission URL when this button submits the form.',
  formenctype: 'Choose how to encode submitted form data for this button.',
  formmethod: 'Choose the submission method for this button.',
  formnovalidate: 'Skip browser validation when submitting with this button.',
  formtarget: 'Choose where to display the response when submitting with this button.',
  height: 'Set the image height in CSS pixels.',
  inputmode: 'Suggest a suitable on-screen keyboard without restricting the input value.',
  list: 'Reference a datalist by its ID to suggest values.',
  max: 'Set the greatest permitted value.',
  maxlength: 'Limit the text length in UTF-16 code units.',
  min: 'Set the smallest permitted value.',
  minlength: 'Set the minimum text length in UTF-16 code units.',
  multiple: 'Allow more than one file or email address.',
  name: 'Identify the field in submitted form data.',
  pattern: 'Require the entire non-empty value to match a regular expression.',
  placeholder: 'Show a short hint while the field is empty. Keep a separate label.',
  popovertarget: 'Identify the popover controlled by this button.',
  popovertargetaction: 'Show, hide or toggle the target popover.',
  readonly: 'Allow selection but prevent editing. The form still submits this value.',
  required: 'Require a value before the form can be submitted.',
  size: 'Set the approximate visible width of the field in characters.',
  step: 'Set the spacing between valid values for number, date or time controls.',
  value: 'Provide the initial value or the value submitted when the control is selected.',
  width: 'Set the image width in CSS pixels.',
};

export function webHelp(file, host, language) {
  if (language === 'JavaScript' || (language === 'JSON' && file.path !== configName))
    return { complete: localOptions };
  let cached;
  function lookup(state, area) {
    if (cached?.doc === state.doc && cached.from === area.from && cached.to === area.to &&
        cached.css === area.css && cached.inline === area.inline) return cached;
    const prefix = area.inline ? 'a{' : '';
    const raw = prefix + state.sliceDoc(area.from, area.to) + (area.inline ? '}' : '');
    const lang = area.css ? 'css' : 'html';
    const ls = service(area.css);
    const text = TextDocument.create('file:///' + file.path, lang, 1, raw);
    const tree = area.css ? ls.parseStylesheet(text) : ls.parseHTMLDocument(text);
    const offset = area.from - prefix.length;
    return cached = {
      ...area, doc: state.doc, ls, text, tree,
      position: (p) => text.positionAt(p - offset),
      offset: (p) => offset + text.offsetAt(p),
    };
  }
  function complete(ctx) {
    const { state, pos } = ctx;
    if (state.doc.length > 1500000) return null;
    if (language === 'JSON') return configOptions(ctx, host.files(), card);
    if (syntaxTree(state).resolveInner(pos, -1).name === 'Comment') return null;
    const area = region(state, pos, language === 'HTML');
    const project = projectOptions(ctx, file, host.files(), area);
    if (project) return project;
    const left = state.sliceDoc(Math.max(0, pos - 2), pos);
    if (!ctx.explicit && (!left || /[>;})]$/.test(left))) return null;
    const { ls: base, text, tree, position, offset } = lookup(state, area);
    const ls = !area.css && svgContext(tree, pos) ? svg : base;
    const { items } = ls.doComplete(text, position(pos), tree);
    const first = items.find((item) => item.textEdit?.range);
    if (!first) return null;
    const from = offset(first.textEdit.range.start), to = offset(first.textEdit.range.end);
    if (from < area.from || from > pos || to < pos || to > area.to) return null;
    const options = [];
    for (const item of items) {
      const { label, textEdit, documentation } = item;
      if (!textEdit?.range || from !== offset(textEdit.range.start) || to !== offset(textEdit.range.end)) continue;
      const kind = category(item, area.css);
      const bw = label.startsWith('data-bw-') || area.attr?.name.startsWith('data-bw-');
      const origin = bw ? 'blood-web' : area.css ? 'CSS' : ls === svg || label === 'svg' ? 'SVG' : 'HTML';
      const insert = textEdit.newText;
      const apply = item.insertTextFormat === 2 && insert.includes('$')
        ? snippet(insert.replace(/\$(\d+)/g, (_, num) => '$' + '{' + num + '}')) : insert;
      const docs = documentation || (kind === 'attribute' && Object.hasOwn(fallback, label) ? fallback[label] : '');
      options.push({
        label, detail: bw ? origin : kind, type: kind === 'attribute' ? 'property' : kind,
        apply, boost: item.tags?.includes(1) ? -20 : bw ? 4 : 0,
        info: docs ? () => card(label, kind, docs, origin) : undefined,
        trigger: item.command?.command === 'editor.action.triggerSuggest' ||
          (kind === 'attribute' && insert.includes('$1')),
      });
    }
    return options.length ? { from, to, options } : null;
  }

  function describe(state, pos) {
    if (state.doc.length > 1500000) return;
    if (language === 'JSON') return configDocs(state, pos, card);
    const area = region(state, pos, language === 'HTML');
    const { ls: base, text, tree, position, offset } = lookup(state, area);
    const ls = !area.css && svgContext(tree, pos) ? svg : base;
    const token = helpToken(state, pos);
    const hit = ls.doHover(text, position(pos), tree);
    let from = hit?.range ? Math.max(area.from, offset(hit.range.start)) : token.from;
    let to = hit?.range ? Math.min(area.to, offset(hit.range.end)) : token.to;
    let description = hit?.contents, name = state.sliceDoc(from, to);
    let kind = area.css ? 'property' : token.name === 'TagName' ? 'tag' : area.attr ? 'value' : 'attribute';
    if (area.css) {
      if (token.name === 'PseudoClassName') {
        if (!pseudos) {
          const data = getDefaultCSSDataProvider();
          pseudos = new Map([...data.providePseudoClasses(), ...data.providePseudoElements()]
            .map((item) => [item.name, item.description]));
        }
        const start = token.prevSibling?.from ?? token.from;
        const selector = state.sliceDoc(start, token.to);
        const docs = pseudos.get(selector) || pseudos.get(selector + '()');
        if (docs) return { from: start, to: token.to, render: () => card(selector, 'selector', docs, 'CSS') };
      }
      if (token.name === 'ValueName') {
        const prop = token.parent.getChild('PropertyName');
        if (prop) {
          properties ??= new Map(getDefaultCSSDataProvider().provideProperties().map((p) => [p.name, p]));
          const key = state.sliceDoc(prop.from, prop.to);
          const value = state.sliceDoc(token.from, token.to);
          const help = properties.get(key)?.values?.find((i) => i.name === value)?.description;
          if (help) {
            from = token.from;
            to = token.to;
            name = value;
            kind = 'value';
            description = help;
          }
        }
      }
      if (Array.isArray(description)) kind = 'selector';
      if (token.name === 'VariableName') {
        const symbol = state.sliceDoc(token.from, token.to);
        for (const source of host.files()) {
          const match = collect(source).find((d) => d.kind === 'variable' && d.name === symbol);
          if (match) return { from: token.from, to: token.to,
            render: () => card(symbol, 'variable', match.detail, source.path) };
        }
      }
    } else if (!description && area.attr) {
      // Free-form values such as path commands have no separate vocabulary.
      // Show the governing attribute instead of repeating a long path.
      const key = token.parent?.getChild('AttributeName');
      if (key) return describe(state, key.from);
    } else if (kind === 'attribute') {
      description ||= Object.hasOwn(fallback, name) ? fallback[name] : null;
    }
    if (!description || from >= to || from < area.from || to > area.to) return;
    const origin = name.startsWith('data-bw-') || area.attr?.name.startsWith('data-bw-')
      ? 'blood-web' : area.css ? 'CSS' : ls === svg ? 'SVG' : 'HTML';
    return { from, to, render: () => card(name, kind, description, origin) };
  }

  function hover(view, pos) {
    const hit = describe(view.state,pos);
    if (hit) return {pos:hit.from, create: () => ({dom: hit.render()})};
  }
  function show(view,pos = view.state.selection.main.head) {
    if (!view.showHover(pos)) host.toast(language === 'JSON' ? 'Place the cursor on a build setting' :
      'Place the cursor on an HTML tag, attribute or CSS property');
    return true;
  }
  return {key:webDocs, service:{describe,show}, hover, complete, F1:show};
}
