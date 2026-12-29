import { compilerSession, printReply } from './compiler.js';

// Only numeric unit names cross the VM boundary. Never open a path taken
// from the guest. Source units stay fixed for the lifetime of this worker.
export async function debugBlood({ source, entry, units }, host, mod, lib, breakpoints = []) {
  const vm = compilerSession(mod);
  const started = vm.start(source, entry, 2, lib);
  if (!/^ready:\d+$/.test(started)) return printReply(started, host, units);
  const handle = BigInt(started.slice(6));
  const files = new Map(units.map(({ path }, i) => [path, 'src/part' + i + '.blood']));
  let action = breakpoints.length ? 'continue' : 'step';
  for (;;) {
    const points = breakpoints
      .filter(({ path }) => files.has(path))
      .map(({ path, line }) => ({ file: files.get(path), line }));
    const reply = vm.resume(handle, { action, points });
    if (!reply.startsWith('pause:')) return printReply(reply, host, units);
    const end = reply.indexOf('\n');
    if (end < 0) throw Error('Blood VM returned an incomplete pause.');
    const frames = JSON.parse(reply.slice(6, end)).map(({ file, name, line, locals }) => {
      const match = /^src\/part(\d+)\.blood$/.exec(file);
      const unit = match && units[Number(match[1])];
      if (!unit || !Number.isInteger(line) || line < 1)
        throw Error('Blood VM returned an unknown source location.');
      return { path: unit.path, line, name: name.split('.').at(-1), locals };
    });
    if (!frames.length) throw Error('Blood VM paused without an application frame.');
    if (reply.length > end + 1) host.output(reply.slice(end + 1));
    const { path, line } = frames[0];
    const next = await host.pause({ path, line, frames });
    action = next.command;
    breakpoints = next.breakpoints ?? breakpoints;
  }
}
