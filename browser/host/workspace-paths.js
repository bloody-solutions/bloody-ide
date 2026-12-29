// Workspace paths are project-relative and use forward slashes on every OS.
export function valid(p) {
  return (
    typeof p === 'string' &&
    p.length <= 250 &&
    !p
      .split('/')
      .some(
        (s) =>
          !s ||
          s === '.' ||
          s === '..' ||
          s === '__proto__' ||
          s === 'constructor' ||
          /[\x00-\x1f<>:"\\|?*]/.test(s),
      )
  );
}

// Include implicit parents, even when the only child is an empty folder.
export function directories(files, folders) {
  const result = new Set();
  function add(path) {
    while (path && !result.has(path)) {
      result.add(path);
      path = path.substring(0, path.lastIndexOf('/'));
    }
  }
  for (const dir of folders) add(dir);
  for (const { path } of files) add(path.substring(0, path.lastIndexOf('/')));
  return result;
}

export function validatePath(path, files, folders, except = null) {
  if (!valid(path)) return 'Enter a valid project-relative path of up to 250 characters.';
  const taken = (other) => other === path || other.startsWith(path + '/');
  for (const file of files)
    if (file !== except && (taken(file.path) || path.startsWith(file.path + '/')))
      return 'That path is in use';
  for (const folder of folders) if (taken(folder)) return 'That path is in use';
  return '';
}

export function remap(path, from, to) {
  return path === from || path.startsWith(from + '/') ? to + path.slice(from.length) : path;
}

// Validate the entire move before changing any open buffers or tab paths.
// A free destination rules out collisions anywhere below that prefix.
export function planRename(from, to, files, folders) {
  if (!valid(from) || !directories(files, folders).has(from))
    return { error: 'Select an existing folder.' };
  const paths = new Map();
  if (from === to) return { paths, folders: new Set(folders) };
  const error = validatePath(to, files, folders);
  if (error) return { error };
  if (to.startsWith(from + '/')) return { error: 'A folder cannot be moved inside itself.' };
  const moved = new Set();
  const invalid = 'A nested path would be invalid or longer than 250 characters.';
  for (const folder of folders) {
    const next = remap(folder, from, to);
    if (next !== folder && !valid(next)) return { error: invalid };
    moved.add(next);
  }
  for (const file of files) {
    const next = remap(file.path, from, to);
    if (next === file.path) continue;
    if (!valid(next)) return { error: invalid };
    paths.set(file, next);
  }
  return { paths, folders: moved };
}
