import { parse } from './wasm.js';
import { declaredEntry, failureProblem } from './diagnostics.js';
import { setPaused, togglePoint } from './breakpoints.js';
import { applicationSource } from './source-path.js';

const $ = (q) => document.querySelector(q);
const token =
  location.hostname === '127.0.0.1' && location.protocol === 'http:'
    ? new URLSearchParams(location.hash.slice(1)).get('bloide')
    : null;
const manifest = (p) => /(^|\/)(package|workspace)\.blood$/.test(p);
const blood = (p) => /\.blood$/i.test(p);
const program = (p) => blood(p) && !manifest(p);
const engine = token ? 'Native Blood' : 'Browser';
const hasCompiler = !token && !!BLOIDE_COMPILER;
const keyHint = 'Ctrl+F5';
function sourceFiles(all, current, action) {
  const loose =
    action === 'script' ||
    (action !== 'test' &&
      current &&
      program(current.path) &&
      !current.path.includes('/') &&
      /\bfn\s+main\s*\(/.test(current.text) &&
      all.some((f) => f.path === 'src/main.blood'));
  const files = (loose ? [current] : all)
    .filter((f) => token || blood(f.path))
    .map(({ path, text }) => ({ path, text }));
  return { loose, files };
}
const labels = {
  test: 'Test',
  run: 'Run',
  debug: 'Debug',
  check: 'Check',
  script: 'Run file',
  interpret: 'Run with interpreter',
  exportWasm: 'Export .wasm',
};
const request = (url, payload, keepalive = false) =>
  fetch('/api/' + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Bloide': token },
    body: JSON.stringify(payload),
    keepalive,
    credentials: 'omit',
    redirect: 'error',
  });
