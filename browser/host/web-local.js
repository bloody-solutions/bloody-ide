import { strToU8, unzipSync, zipSync } from 'fflate';
import { unpack } from './wasm.js';
import { valid } from './workspace-paths.js';

export const configName = 'blood-web.json';
const tools = 'Bloide-Web.zip';
const token = typeof location !== 'undefined' && location.origin === 'http://127.0.0.1:' + location.port &&
  new URLSearchParams(location.hash.slice(1)).get('bloide-web');
export const local = !!token;
export const decode = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
export function encode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export function settings(files) {
  const config = files.find((f) => f.path === configName);
  if (!config) return { targets: [] };
  try {
    const obj = JSON.parse(config.text);
    const targets = obj.targets ?? [];
    if (!Array.isArray(targets) || targets.length > 32) throw Error('Expected up to 32 targets.');
    const paths = new Set();
    for (const { path, entry } of targets) {
      if (!valid(path) || !path.endsWith('.wasm') || paths.has(path) || !/^[\w.]+$/.test(entry || ''))
        throw Error('Each target needs a unique .wasm path and a Blood entry point.');
      paths.add(path);
    }
    for (const value of [obj.site, obj.server])
      if (value != null && !/^[\w.]+$/.test(value.entry || '')) throw Error('Set the native entry point.');
    if (obj.worker && !paths.has(obj.worker)) throw Error('The worker must name a build target.');
    return { targets, site: obj.site, server: obj.server, worker: obj.worker };
  } catch (e) {
    throw Error(configName + ' · ' + e.message);
  }
}

// Only the editor opened by the loopback launcher can reach this API.
// Serialise builds so cancelled or superseded edits cannot race a later one.
let queue = Promise.resolve();
async function request(path, data) {
  if (!local) throw Error('Open this project in Bloide Web Tools to use the native Blood compiler.');
  const res = await fetch('/' + path, {
    method: 'POST', redirect: 'error', mode: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Bloide-Web': token },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw Error('Local web tools returned HTTP ' + res.status + '. Reopen the launcher URL.');
  const reply = await res.json();
  if (!reply.ok) throw Error(reply.message);
  return reply;
}

export async function initialProject() {
  const { project } = await request('project', {});
  if (!project) return null;
  if (!Array.isArray(project.files) || !project.files.length ||
      project.files.some((f) => !valid(f.path) || typeof f.text !== 'string'))
    throw Error('Invalid project in the Web Tools ZIP.');
  return project;
}

function sources(files) {
  return files.map(({ path, text, binary }) => ({ path, text, binary }));
}

export async function downloadTools(current, download) {
  const url = location.protocol === 'file:' ?
    'https://natalie-o-perret.github.io/bloide/' + tools : tools;
  const snapshot = strToU8(JSON.stringify({ project: current.project, files: sources(current.files) }));
  const res = await fetch(url);
  if (!res.ok) throw Error('Cannot download the web tools. Open the guide for the direct link.');
  const contents = unzipSync(new Uint8Array(await res.arrayBuffer()));
  if (!contents['bloide_web.py']) throw Error('Invalid Web Tools archive.');
  contents['Bloide-project.json'] = snapshot;
  download(tools, zipSync(contents, {level: 0}), 'application/zip');
}

let generation = 0;
export function stopLocal() {
  generation++;
  if (local) return request('build', {mode: 'stop'}).catch(() => {});
}

export function command(files, mode, signal) {
  const { targets, site, server } = settings(files);
  const target = mode === 'serve' ? server : site;
  const payload = {
    mode, targets, entry: target?.entry, port: target?.port, dist: target?.dist,
    files: sources(files).filter((f) => !f.binary && !f.path.startsWith('target/')),
  };
  const id = generation;
  const run = queue.then(() => {
    signal?.throwIfAborted();
    if (id !== generation) throw Error('Stopped');
    return request('build', payload);
  });
  queue = run.catch(() => {});
  return run;
}

export const islandTargets = [
  { path: 'counter.wasm', entry: 'counter.bw_call' },
  { path: 'todo-mini.wasm', entry: 'todo_mini.bw_call' },
];

export async function compileIslands(files, names, signal) {
  const { targets } = settings(files);
  const modules = new Map();
  if (local && targets.length) {
    const reply = await command(files, 'build', signal);
    for (const [path, data] of Object.entries(reply.modules)) modules.set(path, decode(data));
  } else if (targets.length && !local) {
    const remaining = targets.filter(({path}) => {
      const file = files.find((f) => f.path === path && f.binary);
      if (file) modules.set(path, decode(file.binary));
      return !file;
    });
    // Precompiled examples are valid only for the exact shipped Blood sources.
    // Never let a stale build look like an edited project compiled successfully.
    const expected = Object.entries(WEB_EXAMPLES).filter(([p]) =>
      /^examples\/(todo|counter)\/.*\.blood$/.test(p));
    const units = files.filter((f) => f.path.endsWith('.blood'));
    if (remaining.length && (units.length !== expected.length || !expected.every(([p, s]) =>
      units.some((f) => f.path === p && f.text === s)) ||
      remaining.some(({entry, path}) => !islandTargets.some((t) => t.entry === entry && t.path === path))))
      throw Error('Blood sources changed. Use Web Tools to compile this package with Blood 0.0.26.');
    for (const { path } of remaining) modules.set(path, unpack(WEB_MODULES[path]));
  }
  for (const path of names) {
    if (!modules.has(path)) {
      const file = files.find((f) => f.path === path && f.binary);
      if (!file) throw Error('Missing ' + path + '. Import a WASM island or add a build target in ' + configName + '.');
      modules.set(path, decode(file.binary));
    }
    const module = await WebAssembly.compile(modules.get(path));
    const exports = new Set(WebAssembly.Module.exports(module).map((e) => e.name));
    if (WebAssembly.Module.imports(module).length ||
        !['memory', 'blood_alloc', 'blood_free', 'bw_call'].every((name) => exports.has(name)))
      throw Error(path + ' must be a zero-import blood-web island with a bw_call export.');
  }
  return modules;
}
