"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createFindWindowController = createFindWindowController;
const electron_1 = require("electron");
const brandingConfig_1 = require("../branding/brandingConfig");
const FIND_WINDOW_WIDTH = 360;
const FIND_WINDOW_HEIGHT = 48;
const DEFAULT_BRAND_COLOR = '#8E6BF2';
const FIND_WINDOW_MARGIN_X = 16;
const FIND_WINDOW_MARGIN_Y = 12;
const FIND_LABELS = {
    zh: {
        title: '查找',
        placeholder: '查找...',
        previous: '上一个',
        next: '下一个',
        close: '关闭',
        noResults: '无结果',
    },
    en: {
        title: 'Find',
        placeholder: 'Find...',
        previous: 'Previous',
        next: 'Next',
        close: 'Close',
        noResults: 'No results',
    },
    ja: {
        title: '検索',
        placeholder: '検索...',
        previous: '前へ',
        next: '次へ',
        close: '閉じる',
        noResults: '結果なし',
    },
};
function getFindWindowHtml(primaryColor, language) {
    const labels = FIND_LABELS[language];
    return `<!doctype html>
<html lang="${language === 'zh' ? 'zh-CN' : language}">
<head>
  <meta charset="utf-8" />
  <title>${labels.title}</title>
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';"
  />
  <style>
    :root {
      color-scheme: light dark;
      --bg: #ffffff;
      --border: ${primaryColor}C7;
      --muted: #6b6675;
      --text: #24212c;
      --control: #f4f2f8;
      --hover: ${primaryColor}1A;
      --accent: ${primaryColor};
      --shadow: 0 10px 30px ${primaryColor}2E;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #17151d;
        --border: ${primaryColor}C7;
        --muted: #aaa2b6;
        --text: #f4f0fb;
        --control: #23202b;
        --hover: ${primaryColor}26;
        --accent: ${primaryColor};
        --shadow: 0 10px 30px ${primaryColor}29;
      }
    }
    * {
      box-sizing: border-box;
    }
    html,
    body {
      width: 100%;
      height: 100%;
      margin: 0;
      overflow: hidden;
      background: transparent;
      font-family: Inter, "Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    body {
      padding: 2px;
    }
    .bar {
      display: flex;
      align-items: center;
      gap: 6px;
      width: 100%;
      height: 100%;
      padding: 6px 8px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg);
      box-shadow: var(--shadow);
    }
    .field {
      position: relative;
      flex: 1 1 auto;
      min-width: 0;
    }
    .search-icon {
      position: absolute;
      left: 9px;
      top: 50%;
      width: 14px;
      height: 14px;
      transform: translateY(-50%);
      color: var(--muted);
      pointer-events: none;
    }
    input {
      width: 100%;
      height: 30px;
      padding: 0 8px 0 29px;
      border: 0;
      border-radius: 6px;
      outline: none;
      background: var(--control);
      color: var(--text);
      font-size: 13px;
    }
    input::placeholder {
      color: var(--muted);
    }
    .count {
      flex: 0 0 54px;
      overflow: hidden;
      color: var(--muted);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      text-align: center;
      white-space: nowrap;
    }
    html[lang="en"] .count {
      flex-basis: 70px;
    }
    .count strong {
      color: var(--accent);
      font-weight: 600;
    }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 auto;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--muted);
      cursor: default;
    }
    button:hover:not(:disabled) {
      background: var(--hover);
      color: var(--accent);
    }
    button:disabled {
      opacity: 0.38;
    }
    svg {
      width: 16px;
      height: 16px;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
      fill: none;
    }
  </style>
</head>
<body>
  <div class="bar">
    <label class="field">
      <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="7"></circle>
        <path d="m20 20-3.5-3.5"></path>
      </svg>
      <input id="query" autocomplete="off" spellcheck="false" placeholder="${labels.placeholder}" />
    </label>
    <div id="count" class="count"></div>
    <button id="previous" title="${labels.previous} (Shift+Enter)" disabled aria-label="${labels.previous}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 15-6-6-6 6"></path></svg>
    </button>
    <button id="next" title="${labels.next} (Enter)" disabled aria-label="${labels.next}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>
    </button>
    <button id="close" title="${labels.close} (Esc)" aria-label="${labels.close}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>
    </button>
  </div>
  <script>
    const api = window.electronAPI && window.electronAPI.find;
    const queryInput = document.getElementById('query');
    const countLabel = document.getElementById('count');
    const previousButton = document.getElementById('previous');
    const nextButton = document.getElementById('next');
    const closeButton = document.getElementById('close');
    const labelsByLanguage = ${JSON.stringify(FIND_LABELS)};
    let language = ${JSON.stringify(language)};
    let query = '';
    let debounceTimer = null;
    let total = 0;
    let currentMatch = 0;

    function focusQuery(select) {
      requestAnimationFrame(() => {
        queryInput.focus({ preventScroll: true });
        if (select) queryInput.select();
      });
    }

    function setResult(current, matches) {
      currentMatch = current;
      total = Math.max(0, Number(matches) || 0);
      previousButton.disabled = total === 0;
      nextButton.disabled = total === 0;
      if (!query) {
        countLabel.textContent = '';
      } else if (total === 0) {
        countLabel.textContent = labelsByLanguage[language].noResults;
      } else {
        countLabel.innerHTML = '<strong>' + Math.max(1, current) + '</strong>/' + total;
      }
    }

    function applyLanguage(value) {
      if (!Object.prototype.hasOwnProperty.call(labelsByLanguage, value)) return;
      language = value;
      const labels = labelsByLanguage[language];
      document.documentElement.lang = language === 'zh' ? 'zh-CN' : language;
      document.title = labels.title;
      queryInput.placeholder = labels.placeholder;
      for (const [button, label, shortcut] of [
        [previousButton, labels.previous, 'Shift+Enter'],
        [nextButton, labels.next, 'Enter'],
        [closeButton, labels.close, 'Esc'],
      ]) {
        button.title = label + ' (' + shortcut + ')';
        button.setAttribute('aria-label', label);
      }
      setResult(currentMatch, total);
    }

    function runFind(options) {
      if (!api || !query) return;
      api.query(query, options);
    }

    function stopFind() {
      if (debounceTimer) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      total = 0;
      setResult(0, 0);
      if (api) api.stop();
    }

    function updateQuery(value) {
      query = value;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      if (!query) {
        stopFind();
        return;
      }
      debounceTimer = window.setTimeout(() => {
        runFind({ findNext: true, forward: true });
      }, 120);
    }

    queryInput.addEventListener('input', event => {
      updateQuery(event.target.value);
    });

    previousButton.addEventListener('click', () => {
      runFind({ findNext: false, forward: false });
      focusQuery(false);
    });

    nextButton.addEventListener('click', () => {
      runFind({ findNext: false, forward: true });
      focusQuery(false);
    });

    closeButton.addEventListener('click', () => {
      if (api) api.close();
    });

    document.addEventListener('keydown', event => {
      if (event.isComposing) return;
      const key = event.key.toLowerCase();
      const commandOrControl = event.metaKey || event.ctrlKey;
      if (commandOrControl && !event.altKey && key === 'f') {
        event.preventDefault();
        focusQuery(true);
        return;
      }
      if (commandOrControl && !event.altKey && key === 'a') {
        event.preventDefault();
        focusQuery(true);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (api) api.close();
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        runFind({ findNext: false, forward: !event.shiftKey });
      }
    }, true);

    if (api) {
      api.onOpen(() => focusQuery(true));
      api.onLanguageUpdated(applyLanguage);
      api.onResult(result => {
        if (!query) return;
        setResult(result.activeMatchOrdinal, result.matches);
        focusQuery(false);
      });
    }

    window.addEventListener('beforeunload', () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
    });

    focusQuery(true);
  </script>
</body>
</html>`;
}
async function getBrandColor() {
    try {
        return (await (0, brandingConfig_1.readBrandConfig)()).primaryColor;
    }
    catch {
        return DEFAULT_BRAND_COLOR;
    }
}
function createFindWindowController({ getMainWindow, getLanguage = () => 'zh', preloadPath, onCreated, }) {
    let findWindow = null;
    let latestFindRequestId = 0;
    const getLiveMainWindow = () => {
        const mainWindow = getMainWindow();
        if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed())
            return null;
        return mainWindow;
    };
    const getFindWindowBounds = (parent) => {
        const contentBounds = parent.getContentBounds();
        const displayBounds = electron_1.screen.getDisplayMatching(contentBounds).workArea;
        const minX = contentBounds.x + FIND_WINDOW_MARGIN_X;
        const targetX = contentBounds.x + contentBounds.width - FIND_WINDOW_WIDTH - FIND_WINDOW_MARGIN_X;
        const maxX = displayBounds.x + displayBounds.width - FIND_WINDOW_WIDTH;
        const targetY = contentBounds.y + FIND_WINDOW_MARGIN_Y;
        const maxY = displayBounds.y + displayBounds.height - FIND_WINDOW_HEIGHT;
        return {
            x: Math.min(Math.max(targetX, minX), maxX),
            y: Math.min(targetY, maxY),
            width: FIND_WINDOW_WIDTH,
            height: FIND_WINDOW_HEIGHT,
        };
    };
    const position = () => {
        const mainWindow = getMainWindow();
        if (!mainWindow || mainWindow.isDestroyed() || !findWindow || findWindow.isDestroyed())
            return;
        findWindow.setBounds(getFindWindowBounds(mainWindow));
    };
    const sendOpen = () => {
        const mainWindow = getLiveMainWindow();
        if (mainWindow) {
            mainWindow.webContents.send('find:open');
        }
        if (findWindow && !findWindow.isDestroyed()) {
            findWindow.webContents.send('find:open');
        }
    };
    const sendClosed = () => {
        const mainWindow = getLiveMainWindow();
        if (mainWindow) {
            mainWindow.webContents.send('find:closed');
        }
    };
    const close = (options = {}) => {
        const mainWindow = getLiveMainWindow();
        if (options.stopSearch !== false) {
            latestFindRequestId = 0;
            mainWindow?.webContents.stopFindInPage('clearSelection');
        }
        sendClosed();
        if (findWindow && !findWindow.isDestroyed()) {
            findWindow.close();
        }
        findWindow = null;
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.focus();
        }
    };
    const open = () => {
        const mainWindow = getLiveMainWindow();
        if (!mainWindow)
            return;
        if (findWindow && !findWindow.isDestroyed()) {
            position();
            findWindow.show();
            findWindow.focus();
            sendOpen();
            return;
        }
        const newFindWindow = new electron_1.BrowserWindow({
            ...getFindWindowBounds(mainWindow),
            parent: mainWindow,
            modal: false,
            frame: false,
            resizable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            skipTaskbar: true,
            show: false,
            transparent: true,
            hasShadow: false,
            backgroundColor: '#00000000',
            title: FIND_LABELS[getLanguage()].title,
            webPreferences: {
                preload: preloadPath,
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true,
                webSecurity: true,
            },
        });
        findWindow = newFindWindow;
        findWindow.setMenuBarVisibility(false);
        findWindow.on('closed', () => {
            if (findWindow === newFindWindow) {
                findWindow = null;
                latestFindRequestId = 0;
                getLiveMainWindow()?.webContents.stopFindInPage('clearSelection');
                sendClosed();
            }
        });
        findWindow.webContents.once('did-finish-load', () => {
            if (findWindow !== newFindWindow || newFindWindow.isDestroyed())
                return;
            // Settings can change while the data URL is loading; sync before the popup becomes visible.
            newFindWindow.webContents.send('desktop-client:language-updated', getLanguage());
            position();
            findWindow.show();
            findWindow.focus();
            sendOpen();
        });
        void getBrandColor().then(primaryColor => {
            if (findWindow !== newFindWindow || newFindWindow.isDestroyed())
                return;
            const url = `data:text/html;charset=utf-8,${encodeURIComponent(getFindWindowHtml(primaryColor, getLanguage()))}`;
            onCreated?.(newFindWindow, url);
            void newFindWindow.loadURL(url);
        });
    };
    const stop = () => {
        const mainWindow = getLiveMainWindow();
        latestFindRequestId = 0;
        mainWindow?.webContents.stopFindInPage('clearSelection');
    };
    const query = (text, options) => {
        const mainWindow = getLiveMainWindow();
        if (!mainWindow)
            return;
        if (!text) {
            stop();
            return;
        }
        latestFindRequestId = mainWindow.webContents.findInPage(text, options);
    };
    const handleFoundInPage = (result) => {
        if (result.requestId !== latestFindRequestId)
            return;
        if (!findWindow || findWindow.isDestroyed())
            return;
        findWindow.webContents.send('find:result', {
            requestId: result.requestId,
            activeMatchOrdinal: result.activeMatchOrdinal,
            matches: result.matches,
            selectionArea: result.selectionArea,
        });
    };
    return {
        open,
        close,
        position,
        query,
        stop,
        handleFoundInPage,
    };
}
//# sourceMappingURL=findWindow.js.map