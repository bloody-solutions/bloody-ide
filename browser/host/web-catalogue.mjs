// Build the editor's offline reference from the same pinned Blood sources
// used by the local compiler, including the original source lines for F12.
import { source, sources } from './web-kit.mjs';
import { gzipSync } from 'node:zlib';

const packed = (s) => gzipSync(s, { level: 9 }).toString('base64');
const clean = (s) => s.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/,? \)/g, ')').trim();

function* units() {
  for (const file of sources) {
    if (!file.startsWith('pkg/web/')) continue;
    if (!file.endsWith('.blood') || /(?:^|[/\\])(?:package|test_bridge|\w+_tests)\.blood$/.test(file))
      continue;
    const text = source(file);
    const ns = text.match(/^namespace ([\w.]+)/m)?.[1];
    if (!ns || ns.startsWith('web.internal')) continue;
    yield { path: file, source: text, ns };
  }
}

export function webSources() {
  return Object.fromEntries([...units()].map((u) => [u.path, packed(u.source)]));
}

// Short explanations for common public declarations without /// comments.
const descriptions = {
  'web.View': 'A typed HTML builder. Use the same draw function for server rendering and live updates.',
  'web.App': 'Connects state, messages and optional props to init, draw and event handlers.',
  'web.App.from': 'Builds an app from its name, initialiser, renderer and message handler.',
  'web.App.new': 'Builds an app with default state and no props.',
  'web.App.with': 'Supplies the props passed to the initialiser on mount.',
  'web.App.on_mount': 'Runs a handler once the app mounts, with access to the browser environment and commands.',
  'web.App.migrate': 'Converts an earlier snapshot to the new state version during hot reload.',
  'web.View.el': 'Renders an HTML element by tag name and calls the body to populate its children.',
  'web.View.leaf': 'Renders an element with no child nodes.',
  'web.View.text': 'Writes escaped text inside the current element.',
  'web.View.html': 'Inserts trusted HTML. Use `text` for user input.',
  'web.View.button': 'Renders a keyed button and sends `msg` on click. Optional settings include class, label and disabled.',
  'web.View.checkbox': 'Binds a checkbox to a boolean and maps changes to messages.',
  'web.View.field': 'Renders a text field or text area and maps input to messages.',
  'web.View.each': 'Renders one child per item with a stable key.',
  'web.View.link': 'Renders a link with the supplied destination and child content.',
  'web.View.submit': 'Adds a submit button to the current form.',
  'web.View.on_click': 'Sends a message when the current element is clicked.',
  'web.View.attr': 'Sets a named HTML attribute on the current element.',
  'web.View.class': 'Adds a class to the current element.',
  'web.View.tap': 'Attaches a declarative action such as a tab switch or copy button. No WASM is required.',
  'web.View.spring': 'Returns a numeric value animated towards a target, identified by a stable key.',
  'web.Cmds.fetch': 'Starts an HTTP request. Use the returned ID with `Subs.response` or `Cmds.abort`.',
  'web.Cmds.send': 'Queues a message for the next update.',
  'web.Cmds.focus': 'Moves focus to an element by its stable ID.',
  'web.Cmds.navigate': 'Requests navigation to a URL, optionally replacing the current history entry.',
  'web.Cmds.abort': 'Cancels an in-flight request by ID.',
  'web.Cmds.skip_draw': 'Skips the next draw when the update leaves visible state unchanged.',
  'web.Head': 'Document metadata, including the title, viewport, stylesheets, icons and social previews.',
  'web.MountOptions': 'Controls the wrapper, WASM URL, boot policy and build ID of a mounted island.',
  'web.Boot': 'Chooses when an island hydrates. Use Visible for off-screen content or Interact for first input.',
  'web.build.Site': 'Builds static pages, hashed assets, a sitemap and the runtime files each page needs.',
  'web.build.Site.new': 'Creates a static site builder for the specified output directory.',
  'web.build.Site.add_page': 'Renders and registers a page at a route. The builder determines the runtime tier automatically.',
  'web.build.Site.build': 'Writes the registered pages and assets to disk and returns the build report.',
  'web.slots.Template': 'A reusable static HTML tree with indexed slots for direct DOM updates.',
  'web.slots.Template.Builder.new': 'Starts a template with a unique numeric ID. Use open, text and close before finish.',
};
for (const tag of 'div span p h1 h2 h3 header main section aside footer nav ul li pre code label'.split(' '))
  descriptions['web.View.' + tag] = 'Renders a `<' + tag + '>` element. Supply named attributes and a block for its children.';

function docs(lines, line) {
  const pieces = [];
  for (let i = line - 1; i >= 0; i--) {
    const s = lines[i].trim();
    if (s.startsWith('///')) pieces.unshift(s.slice(3).trim());
    else if (!s.startsWith('@')) break;
  }
  return pieces.join(' ').trim();
}

