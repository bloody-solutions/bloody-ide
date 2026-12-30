// Offline language services share the same parse tree as the editor.
import { snippet } from './blood-editor/popups.js';
import { draw } from './blood-ui/bridge.js';
import { syntaxTree, parsers, localOptions } from './blood-editor/web-syntax.js';
import { configName, settings } from './web-local.js';
import { configDocs, configOptions } from './web-config.js';

export const webDocs = Symbol('webDocs');
// A mouse position is a caret boundary. Prefer a name over the preceding
// bracket, whitespace or colon, while keeping the final caret on the name.
function helpToken(state, pos) {
  const tree = syntaxTree(state);
  const left = tree.resolveInner(pos, -1);
  if (left.to === pos && left.name.endsWith('Name')) return left;
  const right = tree.resolveInner(pos, 1);
  return right.from === pos && right.name.endsWith('Name') ? right : left;
}

// Only output returned by the blood-web renderer is interpreted as HTML.
function renderCard(html) {
  if (!html) return;
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.firstElementChild;
}
function card(...args) { return renderCard(draw('webCard', ...args)); }

function attribute(doc, n) {
  const name = n.parent.getChild('AttributeName');
  if (!name) return {};
  const quote = n.name === 'AttributeValue';
  const from = n.from + Number(quote);
  const closed = quote && n.to > from && doc[n.to - 1] === doc[n.from];
  return { name: doc.slice(name.from, name.to).toLowerCase(), from, to: n.to - Number(closed) };
}

// Keep completion inside the corresponding stylesheet or attribute.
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

// Adapt Lezer's existing tree to the Blood web service. All offsets are
// editor offsets, including CSS in a style attribute and nested documents.
function ancestor(node, name) {
  while (node && node.name !== name) node = node.parent;
  return node;
}

function markup(state, pos, token, area, info) {
  const name = node => node ? state.sliceDoc(node.from, node.to) : '';
  let parent = ancestor(token, 'Element');
  const tags = [];
  for (let cursor = parent; cursor; cursor = ancestor(cursor.parent, 'Element')) {
    const tag = name(cursor.firstChild?.getChild('TagName'));
    if (tag) tags.push(tag);
  }
  let lang = 'HTML';
  for (let i = 0; i < tags.length; i++) {
    if (tags[i].toLowerCase() === 'svg') { lang = 'SVG'; break; }
    if (i > 0 && tags[i].toLowerCase() === 'foreignobject') break;
  }
  const tag = tags[0] || '';
  const attr = area.attr;
  let kind, used = '';
  if (attr) kind = 'value';
  else if (info) {
    if (token.name === 'TagName') kind = 'tag';
    else if (token.name === 'AttributeName') kind = 'attribute';
    else return;
  } else {
    const left = state.sliceDoc(Math.max(0, pos - 512), pos);
    if (/<\/[\w:-]*$/.test(left)) {
      kind = 'close';
      used = tags.join('\n');
    } else if (/<[\w:-]*$/.test(left)) kind = 'tag';
    else {
      const open = ancestor(token, 'OpenTag') || ancestor(token, 'SelfClosingTag');
      if (!open || (pos === open.to && left.endsWith('>'))) return;
      kind = 'attribute';
      used = '\n' + open.getChildren('Attribute').filter(a => pos < a.from || a.to < pos)
        .map(a => name(a.getChild('AttributeName'))).join('\n') + '\n';
    }
  }
  return {lang, kind, tag, used, key:attr?.name};
}

