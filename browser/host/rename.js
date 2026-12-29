import { context, sourceIndex } from './symbols.js';
import { applicationSource, isSource } from './source-path.js';
import { declaredEntry } from './diagnostics.js';
import { parse, records } from './wasm.js';

const local = (item) => item.typeParameter || item.kind === 'parameter' || item.kind === 'variable';
function matches(item, target) {
  if (!item) return false;
  return target.file
    ? item.file === target.file && item.pos === target.pos
    : item.path === target.path && item.qualified === target.qualified;
}

// Shared by Find usages and Rename. The text search only supplies candidates.
// Resolve each occurrence in its own scope, including interpolation holes.
export function occurrence(file, files, from, target, analysis) {
  if (file.text.length > 1500000 || !isSource(file.path) || (local(target) && file !== target.file))
    return;
  const hit = context(file, files, file.text, null, from, analysis).at(from, false);
  if (!hit || hit.from !== from || hit.to !== from + target.name.length) return;
  if (matches(hit.shorthand, target)) return { from, to: hit.to, suffix: ': ' + target.name };
  if (matches(hit.item, target))
    return { from, to: hit.to, prefix: hit.shorthand ? target.name + ': ' : '' };
}

function collect(files, target, analysis) {
  const ranges = new Map();
  const word = new RegExp('\\b' + target.name + '\\b', 'g');
  for (const file of local(target) ? [target.file] : files) {
    if (!isSource(file.path) || !file.text.includes(target.name)) continue;
    if (file.text.length > 1500000) throw Error('File too large to check for usages in ' + file.path);
    const hits = [];
    for (const match of file.text.matchAll(word)) {
      const hit = occurrence(file, files, match.index, target, analysis);
      if (hit) hits.push(hit);
    }
    if (hits.length) ranges.set(file, hits);
  }
  // An entry point in the root manifest is a reference, unlike ordinary strings.
  if (target.kind === 'function' && applicationSource(target.file.path)) {
    const entry = declaredEntry(files);
    const ns = sourceIndex(target.file, target.file.text).namespace;
    if (entry?.target === [ns, target.name].filter(Boolean).join('.')) {
      const manifest = files.find((f) => f.path === 'package.blood');
      ranges.set(manifest, [{ from: entry.to - target.name.length, to: entry.to }]);
    }
  }
  return ranges;
}

function conflict(files, target, name) {
  const home = sourceIndex(target.file, target.file.text, null, true);
  if (local(target)) {
    return home.locals.find(
      (x) => x.name === name && x.pos !== target.pos && x.pos <= target.to && target.pos <= x.to,
    );
  }
  for (const file of files) {
    if (!isSource(file.path) || !file.text.includes(name)) continue;
    const index = sourceIndex(file, file.text);
    if (home.namespace !== index.namespace) continue;
    const items = target.owner ? index.members : index.globals;
    const found = items.find(
      (x) =>
        x.name === name &&
        x.owner === target.owner &&
        !matches(x, target) &&
        (file === target.file || (!target.private && !x.private)),
    );
    if (found) return found;
  }
}

// Work against a snapshot, never the capped or filtered search panel results.
// Re-index the proposed edits before committing. A previous use must still
// resolve to our declaration, and no existing name may become captured by it.
export function planSymbolRename(files, target, analysis) {
  if (
    !target?.file ||
    target.library ||
    !files.includes(target.file) ||
    !isSource(target.file.path) ||
    !/^[A-Za-z_]\w*$/.test(target.name) ||
    target.name === '_'
  )
    throw Error('Choose a project symbol to rename.');
  const snapshot = files.map((file) => ({ file, text: file.text, path: file.path }));
  const ranges = collect(files, target, analysis);
  if (
    !ranges.get(target.file)?.some((r) => r.from === target.pos) ||
    (!local(target) && conflict(files, target, target.name))
  )
    throw Error('Cannot identify a unique declaration for ' + target.name + '.');
  function prepare(name) {
    if (
      files.length !== snapshot.length ||
      snapshot.some(
        ({ file, text, path }, i) => files[i] !== file || file.text !== text || file.path !== path,
      )
    )
      throw Error('The project changed. Start the rename again.');
    if (!/^[A-Za-z_]\w{0,127}$/.test(name) || name === '_')
      throw Error(
        'Use a Blood identifier of up to 128 letters, digits or underscores, starting with a letter or underscore.',
      );
    if (name === target.name) return;
    if (
      name === 'std' ||
      /^(?:[iuf](?:8|16|32|64|128)|bool|str)$/.test(name) ||
      (parse('fn ' + name + '() {}', false)?.length ?? records(name)[0] === 1)
    )
      throw Error('Choose a name other than the reserved word ' + name + '.');
    const duplicate = conflict(files, target, name);
    if (duplicate)
      throw Error(
        name + ' is already declared in ' + duplicate.path + ' on line ' + duplicate.line + '.',
      );

    const changes = new Map(),
      expected = new Map();
    const next = { ...target, name };
    const proposed = files.map((file) => {
      const hits = ranges.get(file);
      if (!hits) return file;
      const copy = { path: file.path, text: '' };
      const edits = [],
        starts = [];
      let cursor = 0;
      for (const { from, to, prefix = '', suffix = '' } of hits) {
        const insert = prefix + name + suffix;
        copy.text += file.text.slice(cursor, from);
        starts.push(copy.text.length + prefix.length);
        if (file === target.file && from === target.pos) {
          next.file = copy;
          next.pos = starts.at(-1);
        }
        edits.push({ from, to, insert });
        copy.text += insert;
        cursor = to;
      }
      copy.text += file.text.slice(cursor);
      expected.set(copy, starts);
      changes.set(file, edits);
      return copy;
    });
    const actual = collect(proposed, next, analysis);
    for (const file of proposed) {
      const starts = expected.get(file) || [],
        hits = actual.get(file) || [];
      if (starts.length !== hits.length || hits.some((h, i) => h.from !== starts[i]))
        throw Error(name + ' would change which declaration a reference uses in ' + file.path + '.');
    }
    return changes;
  }
  let warning = '';
  if (target.kind === 'function' && target.name === 'main' && applicationSource(target.file.path)) {
    if (!declaredEntry(files))
      warning =
        'Run looks for main when package.blood has no entry. Set an entry point before running again.';
    else if (
      ranges.has(files.find((f) => f.path === 'package.blood')) &&
      /\bneeds\s*\{/.test(target.signature)
    )
      warning =
        'Blood requires the entry point to be named main when it declares needs. Renaming it will stop this project from running.';
  }
  return { ranges, prepare, warning };
}