// In the pinned packages each public declaration starts at column zero.
// Use the outer parameter list, ignoring callback types, default values
// with braces and commas inside generic type arguments.
function fnParts(header) {
  const start = header.indexOf('(');
  const params = [];
  let depth = 0, from = start + 1;
  for (let i = from; i < header.length; i++) {
    const c = header[i];
    if (!depth && (c === ',' || c === ')')) {
      const arg = header.slice(from, i).trim();
      if (arg) params.push(arg);
      from = i + 1;
      if (c === ')') {
        const tail = header.slice(from);
        const returns = tail.match(/^\s*->\s*(.+?)(?=\s+(?:needs|fails|from)\b|\s*\{|$)/)?.[1];
        const suffix = tail.match(/^(?:\b(?:needs|fails|from)\s*\{[^}]*\}|[^{}])*/)[0];
        return { params, returns, signature: clean(header.slice(0, from) + suffix) };
      }
    } else if ('(<[{'.includes(c)) depth++;
    else if (')>]}'.includes(c) && header[i - 1] !== '-') depth--;
  }
  throw Error('Incomplete blood-web declaration: ' + header);
}

export function webCatalogue() {
  const rows = new Map();
  for (const { path, ns, source } of units()) {
    const lines = source.split(/\r?\n/);
    function add(name, kind, i, signature, extra = {}) {
      const description = docs(lines, i) || descriptions[name];
      rows.set(name, { name, kind, signature, path, line: i + 1, description, ...extra });
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const decl = line.match(/^pub (?:shareable )?(\w+) ([\w.]+)/);
      if (!decl) continue;
      const [, kind, id] = decl;
      const name = id.startsWith('web.') ? id : ns + '.' + id;
      if (name.startsWith('web.internal.')) continue;
      if (kind === 'fn') {
        let header = line;
        if (header.endsWith('(')) {
          // A multiline function in these sources ends its parameter list
          // with a closing parenthesis at column zero.
          let j = i + 1;
          while (j < lines.length && !lines[j].startsWith(')')) header += ' ' + lines[j++].trim();
          header += ' ' + lines[j];
        } else if (line.endsWith(')') && /^\s+(?:needs|fails)\s*\{/.test(lines[i + 1])) {
          for (let j = i + 1; j < lines.length && !lines[j].startsWith('{'); j++)
            header += ' ' + lines[j].trim();
        }
        const { params, returns, signature } = fnParts(header.slice(4));
        const owner = id.slice(0, id.lastIndexOf('.'));
        const method = id.includes('.') && !id.startsWith('web.');
        const receiver = method && params[0]?.match(/:\s*(?:view )?([\w.]+)/)?.[1] === owner;
        const args = params.filter((p) => !p.includes(' = ')).map((p) => p.match(/(\w+)\s*:/)?.[1]);
        const options = params.find((p) => p.includes(' = '))?.match(/:\s*(\w+(?:Options|Attrs)|Attrs|Listen)\b/)?.[1];
        add(name, method ? 'method' : 'function', i, signature.replace('fn ' + id, 'fn ' + name), {
          returns, args, receiver: receiver ? ns + '.' + owner : undefined,
          options: options && ns + '.' + options,
        });
        continue;
      }
      const signature = line.slice(4).replace(id, name);
      if (kind === 'const') {
        add(name, 'constant', i, signature);
        continue;
      }
      add(name, kind, i, signature.split(' {')[0]);
      const inline = line.match(/\{(.+)\}/);
      if (kind === 'enum' && inline) {
        for (const variant of inline[1].split(',').map((s) => s.trim()))
          add(name + '.' + variant, 'variant', i, name + '.' + variant, { type: name });
      }
      if (line.endsWith('}')) continue;
      for (let j = i + 1; j < lines.length && !lines[j].startsWith('}'); j++) {
        const value = lines[j].trim().replace(/[,;]$/, '');
        const field = value.match(/^pub (\w+): (.+)/);
        if (kind === 'struct' && field)
          add(name + '.' + field[1], 'property', j, name + '.' + value.slice(4), {
            type: field[2].split(' = ')[0], receiver: name,
          });
        const variant = value.match(/^([A-Z]\w*)\b/);
        if (kind === 'enum' && variant)
          add(name + '.' + variant[1], 'variant', j, name + '.' + value, { type: name });
        const fn = value.match(/^fn (\w+)\(/);
        if ((kind === 'service' || kind === 'trait') && fn)
          add(name + '.' + fn[1], 'method', j, value.replace('fn ', 'fn ' + name + '.'));
      }
    }
  }
  // Internal implementation types have public helpers but no public type.
  const entries = [...rows.values()].filter((row) =>
    row.kind !== 'method' || rows.has(row.name.slice(0, row.name.lastIndexOf('.'))));
  // Keep the receiver's full type when traversing e.g. web.worker.Request
  // vs web.Request, or web.slots.Template.Builder vs a local Builder.
  for (const row of entries) {
    const type = row.returns || row.type;
    if (!type) continue;
    const base = type.match(/^(?:view )?([\w.]+)/)?.[1];
    if (!base) continue;
    let ns = row.name.slice(0, row.name.lastIndexOf('.'));
    while (ns) {
      if (['struct', 'enum', 'trait', 'service'].includes(rows.get(ns + '.' + base)?.kind)) {
        row.resolved = ns + '.' + type.replace(/^view /, '');
        break;
      }
      ns = ns.includes('.') ? ns.slice(0, ns.lastIndexOf('.')) : '';
    }
  }
  return packed(JSON.stringify(entries));
}
