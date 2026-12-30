import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';

const bytes = fs.readFileSync(new URL('./blood-web/workspace.zip', import.meta.url));
if (createHash('sha256').update(bytes).digest('hex') !==
    '024eb61a8b911d560a6085c679893fa4424a59e69c721aa74f4e01720de5b498')
  throw Error('Unexpected blood-web workspace. See web-tools/prepare.py.');

const workspace = unzipSync(bytes, {filter: ({name}) =>
  /^(pkg\/web\/|examples\/|js\/|LICENSE|BLOOD-|UNICODE-)/.test(name)});
export const source = (name) => strFromU8(workspace[name]);
export const sources = Object.keys(workspace).sort();

// Use upstream scheduling without its automatic fetch. Preview frames use
// in-memory bytes, and offline sites need a file: fallback.
export const adapters = {
  name: 'blood-web',
  setup(build) {
    build.onResolve({filter: /^bw:/}, (args) => ({path: args.path.slice(3), namespace: 'bw'}));
    build.onLoad({filter: /.*/, namespace: 'bw'}, ({path}) => {
      if (path === 'schedule') {
        const js = source('js/blood-boot.js');
        return {contents: js.slice(js.indexOf('export function scheduleBoot'), js.indexOf('export async function bootAll'))};
      }
      return {contents: source('js/blood-' + path + '.min.js')};
    });
  },
};

export function examples() {
  const result = {};
  for (const path of sources.filter((f) => f.startsWith('examples/')))
    result[path] = source(path).replace('web.host.dispatch_bare(', 'web.host.dispatch(');
  return result;
}
