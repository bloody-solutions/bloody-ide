export const isBlood = (path) => /\.blood$/i.test(path);
export const isManifest = (path) => /(^|\/)(package|workspace)\.blood$/i.test(path);
export const isSource = (path) => isBlood(path) && !isManifest(path);

// Only application units participate in entry point lookup and WASM compilation.
export function applicationSource(path) {
  return isSource(path) && !/(_tests|_spec)\.blood$|(^|\/)tests\//i.test(path);
}
