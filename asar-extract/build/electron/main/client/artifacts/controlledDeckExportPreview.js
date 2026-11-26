"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.controlledDeckExportScript = void 0;
/** Desktop-only adapter for the generated deck's public runtime and OfficeV3 host protocol. */
exports.controlledDeckExportScript = `<script id="desktop-deck-export-bridge">
(() => {
  const toolbar = document.querySelector('.deck-toolbar');
  const runtime = window.__deckRuntime;
  if (!toolbar || !runtime || typeof runtime.serializeHtml !== 'function') return;
  let labels = null;
  let available = false;
  let pending = null;
  let timer = null;
  let toastTimer = null;
  function post(type, payload) {
    window.parent.postMessage({ source: 'box-agent-controlled-deck', version: 1, type, ...payload }, '*');
  }
  function update() {
    for (const format of ['pptx', 'html']) {
      const button = toolbar.querySelector(format === 'pptx'
        ? '[data-action="export-pptx"]' : '[data-action="save"], [data-action="download"]');
      if (!button) continue;
      const text = labels ? (pending && pending.format === format ? labels.exporting : labels[format]) : '';
      const title = labels ? (available ? labels[format + 'Title'] : labels.unavailable) : '';
      if (button.textContent !== text) button.textContent = text;
      if (button.title !== title) button.title = title;
      if (button.getAttribute('aria-label') !== text) button.setAttribute('aria-label', text);
      const disabled = !available || !!pending;
      if (button.disabled !== disabled) button.disabled = disabled;
      button.dataset[format === 'pptx' ? 'exportState' : 'saveState'] = pending ? (format === 'pptx' ? 'exporting' : 'saving') : (format === 'pptx' ? (available ? 'ready' : 'unavailable') : 'download');
      button.dataset.compactLabel = pending ? '…' : format.toUpperCase();
      const busy = pending && pending.format === format ? 'true' : 'false';
      if (button.getAttribute('aria-busy') !== busy) button.setAttribute('aria-busy', busy);
    }
  }
  function notify(text) {
    const toast = document.querySelector('.deck-toast');
    if (!toast) return;
    toast.setAttribute('role', 'status');
    toast.textContent = text;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 4000);
  }
  function serialize() {
    // The runtime commits edited text on focusout, as in requestPptxExport/requestSave.
    if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
    const copy = new DOMParser().parseFromString(runtime.serializeHtml(), 'text/html');
    copy.querySelectorAll('#desktop-deck-export-bridge, #desktop-deck-toolbar-scroll, #desktop-deck-toolbar-scroll-script').forEach(node => node.remove());
    copy.querySelectorAll('.desktop-deck-toolbar-scroll').forEach(node => node.classList.remove('desktop-deck-toolbar-scroll'));
    copy.querySelectorAll('.toolbar-popover-menu[popover]').forEach(node => node.removeAttribute('popover'));
    return '<!doctype html>\\n' + copy.documentElement.outerHTML;
  }
  document.addEventListener('click', event => {
    const button = event.target.closest && event.target.closest('button[data-action]');
    if (!button || !toolbar.contains(button)) return;
    const action = button.dataset.action;
    if (!['export-pptx', 'save', 'download'].includes(action)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!available || pending) return;
    const format = action === 'export-pptx' ? 'pptx' : 'html';
    try {
      const html = serialize();
      pending = { requestId: 'deck-export-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2), format };
      update();
      post('export-' + format + '-request', { requestId: pending.requestId, revision: runtime.getRevision(), html });
      timer = setTimeout(() => {
        pending = null;
        update();
        notify(labels.timeout);
      }, 6 * 60 * 1000);
    } catch {
      pending = null;
      update();
      notify(labels['export-failed']);
    }
  }, true);
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      event.stopImmediatePropagation();
      toolbar.querySelector('[data-action="save"], [data-action="download"]')?.click();
    }
  }, true);
  window.addEventListener('message', event => {
    if (event.source !== window.parent) return;
    const message = event.data;
    if (!message || message.source !== 'officev3-controlled-deck-host' || message.version !== 1) return;
    if (message.type === 'host-ready') {
      labels = message.labels;
      available = message.canExportPptx === true && message.canExportHtml === true;
      update();
    } else if (pending && message.type === 'export-' + pending.format + '-result' && message.requestId === pending.requestId) {
      const format = pending.format;
      pending = null;
      clearTimeout(timer);
      update();
      notify(message.ok ? labels[format === 'pptx' ? 'savedPptx' : 'savedHtml'] : (labels[message.code] || labels['export-failed']));
    }
  });
  new MutationObserver(update).observe(toolbar, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'title', 'aria-busy'] });
  update();
  post('ready', { revision: runtime.getRevision() });
})();
</script>`;
//# sourceMappingURL=controlledDeckExportPreview.js.map