function node(tag, cls, text = '') {
  const n = document.createElement(tag);
  n.className = cls;
  n.textContent = text;
  return n;
}
// Buffer terminal writes independently of the active editor. Reading scrollHeight
// between individual writes forces the browser to lay out the entire transcript.
function transcript(output, read, navigate) {
  const pending = [];
  let head = 0,
    frame = 0,
    length = 0,
    atNewline = true;
  let page = null,
    rows = 0,
    size = 0,
    follow = true;
  const maxRows = 160,
    maxSize = 16384;
  const log = node('div', 'term-log');
  output.append(log);

  // The text stays in the document for selection, search and accessibility.
  // Reserve space for skipped blocks and let visible blocks record their real size.
  const bottom = () => {
    if (follow && output.clientHeight) output.scrollTop = output.scrollHeight;
  };
  const resize = new ResizeObserver(bottom);
  resize.observe(log);
  resize.observe(output);
  output.addEventListener('scroll', () => {
    if (output.clientHeight)
      follow = output.scrollHeight - output.clientHeight - output.scrollTop <= 32;
  });
  const reveal = () => {
    follow = true;
    if (!frame) frame = requestAnimationFrame(flush);
  };
  // An exceptionally long line can span multiple blocks. Copy the original text
  // without the artificial line breaks browsers insert at block boundaries.
  output.addEventListener('copy', (event) => {
    const sel = getSelection();
    if (
      !event.clipboardData ||
      sel?.isCollapsed ||
      !sel?.rangeCount ||
      !output.contains(sel.anchorNode) ||
      !output.contains(sel.focusNode)
    )
      return;
    event.clipboardData.setData('text/plain', sel.getRangeAt(0).toString());
    event.preventDefault();
  });
  function clear() {
    cancelAnimationFrame(frame);
    log.replaceChildren();
    frame = head = pending.length = length = rows = size = 0;
    page = null;
    follow = atNewline = true;
  }
  function write(text, kind = 'stdout', target) {
    if (!text || length > 2200000) return;
    const clean = String(text)
      .replace(/\x1b\[[\d;?]*[A-Za-z]/g, '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
    if (!clean) return;
    const tail = pending.at(-1);
    if (!target && tail && !tail.target && tail.kind === kind && tail.text.length < 65536)
      tail.text += clean;
    else pending.push({ text: clean, kind, target, pos: 0 });
    length += clean.length;
    atNewline = clean.endsWith('\n');
    if (!frame) frame = requestAnimationFrame(flush);
  }
  function line(text, kind = 'note', target) {
    if (!atNewline) write('\n');
    write(text + '\n', kind, target);
  }
  function append(text, kind, target) {
    if (!text) return;
    // A native button is an atomic inline box. Keep the final newline outside
    // it so consecutive compiler diagnostics each start on their own row.
    const newline = target && text.endsWith('\n');
    const wrap = node(target ? 'button' : 'span', 'term-' + kind, newline ? text.slice(0, -1) : text);
    if (target) {
      wrap.classList.add('location');
      wrap.title = 'Go to source';
      wrap.onmousedown = (e) => e.preventDefault();
      wrap.onclick = () => navigate(target.path, target.line, target.from);
    }
    page.append(wrap);
    if (newline) page.append('\n');
  }
  function appendErrors(text) {
    let pos = 0;
    const cache = new Map(),
      files = read().files;
    // Keep ordinary stderr as a single span. Only file references need buttons.
    for (const hit of text.matchAll(/^(.+?\.blood):(\d+)[^\n]*\n?/gm)) {
      const source = hit[1]
        .trim()
        .replace(/^.*(?:-->\s+|\sat\s+)/, '')
        .replaceAll('\\', '/');
      let path = cache.get(source);
      if (path === undefined) {
        path = '';
        for (const f of files)
          if (f.path.length > path.length && (source === f.path || source.endsWith('/' + f.path)))
            path = f.path;
        cache.set(source, path);
      }
      if (!path) continue;
      append(text.slice(pos, hit.index), 'stderr');
      append(hit[0], 'stderr', { path, line: Number(hit[2]) });
      pos = hit.index + hit[0].length;
    }
    append(text.slice(pos), 'stderr');
  }
  function chunk(item) {
    if (!page) {
      page = node('div', 'term-chunk');
      rows = size = 0;
      log.append(page);
    }
    const { text, kind, target, pos } = item;
    let end = pos;
    // Prefer a line boundary. Only force a break within a single very long line.
    const limit = Math.min(text.length, pos + maxSize - size);
    const part = text.slice(pos, limit);
    let offset = 0;
    while (rows < maxRows) {
      const newline = part.indexOf('\n', offset);
      if (newline < 0) break;
      offset = newline + 1;
      rows++;
    }
    const full = rows === maxRows || size + part.length >= maxSize;
    if (full && offset) end += offset;
    else {
      end = limit;
      if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1])) end--;
    }
    const piece = text.slice(pos, end);
    if (!target && kind === 'stderr' && piece.includes('.blood:')) appendErrors(piece);
    else append(piece, kind, target);
    size += piece.length;
    item.pos = end;
    if (full) {
      page.style.setProperty('--rows', String(Math.max(rows, Math.ceil(size / 96))));
      page = null;
    }
    return piece.length;
  }
  function flush() {
    frame = 0;
    // Drain in small slices so input, tab changes and Stop remain responsive.
    const deadline = performance.now() + 6;
    let remaining = 262144;
    while (head < pending.length) {
      const item = pending[head];
      remaining -= chunk(item);
      if (item.pos === item.text.length) head++;
      if (remaining <= 0 || performance.now() >= deadline) break;
    }
    if (head < pending.length) frame = requestAnimationFrame(flush);
    else pending.length = head = 0;
    bottom();
  }
  return { write, line, clear, reveal };
}

