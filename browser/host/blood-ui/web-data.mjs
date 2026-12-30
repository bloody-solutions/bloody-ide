// Extract data only. The generated index and UTF-8 records live in the
// Blood module. No VS Code parsers, language servers or data in the host.
import { writeFileSync } from 'node:fs';
import { getDefaultHTMLDataProvider } from 'vscode-html-languageservice';
import { getDefaultCSSDataProvider } from 'vscode-css-languageservice';
import facts from 'vscode-css-languageservice/lib/umd/languageFacts/facts.js';

const html = getDefaultHTMLDataProvider();
const css = getDefaultCSSDataProvider();
const groups = new Map();

function clean(value) {
  return String(value?.value ?? value ?? '').replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1')
    .replaceAll('**', '').replace(/[\r\n\t]+/g, ' ').trim();
}

function add(group, item) {
  if (!groups.has(group)) groups.set(group, new Map());
  const mdn = item.references?.find(ref => ref.url.startsWith('https://developer.mozilla.org/'));
  const description = clean(item.description);
  const flags = item.valueSet === 'v' ? 'b' : item.status?.deprecated || item.status === 'obsolete' ? 'd' : '';
  const row = [item.name, flags, description, clean(item.syntax), mdn?.url];
  groups.get(group).set(item.name, row.map(clean).join('\t') + '\n');
}

function attributes(tag, attrs) {
  for (const attr of attrs) {
    add('attr:' + tag, attr);
    if (attr.valueSet === 'v') continue;
    for (const value of html.provideValues(tag, attr.name)) add('value:' + tag + ':' + attr.name, value);
  }
}

for (const tag of html.provideTags()) {
  add('tags', tag);
  attributes(tag.name, tag.attributes || []);
}
attributes('*', html.provideAttributes('*'));
for (const prop of css.provideProperties()) {
  add('properties', prop);
  if (prop.restrictions?.length) groups.set('groups:' + prop.name, new Map([['', prop.restrictions.join(' ')]]));
  for (const value of prop.values || []) add('css:' + prop.name, value);
}
for (const rule of css.provideAtDirectives()) add('rules', rule);
for (const selector of [...css.providePseudoClasses(), ...css.providePseudoElements()]) add('pseudos', selector);
for (const [group, table] of Object.entries({
  global: { ...facts.cssWideKeywords, ...facts.cssWideFunctions },
  color: { ...facts.colors, ...facts.colorKeywords },
  position: facts.positionKeywords, repeat: facts.repeatStyleKeywords, box: facts.boxKeywords,
  'line-style': facts.lineStyleKeywords, 'line-width': facts.lineWidthKeywords,
  'geometry-box': facts.geometryBoxKeywords, image: facts.imageFunctions,
  'timing-function': facts.transitionTimingFunctions, shape: facts.basicShapeFunctions
})) {
  if (Array.isArray(table)) for (const name of table) add('extra:' + group, {name});
  else for (const [name, description] of Object.entries(table)) add('extra:' + group, {name, description});
}
for (const {label, desc} of facts.colorFunctions) {
  if (!label.includes(' ')) add('extra:color', {name: label + '()', description: desc});
}
for (const [dimension, units] of Object.entries(facts.units))
  for (const name of units) add('units:' + dimension, {name, description: dimension + ' unit'});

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

for (const attr of bindings) {
  add('bindings', attr);
  for (const v of attr.values || []) add('bw:' + attr.name, v);
}
for (const [name, description] of Object.entries(fallback)) add('fallback', {name, description});

// Only the group index is searched for each query. Hover fetches the
// matching row on demand, leaving all other descriptions in linear memory.
const data = [], index = [''];
let offset = 0;
for (const [group, rows] of groups) {
  const block = [...rows.values()].join('');
  const end = offset + Buffer.byteLength(block);
  index.push([group,offset,end].join('\t'));
  offset = end;
  data.push(block);
}
const quoted = text => JSON.stringify(text).replaceAll('$', () => '$$');
writeFileSync(process.argv[2], 'namespace chrome\npriv const WEB_INDEX: str = ' +
  quoted(index.join('\n') + '\n') + '\npriv const WEB_DATA: str = ' + quoted(data.join('')) + '\n');
