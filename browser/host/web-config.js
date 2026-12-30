// Use the editor's error-tolerant syntax tree while the JSON is incomplete.
import { syntaxTree } from './blood-editor/web-syntax.js';
import { snippet } from './blood-editor/popups.js';

const fields = {
  root: {
    targets: ['Build these WASM modules with the native compiler.', '[{ "path": "#{module}.wasm", "entry": "#{entry}" }]'],
    worker: ['Select a target path to export with the Worker adapter.', '"#{path}.wasm"'],
    site: ['Build and export a multi-page static site.', '{ "entry": "#{landing.main}", "dist": "#{target/landing-dist}" }'],
    server: ['Start a native HTTP server on the loopback interface.', '{ "entry": "#{todo.dev.main}" }'],
  },
  targets: {
    path: ['Project-relative WASM output path. Use this path in data-bw-src.', '"#{module}.wasm"'],
    entry: ['Qualified Blood export to compile into this module.', '"#{counter.bw_call}"'],
  },
  site: {
    entry: ['Blood function that generates the site.', '"#{landing.main}"'],
    dist: ['Directory to preview and include in the site ZIP.', '"#{target/landing-dist}"'],
  },
  server: {
    entry: ['Server or development supervisor entry point.', '"#{todo.dev.main}"'],
    port: ['Local TCP port from 1024 to 65535. Omit for an available port.', '#{8545}'],
  },
};

function context(state, pos) {
  const node = syntaxTree(state).resolveInner(pos, -1);
  const object = node.name === 'ObjectExpression' ? node : node.parent?.name === 'ObjectExpression'
    ? node.parent : node.parent?.parent?.name === 'ObjectExpression' ? node.parent.parent : null;
  if (!object) return;
  const key = (n) => n?.name === 'Property' && n.firstChild
    ? state.sliceDoc(n.firstChild.from, n.firstChild.to).replace(/^"|"$/g, '') : '';
  const owner = object.parent?.name === 'ArrayExpression' ? object.parent.parent : object.parent;
  const group = key(owner) || 'root';
  if (!Object.hasOwn(fields, group)) return;
  const prop = node.name === 'Property' ? node : node.parent?.name === 'Property' ? node.parent : null;
  const name = key(prop);
  const value = prop?.getChild(':')?.to <= pos;
  return { group, node, object, prop, key, name, value };
}

export function configDocs(state, pos, card) {
  const info = context(state, pos);
  if (!info?.prop || info.value || !Object.hasOwn(fields[info.group], info.name)) return;
  const { from, to } = info.prop.firstChild;
  return { from, to, render: () => card(info.name, 'property', fields[info.group][info.name][0], 'blood-web') };
}

function suggestions(group, name, files, doc) {
  const items = new Map();
  if (name === 'entry') {
    for (const file of files) {
      if (!file.path.endsWith('.blood')) continue;
      const ns = file.text.match(/^\s*namespace\s+([\w.]+)/m)?.[1];
      if (!ns) continue;
      const fn = group === 'targets' ? 'bw_call' : 'main';
      if (new RegExp('^\\s*(?:pub\\s+)?fn\\s+' + fn + '\\s*\\(', 'm').test(file.text))
        items.set(ns + '.' + fn, file.path);
    }
    const examples = group === 'targets' ? ['counter.bw_call', 'todo_mini.bw_call', 'todo.wasm.bw_call'] :
      group === 'server' ? ['todo.dev.main', 'todo.server.main'] : ['landing.main'];
    for (const name of examples) if (!items.has(name)) items.set(name, 'Bundled example');
  } else if (name === 'worker') {
    for (const match of doc.matchAll(/"path"\s*:\s*"([^"]+\.wasm)"/g)) items.set(match[1], 'Build target');
  } else if (name === 'path') {
    for (const file of files.filter((f) => f.path === 'index.html'))
      for (const match of file.text.matchAll(/\bdata-bw-src\s*=\s*['"](?:\.\/)?([^'"]+\.wasm)['"]/gi))
        items.set(match[1], file.path);
  } else if (name === 'dist') items.set('target/landing-dist', 'Landing example');
  return items;
}

export function configOptions(ctx, files, card) {
  const info = context(ctx.state, ctx.pos);
  if (!info) return null;
  const { group, name, object, node, prop, value, key } = info;
  const literal = node.name === 'String' || node.name === 'PropertyDefinition' || node.name === 'VariableName';
  const from = literal ? node.from : ctx.pos;
  const to = literal ? node.to : ctx.pos;
  // The replacement includes both quotes. Match only the typed prefix.
  const prefix = ctx.state.sliceDoc(from, ctx.pos).replace(/^"|"$/g, '').toLowerCase();
  function result(items) {
    const options = items.filter(({label}) => label.toLowerCase().startsWith(prefix));
    return options.length ? { from, to, options, filter: false } : null;
  }
  if (value) {
    if (!Object.hasOwn(fields[group], name)) return null;
    const items = suggestions(group, name, files, ctx.state.doc.toString());
    const options = [...items].map(([label, detail]) => ({label, detail, type: 'text', apply: JSON.stringify(label)}));
    return result(options);
  }
  if (!literal && !/[,{]\s*$/.test(ctx.state.sliceDoc(Math.max(0, ctx.pos - 80), ctx.pos))) return null;
  const used = new Set(object.getChildren('Property').filter((p) => p.from !== prop?.from).map(key));
  const options = [];
  for (const [label, [hint, sample]] of Object.entries(fields[group])) {
    if (used.has(label) || (label === 'server' && used.has('site')) || (label === 'site' && used.has('server'))) continue;
    const quoted = JSON.stringify(label);
    options.push({ label, type: 'property', detail: 'blood-web',
      info: () => card(label, 'property', hint, 'blood-web'),
      apply: prop?.getChild(':') ? quoted : snippet(quoted + ': ' + sample) });
  }
  return result(options);
}
