// Browser capabilities only. The Blood controller owns the manifest schema,
// registry, selection, commands, HTML, colours and icon artwork in both apps.
export function extensionHost(modal, send, changed, focusEditor) {
  const key = 'bloide.extensions.1';
  const style = document.head.appendChild(document.createElement('style'));
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  const event = (action, value = '', data = '', persistent = true) =>
    send(JSON.stringify({ action, value, data, persistent }));
  function read(action, value) {
    let source;
    try { source = localStorage.getItem(key) || ''; }
    catch { return event(action, value, '', false); }
    event(action, value, source);
  }
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 262144) return event('error', 'Choose a JSON file up to 256 KiB.');
    let data;
    try { data = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
    catch { return event('error', 'Cannot read this file as UTF-8.'); }
    event('importFile', file.name, data);
  });
  const active = () => modal.classList.contains('extension-modal');
  modal.addEventListener('click', e => {
    if (!active()) return;
    const button = e.target.closest('[data-pack]');
    if (!button) return;
    e.stopPropagation();
    const { pack, value } = button.dataset;
    if (pack === 'reload') read(pack);
    else event(pack, value);
  });
  modal.addEventListener('keydown', e => {
    if (!active()) return;
    e.stopPropagation();
    if (e.target.closest('[data-pack="select"]') &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'].includes(e.key)) {
      e.preventDefault();
      event('key', e.key);
    }
  });
  modal.addEventListener('close', () => {
    if (!active() || modal.open) return;
    modal.removeAttribute('aria-labelledby');
    modal.classList.remove('extension-modal');
    modal.replaceChildren();
    focusEditor();
  });
  function apply(reply) {
    if (reply.close) return modal.close();
    if (reply.pick) { input.value = ''; input.click(); return; }
    if (reply.confirm) {
      if (confirm('Remove ' + reply.confirm + ' from this browser?')) event('confirmed', reply.confirm);
      return;
    }
    if (reply.download) {
      const link = document.createElement('a');
      link.download = reply.download;
      link.href = URL.createObjectURL(new Blob([reply.data], { type: 'application/json' }));
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      return;
    }
    if (reply.colour) {
      document.body.dataset.colour = reply.base;
      style.textContent = reply.css;
      changed(reply);
    }
    if (reply.save) {
      try { localStorage.setItem(key, reply.save); }
      catch { return event('storageError'); }
    }
    if (reply.html) {
      modal.className = 'extension-modal';
      modal.setAttribute('aria-labelledby', 'pack-title');
      modal.innerHTML = reply.html;
      if (!modal.open) modal.showModal();
      const row = modal.querySelector('[data-pack="select"][aria-pressed="true"]');
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  return {
    apply,
    start: colour => read('boot', colour),
    open: () => event('open'),
    choose: colour => event('choose', colour),
  };
}