export function installRunner({ icon, btn, read, navigate, showPanel, popup, dialog, toast, report, checking, web }) {
  let compilerModule = null;
  let session = null,
    last = 'run';
  const panel = $('#terminal'),
    output = $('#output'),
    inspector = $('#inspector'),
    input = $('#stdin'),
    entry = $('#console-entry');
  const status = $('#run-state'),
    main = $('#run-now'),
    debug = $('#debug-now');
  const controls = $('#debug-commands'),
    tools = $('#console-tools');
  const points = () =>
    read().files.flatMap((f) => (f.breakpoints || []).map((line) => ({ path: f.path, line })));
  function mark() {
    const { view, current } = read();
    const spot = session?.selected;
    setPaused(view, current && spot && spot.path === current.path ? spot.line : 0);
  }
  const { write, line, clear, reveal } = transcript(output, read, navigate);
  function show(visible = true) {
    panel.hidden = !visible;
    showPanel(visible);
    if (visible) reveal();
  }
  function state(text, kind = '') {
    status.textContent = text;
    status.dataset.state = kind;
    const active = !!session,
      paused = !!session?.pause;
    main.innerHTML =
      icon(active ? 'Square' : 'Play', 15) + '<span>' + (active ? 'Stop' : 'Run') + '</span>';
    main.dataset.act = active ? 'stop' : 'run';
    main.title = active ? 'Stop (Shift+F5)' : 'Run project (' + keyHint + ')';
    main.setAttribute('aria-label', active ? 'Stop' : 'Run');
    debug.innerHTML =
      icon(paused ? 'Play' : 'Bug', 16) + '<span>' + (paused ? 'Continue' : 'Debug') + '</span>';
    debug.title = paused ? 'Continue (F5)' : 'Start debugging (F5)';
    debug.setAttribute('aria-label', paused ? 'Continue' : 'Debug');
    debug.disabled = active && !paused;
    controls.hidden = !paused;
    tools.innerHTML =
      btn('restart', 'RotateCw', active ? 'Restart' : 'Run again') +
      (active ? btn('stop', 'Square', 'Stop (Shift+F5)') : '') +
      btn('clearConsole', 'Trash2', 'Clear output') +
      btn('terminal', 'X', 'Hide terminal');
    inspector.hidden = !paused;
    entry.hidden = !session?.stdin || paused;
  }
  controls.innerHTML =
    '<button data-act="continueRun" title="Continue (F5)" aria-label="Continue">' +
    icon('Play', 14) +
    '<span>Continue</span></button>' +
    btn('stepOver', 'CornerDownRight', 'Step over (F10)', 17) +
    btn('stepIn', 'ArrowDownToLine', 'Step into (F11)', 17) +
    btn('stepOut', 'ArrowUpFromLine', 'Step out (Shift+F11)', 17);
  state('Ready');
  const runtime = node('button', 'runtime-badge', token ? 'Native' : 'Browser');
  runtime.dataset.act = 'aboutRun';
  runtime.title = token
    ? 'Native compiler and debugger'
    : hasCompiler
      ? 'Blood WASM and browser runtime details'
      : 'Browser runtime details';
  document.querySelector('.term-bar').insertBefore(runtime, status);
  if (token) document.body.classList.add('native-blood');
  function selectFrame(i) {
    const pause = session?.pause;
    if (!pause) return;
    const frame = pause.frames[i] || pause;
    session.selected = { path: frame.path || pause.path, line: frame.line || pause.line, frame };
    inspector.replaceChildren();
    const stack = node('div', 'call-stack');
    stack.append(node('h3', '', 'Call stack'));
    for (const [index, f] of pause.frames.entries()) {
      const button = node('button', i === index ? 'frame selected' : 'frame');
      button.title = f.path + ' · ' + f.line;
      button.append(
        node('span', '', f.name),
        node('small', '', f.path.split('/').pop() + ':' + f.line),
      );
      button.onmousedown = (e) => e.preventDefault();
      button.onclick = () => selectFrame(index);
      stack.append(button);
    }
    const locals = node('div', 'locals');
    locals.append(node('h3', '', 'Locals'));
    if (!frame.locals?.length) locals.append(node('div', 'no-locals', 'No local values yet'));
    for (const v of frame.locals || []) {
      const row = node('div', 'local-value');
      row.append(node('span', '', v.name), node('code', '', String(v.value)));
      locals.append(row);
    }
    inspector.append(stack, locals);
    navigate(session.selected.path, session.selected.line, undefined, { record: false });
    mark();
  }
  function finish(code, stopped = false) {
    if (!session) return;
    const elapsed = (performance.now() - session.start) / 1000;
    clearTimeout(session.timer);
    session.worker?.terminate();
    session = null;
    mark();
    const text = stopped ? 'Stopped' : code === 0 ? 'Finished' : 'Failed';
    state(text, stopped ? '' : code === 0 ? 'ok' : 'fail');
    line(
      (stopped ? 'Stopped' : 'Process exited with code ' + code) + '  ·  ' + elapsed.toFixed(2) + ' s',
      stopped ? 'note' : code === 0 ? 'success' : 'stderr',
    );
    checkWhenReady();
  }
  function stop() {
    if (!session) return;
    if (session.native)
      request('stop', { id: session.id }, true).catch(() =>
        toast('Could not reach the local launcher'),
      );
    finish(130, true);
  }
  function resume(command) {
    if (!session?.pause) return;
    session.pause = null;
    session.selected = null;
    mark();
    state('Debugging', 'active');
    const job = session;
    const message = { command, breakpoints: points() };
    if (job.native) {
      request('resume', { id: job.id, ...message })
        .then(async (response) => {
          if (!response.ok) throw Error((await response.json()).error || 'Debugger did not resume');
        })
        .catch((error) => {
          if (job === session) {
            line(error.message, 'stderr');
            stop();
          }
        });
    } else {
      if (job.wasm) watch(job);
      job.worker.postMessage(message);
    }
    read().view?.focus();
  }
  function watch(job) {
    clearTimeout(job.timer);
    job.timer = setTimeout(() => {
      if (job === session)
        receive(job, {
          type: 'failure',
          text: 'Stopped after 60 seconds. Check the connection or try a smaller project.',
        });
    }, 60000);
  }
  function receive(job, data) {
    if (job !== session) return;
    switch (data.type) {
      case 'compiler':
        compilerModule = data.module;
        break;
      case 'engine':
        runtime.textContent = data.name;
        if (data.note) line(data.note);
        if (data.state) state(data.state, 'active');
        job.wasm = data.name === 'Blood WASM';
        if (data.name !== 'Interpreter') watch(job);
        break;
      case 'artifact': {
        const a = document.createElement('a');
        a.download = job.filename;
        a.href = URL.createObjectURL(new Blob([data.bytes], { type: 'application/wasm' }));
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        line(
          'Exported ' + job.filename + ' · ' + data.bytes.byteLength + ' bytes · no imports',
          'success',
        );
        break;
      }
      case 'output':
        write(data.text, data.stream === 'stderr' ? 'stderr' : 'stdout');
        break;
      case 'exit':
        finish(data.code);
        break;
      case 'diagnostic': {
        const problem = !job.changed && failureProblem(data, job.files);
        if (problem) {
          (job.problems ??= []).push(problem);
          report(job.problems);
        }
        break;
      }
      case 'failure': {
        // Never attach a late worker result to the next revision of the project.
        const at = !job.changed && failureProblem(data, job.files);
        line((at ? at.path + ':' + at.line + '  ' : '') + (at?.message || data.text), 'stderr', at);
        if (at) report([at]);
        if (
          !job.native &&
          /^(?:Unsupported in Blood WASM|The offline runner does not support)/i.test(data.text)
        )
          line('Open the Bloide executable from the portable bundle for native Blood support.');
        finish(1);
        break;
      }
      case 'compiled':
        job.stdin = true;
        state('Debugging', 'active');
        break;
      case 'pause':
        clearTimeout(job.timer);
        job.pause = data;
        show();
        state('Paused · ' + data.path.split('/').pop() + ':' + data.line, 'paused');
        selectFrame(0);
        break;
      case 'input':
        job.stdin = true;
        show();
        state('Waiting for input', 'active');
        input.focus();
        break;
    }
  }
  async function nativeRun(job, payload) {
    try {
      const response = await request('execute', payload);
      if (!response.ok) throw Error((await response.json()).error || 'Launcher rejected the run');
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let part = '',
        yieldAt = performance.now() + 10;
      if (session !== job) {
        await request('stop', { id: job.id });
        return;
      }
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const pieces = (part + value).split('\n');
        part = pieces.pop();
        for (const record of pieces) {
          if (!record) continue;
          receive(job, JSON.parse(record));
          if (performance.now() >= yieldAt) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            yieldAt = performance.now() + 10;
          }
          if (session !== job) {
            await reader.cancel();
            return;
          }
        }
      }
      if (part.trim()) receive(job, JSON.parse(part));
      if (session === job) throw Error('Local launcher disconnected');
    } catch (error) {
      receive(job, { type: 'failure', text: error.message });
    }
  }
  entry.onsubmit = async (event) => {
    event.preventDefault();
    const job = session;
    if (!job?.stdin) return;
    const text = input.value + '\n';
    input.value = '';
    write(text, 'echo');
    if (job.native) {
      try {
        const response = await request('input', { id: job.id, text });
        if (!response.ok) throw Error('The program is no longer reading input');
      } catch (error) {
        if (session === job) line(error.message, 'stderr');
      }
    } else {
      job.worker.postMessage(text);
      job.stdin = false;
      state(job.mode === 'debug' ? 'Debugging' : 'Running', 'active');
    }
  };
  input.onkeydown = (e) => {
    if (e.ctrlKey && e.key === 'd' && session?.stdin) {
      e.preventDefault();
      if (session.native)
        request('input', { id: session.id, text: '' }).catch(() => toast('Could not close input'));
      else session.worker.postMessage(null);
      session.stdin = false;
      state('Running', 'active');
    }
  };
  function launchWorker(job, receiveMessage, breakpoints = []) {
    const url = URL.createObjectURL(new Blob([OFFLINE_WORKER], { type: 'text/javascript' }));
    try {
      job.worker = new Worker(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    job.worker.onmessage = (event) => receiveMessage(job, event.data);
    job.worker.onerror = (event) =>
      receiveMessage(job, {
        type: 'failure',
        text: event.message || 'Unable to start the offline runtime',
      });
    const { files, mode } = job;
    const needsBlood = hasCompiler && ['run', 'check', 'debug', 'test'].includes(mode);
    job.worker.postMessage({
      files,
      mode,
      entry: declaredEntry(files)?.target || '',
      breakpoints,
      compiler: needsBlood ? compilerModule ? true : new URL(BLOIDE_COMPILER, document.baseURI).href : null,
      module: needsBlood ? compilerModule : null,
    });
  }

  // Keep the first compiler download alive through edits. At most one check
  // runs at a time, and only the latest unmodified snapshot can add marks.
  let background = null, checkTimer, due = false;
  function scheduleCheck() {
    if (!hasCompiler) return;
    if (background) background.changed = true;
    due = false;
    clearTimeout(checkTimer);
    checkTimer = setTimeout(() => {
      due = true;
      checkWhenReady();
    }, 600);
  }
  function endCheck() {
    if (!background) return;
    clearTimeout(background.timer);
    background.worker?.terminate();
    background = null;
    checking(false);
  }
  function cancelChecks() {
    clearTimeout(checkTimer);
    due = false;
    endCheck();
  }
  function checked(job, data) {
    if (job !== background) return;
    if (data.type === 'compiler') {
      compilerModule = data.module;
      if (!job.changed) return;
    } else if (data.type !== 'failure' && data.type !== 'exit') return;
    endCheck();
    if (!job.changed && data.type === 'failure') {
      const problem = failureProblem(data, job.files);
      if (problem) report([problem], false);
    }
    checkWhenReady();
  }
  function checkWhenReady() {
    if (!due || session || background || document.hidden) return;
    due = false;
    const { files: all, current, syntaxReady } = read();
    if (!syntaxReady || web.full()) return;
    const { files } = sourceFiles(all, current, 'check');
    const units = files.filter((f) => applicationSource(f.path));
    if (!units.length || units.length > 256 || units.reduce((n, f) => n + f.text.length, 0) > 1500000)
      return;
    const job = (background = { files, mode: 'check' });
    checking(true);
    try {
      job.timer = setTimeout(() => checked(job, { type: 'failure' }), 60000);
      launchWorker(job, checked);
    } catch {
      // Syntax diagnostics remain available even if the WASM asset is offline.
      endCheck();
    }
  }
  document.addEventListener('visibilitychange', checkWhenReady);
  window.addEventListener('pagehide', cancelChecks);
  function start(action) {
    if (session) {
      show();
      toast('Stop the current program before starting another run');
      return;
    }
    const { files: all, current, project } = read();
    const mode = action === 'script' ? 'run' : action;
    const active = current?.path || all.find((f) => program(f.path))?.path || '';
    const native = !!token;
    if (action === 'script' && (!current || !program(active))) {
      toast('Open a Blood source file first');
      return;
    }
    const { files, loose } = sourceFiles(all, current, action);
    if (!files.some((f) => program(f.path))) {
      toast('Open a Blood project or script first');
      return;
    }
    cancelChecks();
    last = action;
    report([]);
    const job = (session = {
      files,
      native,
      mode,
      start: performance.now(),
      stdin: native && mode === 'run',
      id: native ? crypto.randomUUID() : null,
    });
    input.value = '';
    inspector.replaceChildren();
    clear();
    show();
    const title = loose ? active : project;
    if (!native) runtime.textContent = 'Browser';
    job.filename =
      (title
        .replace(/\.blood$/i, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .slice(0, 90) || 'main') + '.wasm';
    line(
      (native
        ? mode === 'debug'
          ? '$ blood build --dev --symbols --offline'
          : '$ blood ' + mode + ' --offline'
        : '› ' + labels[action] + '  ·  Offline') +
        '  ·  ' +
        title,
      'command',
    );
    state(
      mode === 'debug'
        ? native
          ? 'Compiling'
          : 'Debugging'
        : mode === 'test'
          ? 'Testing'
          : mode === 'check'
            ? 'Checking'
            : 'Running',
      'active',
    );
    if (native) {
      nativeRun(job, {
        id: job.id,
        mode,
        files,
        active,
        breakpoints: mode === 'debug' ? points() : [],
      });
      return;
    }
    try {
      let count = 0;
      const problems = [];
      for (const file of files) {
        if (mode !== 'test' && mode !== 'check' && /(^|\/)tests\//.test(file.path)) continue;
        if (file.text.length > 1500000) throw Error('File too large for offline execution');
        const errors = parse(file.text, manifest(file.path));
        if (!errors) throw Error('The Blood parser is unavailable');
        count++;
        for (const error of errors) {
          const n = file.text.slice(0, error.from).split('\n').length;
          const issue = { ...error, path: file.path, line: n };
          line(file.path + ':' + n + '  ' + error.message, 'stderr', issue);
          problems.push(issue);
        }
      }
      if (problems.length || mode === 'check') {
        line(count + ' files checked for syntax · ' + problems.length + ' issues');
        if (problems.length || !hasCompiler) {
          if (problems.length) report(problems);
          finish(problems.length ? 1 : 0);
          return;
        }
      }
      launchWorker(job, receive, points());
    } catch (error) {
      receive(job, { type: 'failure', text: error.message });
    }
  }
  function toggle() {
    const { view, current } = read();
    if (!current || !togglePoint(view)) toast('Select an executable line in a Blood file');
  }
  function explain() {
    dialog(
      token ? 'Native Blood' : 'Browser runtime',
      (token
        ? '<p>Run, Check and Test use the local Blood compiler. Debug builds a native executable with source locations and pause points. All commands work on a temporary copy of your workspace, including unsaved edits.</p>'
        : hasCompiler
          ? '<p><b>Blood WASM</b> runs the Blood 0.0.26 compiler and VM in this tab. Run, Check and Debug use the project entry point. Run tests compiles each test once, including seeded tests and properties. A failure shows the seed and replay token when available. All four share the bundled Blood standard library. APIs that need host files, sockets, processes or native libraries require native Blood, as do external packages.</p><p>Interactive console input in Run and the explicit Run with interpreter command use the Bloide interpreter. Export produces a standalone WebAssembly module for a subset of Blood. The terminal identifies the active engine.</p>'
          : '<p>This browser build uses a limited interpreter. Open the Linux edition for the full compiler and native debugger.</p>') +
        '<p>Click a line number or press F9 to set a breakpoint. Start or continue with F5. With no breakpoint the debugger pauses on the first executable line. Step over with F10, into with F11 and out with Shift+F11.</p>' +
        '<p>Only run native projects you trust. They use your local permissions. Offline builds need your project dependencies available locally.</p>',
    );
  }
  const actions = {
    ...(!token ? { exportWasm: () => start('exportWasm'), interpret: () => start('interpret') } : {}),
    run: () => web.isProject() && !session ? web.open() : start('run'),
    runTerminal: () => start('run'),
    script: () => start('script'),
    stop,
    restart: () => {
      stop();
      start(last);
    },
    debug: () => (session?.pause ? resume('continue') : start('debug')),
    test: () => web.full() ? web.runCommand('test') : start('test'),
    checkProject: () => web.full() ? web.runCommand('check') : start('check'),
    terminal: () => show(panel.hidden),
    clearConsole: clear,
    breakpoint: toggle,
    stepIn: () => resume('step'),
    stepOver: () => resume('over'),
    stepOut: () => resume('out'),
    continueRun: () => resume('continue'),
    aboutRun: explain,
    runMenu: (b) =>
      popup(b, [
        ['run', web.isProject() ? 'Run Web App' : 'Run project', 'Ctrl F5', 'Play'],
        ...(web.isProject() ? [
          ...(!web.full() ? [['runTerminal', 'Run in terminal', '', 'SquareTerminal']] : []),
          ...web.menu(),
          ['exportSite', 'Export site as ZIP', '', 'Download'],
        ] : []),
        ['script', 'Run active file', '', 'FileText'],
        ['debug', 'Debug project', 'F5', 'Bug'],
        ['breakpoint', 'Toggle breakpoint', 'F9', 'CircleDot'],
        ['stop', 'Stop', 'Shift F5', 'Square'],
        null,
        ['test', 'Run tests', '', 'FlaskConical'],
        [
          'checkProject',
          web.full() ? 'Check web workspace' : token ? 'Check project' : hasCompiler ? 'Check with Blood WASM' : 'Check project syntax',
          '',
          'CheckCircle2',
        ],
        ...(hasCompiler ? [['interpret', 'Run with interpreter', '', 'Play']] : []),
        ...(!token ? [['exportWasm', 'Export .wasm (subset)', '', 'Download']] : []),
        ['terminal', 'Toggle terminal', 'Ctrl ' + String.fromCharCode(96), 'SquareTerminal'],
        null,
        ['aboutRun', engine + ' runtime', '', 'Info'],
      ]),
  };
  function keydown(e) {
    if ((e.ctrlKey || e.metaKey) && e.code === 'Backquote') {
      actions.terminal();
      return true;
    }
    if (e.key === 'F5') {
      if (!e.repeat) (e.shiftKey ? stop : e.ctrlKey || e.metaKey ? actions.run : actions.debug)();
      return true;
    }
    if (e.key === 'F9') {
      if (!e.repeat) toggle();
      return true;
    }
    if (session?.pause && (e.key === 'F10' || e.key === 'F11')) {
      if (!e.repeat) resume(e.key === 'F10' ? 'over' : e.shiftKey ? 'out' : 'step');
      return true;
    }
    return false;
  }
  $('#split-output').onpointerdown = (e) => {
    const bar = e.currentTarget,
      initial = e.clientY,
      h = panel.offsetHeight;
    bar.setPointerCapture(e.pointerId);
    bar.onpointermove = (event) => {
      panel.style.height =
        Math.max(108, Math.min($('main').clientHeight * 0.7, h + initial - event.clientY)) + 'px';
    };
    bar.onlostpointercapture = () => {
      bar.onpointermove = null;
    };
  };
  window.addEventListener('pagehide', stop);
  return {
    actions,
    scheduleCheck,
    keydown,
    mark,
    debugFrame: (path) => {
      const selected = session?.selected;
      return selected?.path === path ? selected.frame : null;
    },
    hide: () => show(false),
    reset: () => {
      cancelChecks();
      stop();
      scheduleCheck();
      show(false);
      clear();
      state('Ready');
    },
    edited: () => {
      scheduleCheck();
      if (session) session.changed = true;
      if (session?.mode === 'debug') {
        const job = session;
        queueMicrotask(() => {
          if (job === session) {
            stop();
            line('Source changed. Restart Debug to use the new code.');
          }
        });
      }
    },
  };
}
