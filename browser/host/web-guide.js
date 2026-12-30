import { unpack } from './wasm.js';
import { draw } from './blood-ui/bridge.js';
import { codeFields } from './blood-ui/code.js';

let index;
const normalise = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim();

export function showWebGuide({ dialog, open, local }) {
  dialog('Web documentation', WEB_GUIDE, 'web-guide');
  const root = document.getElementById('web-reference');
  const find = (selector) => root.querySelector(selector);
  find('#guide-mode').textContent = local ? 'Local editor' : 'Browser edition';
  const input = find('input'), list = find('nav'), article = find('article');
  const api = find('#guide-api'), empty = find('#guide-empty');
  const sections = [...article.querySelectorAll('section')];
  const guides = sections.slice(0, -2).map((section) => ({
    name: section.querySelector('h3').textContent,
    text: normalise(section.textContent), section,
  }));
  index ??= JSON.parse(new TextDecoder().decode(unpack(WEB_CATALOGUE)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((item) => ({
      name: item.name, item,
      text: normalise(item.signature + ' ' + (item.description || '')),
    }));
  const items = guides.concat(index);
  const status = find('[role=status]');
  let buttons, current;
  function select(button) {
    if (current) {
      current.removeAttribute('aria-current');
      current.tabIndex = -1;
    }
    current = button;
    if (current) {
      current.setAttribute('aria-current', 'true');
      current.tabIndex = 0;
    }
    const { section, item } = button?.entry || {};
    const active = section || (item ? api : empty);
    for (const section of sections) section.hidden = section !== active;
    article.scrollTop = 0;
    if (!item) return;
    api.querySelector('h3').textContent = item.name;
    const kind = api.querySelector('.doc-kind');
    kind.className = 'doc-kind ' + item.kind;
    kind.textContent = item.kind;
    api.querySelector('pre').innerHTML = draw('guideSignature', codeFields(item.signature));
    api.querySelector('p').innerHTML = draw('guideDescription', item.description);
    const source = find('#guide-source');
    source.textContent = item.path + ' · ' + item.line;
    source.onclick = () => open({ ...item, name: item.name.split('.').pop(), library: true, web: true });
  }
  function search(query) {
    if (input.value !== query) input.value = query;
    const q = normalise(query);
    const words = q.split(' ');
    const priority = (e) => {
      const name = e.name.toLowerCase();
      if (name === q || name === 'web.' + q) return 0;
      if (name.endsWith('.' + q)) return 1;
      if (name.includes(q)) return 2;
      if (words.every((w) => name.includes(w) || e.text.includes(w))) return 3;
      return 4;
    };
    const results = !q ? items : items.map((entry) => ({ entry, rank: priority(entry) }))
      .filter((e) => e.rank < 4).sort((a, b) => a.rank - b.rank).map((e) => e.entry);
    status.textContent = q ? results.length + (results.length === 1 ? ' result' : ' results') : index.length + ' APIs';
    const nodes = document.createDocumentFragment();
    buttons = results.map((entry, i) => {
      if (!q && (i === 0 || i === guides.length)) {
        const label = document.createElement('h4');
        label.textContent = i === 0 ? 'Guides' : 'API reference';
        nodes.append(label);
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      if (entry.section) button.className = 'guide-topic';
      button.textContent = button.title = entry.name;
      button.entry = entry;
      nodes.append(button);
      return button;
    });
    list.replaceChildren(nodes);
    list.scrollTop = 0;
    select(buttons[0]);
  }
  input.oninput = () => search(input.value);
  list.onclick = (event) => {
    const button = event.target.closest('button');
    if (button) select(button);
  };
  article.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button || button.id === 'guide-source') return;
    if (button.dataset.topic) {
      search('');
      select(buttons[Number(button.dataset.topic)]);
      current.scrollIntoView({ block: 'nearest' });
      article.focus();
    } else {
      search(button.dataset.api ?? button.dataset.search);
      input.focus();
      input.select();
    }
  };
  root.onkeydown = (event) => {
    if (event.target !== input && !list.contains(event.target)) return;
    if (!current) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      article.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const next = buttons[buttons.indexOf(current) + delta];
    if (next) {
      select(next);
      next.scrollIntoView({ block: 'nearest' });
      if (event.target !== input) next.focus();
    }
  };
  search('');
  input.focus();
}
