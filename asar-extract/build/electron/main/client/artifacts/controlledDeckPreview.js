"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adaptControlledDeckPreview = adaptControlledDeckPreview;
const controlledDeckExportPreview_1 = require("./controlledDeckExportPreview");
const localAgentWorkspacePptxExport_1 = require("../../workspace/localAgentWorkspacePptxExport");
const ADAPTATION_ID = 'desktop-deck-toolbar-scroll';
/** Preview-only chrome: the generated document and its action handlers stay intact. */
function adaptControlledDeckPreview(content) {
    if (!(0, localAgentWorkspacePptxExport_1.isControlledDeckHtmlContent)(content) || content.includes(`id="${ADAPTATION_ID}"`))
        return content;
    const style = `<style id="${ADAPTATION_ID}">
.deck-toolbar.desktop-deck-toolbar-scroll {
  box-sizing: border-box;
  flex-wrap: nowrap;
  justify-content: flex-start;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
  scrollbar-width: auto;
  scrollbar-color: auto;
}
.deck-toolbar.desktop-deck-toolbar-scroll::-webkit-scrollbar {
  height: 8px;
  background: transparent;
}
.deck-toolbar.desktop-deck-toolbar-scroll::-webkit-scrollbar-button { display: none; }
.deck-toolbar.desktop-deck-toolbar-scroll::-webkit-scrollbar-track {
  margin-inline: 12px;
  background: #303030;
  border-radius: 4px;
}
.deck-toolbar.desktop-deck-toolbar-scroll::-webkit-scrollbar-thumb {
  background: #909090;
  border: 1px solid #303030;
  border-radius: 4px;
}
.deck-toolbar.desktop-deck-toolbar-scroll::-webkit-scrollbar-thumb:hover { background: #B0B0B0; }
.deck-toolbar.desktop-deck-toolbar-scroll > * { flex-shrink: 0; }
.deck-toolbar.desktop-deck-toolbar-scroll .toolbar-location { flex-shrink: 0; }
.deck-toolbar.desktop-deck-toolbar-scroll .toolbar-popover-menu[popover] {
  position: fixed;
  inset: auto;
  margin: 0;
  max-width: calc(100vw - 16px);
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  color: inherit;
  transform: none;
}
.deck-toolbar.desktop-deck-toolbar-scroll .toolbar-popover-bridge { display: none; }
</style>`;
    const script = `<script id="desktop-deck-toolbar-scroll-script">
(() => {
  const toolbar = document.querySelector('.deck-toolbar');
  if (!toolbar || typeof HTMLElement.prototype.showPopover !== 'function') return;
  const menus = Array.from(toolbar.querySelectorAll('[data-toolbar-menu]'));
  menus.forEach(owner => {
    const menu = owner.querySelector('.toolbar-popover-menu');
    if (menu) menu.setAttribute('popover', 'manual');
  });
  toolbar.classList.add('desktop-deck-toolbar-scroll');
  function updateMenus() {
    menus.forEach(owner => {
      const menu = owner.querySelector('.toolbar-popover-menu');
      const trigger = owner.querySelector('[data-toolbar-menu-trigger]');
      if (!menu || !trigger) return;
      if (!owner.classList.contains('is-open')) {
        if (menu.matches(':popover-open')) menu.hidePopover();
        return;
      }
      if (!menu.matches(':popover-open')) menu.showPopover();
      const anchor = trigger.getBoundingClientRect();
      const bounds = menu.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(
        anchor.left + (anchor.width - bounds.width) / 2,
        window.innerWidth - bounds.width - 8
      )) + 'px';
      menu.style.top = Math.max(8, anchor.top - bounds.height + 2) + 'px';
    });
  }
  new MutationObserver(updateMenus).observe(toolbar, {
    attributes: true, attributeFilter: ['class'], subtree: true
  });
  toolbar.addEventListener('scroll', updateMenus);
  window.addEventListener('resize', updateMenus);
  toolbar.addEventListener('wheel', event => {
    if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY ||
        toolbar.scrollWidth <= toolbar.clientWidth) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? toolbar.clientWidth : 1;
    const before = toolbar.scrollLeft;
    toolbar.scrollLeft += event.deltaY * unit;
    if (toolbar.scrollLeft !== before) event.preventDefault();
  }, { passive: false });
  updateMenus();
})();
</script>`;
    return content
        .replace(/<\/head\s*>/i, `${style}</head>`)
        .replace(/(<\/body\s*>\s*<\/html\s*>\s*)$/i, `${script}${controlledDeckExportPreview_1.controlledDeckExportScript}$1`);
}
//# sourceMappingURL=controlledDeckPreview.js.map