function cssContext(state, pos, token, area, info) {
  const left = state.sliceDoc(Math.max(area.from, pos - 512), pos);
  const declaration = ancestor(token, 'Declaration');
  const prop = declaration?.getChild('PropertyName');
  const colon = declaration?.getChild(':');
  let kind = 'tag', key = '', unit = false;
  if (token.name === 'PseudoClassName' || token.name === 'PseudoElementName' ||
      !info && !area.inline && !ancestor(token,'Block') && /:[\w-]*$/.test(left)) kind = 'selector';
  else if (token.name === 'AtKeyword' || /@[\w-]*$/.test(left)) kind = 'rule';
  else if (prop && colon?.to <= pos) {
    kind = 'value';
    key = state.sliceDoc(prop.from,prop.to);
  } else if (area.inline || ancestor(token, 'Block') || token.name === 'PropertyName') {
    // When the tag or quote is unfinished there may be no nested CSS tree.
    const raw = left.match(/(?:^|[;{])\s*([\w-]+)\s*:[^;{}]*$/);
    if (raw) { kind = 'value'; key = raw[1]; }
    else kind = 'property';
  }
  if (kind === 'value' && /(?:^|[\s:(,])-?\d*\.?\d+[a-z%]*$/i.test(left)) unit = true;
  return {lang:'CSS', kind, key, unit};
}

function webQuery(state, pos, token, area, info) {
  const q = area.css ? cssContext(state,pos,token,area,info) : markup(state,pos,token,area,info);
  if (!q) return;
  const left = state.sliceDoc(Math.max(area.attr?.from ?? area.from, pos - 512),pos);
  const right = state.sliceDoc(pos,Math.min(area.attr?.to ?? area.to, pos + 512));
  const pattern = q.kind === 'selector' ? /::?[\w-]*$/ : q.kind === 'rule' ? /@[\w-]*$/ :
    q.unit ? /[a-z%]*$/i : /[\w-]*$/;
  const from = pos - (left.match(pattern)?.[0].length || 0);
  const to = pos + right.match(q.unit ? /^[a-z%]*/i : /^[\w-]*/)[0].length;
  const next = q.unit ? 'unit' : right.slice(to-pos).trimStart()[0];
  return {from, to, next, ...q};
}

function query(q, word, info) {
  return draw('webAssist',info,q.lang,q.kind,q.tag,q.key,word,q.next,q.used);
}

function webOptions(state,pos,area) {
  const q = webQuery(state,pos,syntaxTree(state).resolveInner(pos,-1),area,false);
  if (!q) return null;
  const {from,to} = q;
  const options = JSON.parse(query(q,state.sliceDoc(from,pos),false)).map(item => {
    const {label, kind, insert, origin, boost, trigger} = item;
    return {
      label, detail:origin === 'blood-web' ? origin : kind, type:kind === 'attribute' ? 'property' : kind,
      boost, trigger, apply:insert.includes('#{') ? snippet(insert) : insert,
      info: () => renderCard(query(q,label,true)),
    };
  });
  return options.length ? {from, to, options} : null;
}

export function webHelp(file, host, language) {
  if (language === 'JavaScript' || (language === 'JSON' && file.path !== configName))
    return { complete: localOptions };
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
    return webOptions(state,pos,area);
  }
  function describe(state, pos) {
    if (state.doc.length > 1500000) return;
    if (language === 'JSON') return configDocs(state, pos, card);
    const area = region(state, pos, language === 'HTML');
    const token = helpToken(state, pos);
    if (token.name === 'Comment') return;
    if (token.name === 'VariableName') {
      const symbol = state.sliceDoc(token.from, token.to);
      for (const source of host.files()) {
        const match = collect(source).find((d) => d.kind === 'variable' && d.name === symbol);
        if (match) return { from: token.from, to: token.to,
          render: () => card(symbol, 'variable', match.detail, source.path) };
      }
    }
    const q = webQuery(state,pos,token,area,true);
    if (!q || q.from >= q.to) return;
    const html = query(q,state.sliceDoc(q.from,q.to),true);
    if (html) return {from:q.from,to:q.to,render:() => renderCard(html)};
  }

  function hover(view, pos) {
    const hit = describe(view.state,pos);
    if (hit) return {pos:hit.from, to:hit.to, create: () => ({dom: hit.render()})};
  }
  function show(view,pos = view.state.selection.main.head) {
    if (!view.showHover(pos)) host.toast(language === 'JSON' ? 'Place the cursor on a build setting' :
      'Place the cursor on an HTML tag, attribute or CSS property');
    return true;
  }
  return {key:webDocs, service:{describe,show}, hover, complete, F1:show};
}
