"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.safeShareFileName = safeShareFileName;
exports.generateSmartSharePackageSummary = generateSmartSharePackageSummary;
exports.copySharePackageResources = copySharePackageResources;
exports.buildLocalShareHtml = buildLocalShareHtml;
const fs = __importStar(require("fs"));
const http = __importStar(require("http"));
const https = __importStar(require("https"));
const path = __importStar(require("path"));
const shareAssets_1 = require("./shareAssets");
function safeShareFileName(value, fallback) {
    const cleaned = value
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '-')
        .replace(/\s+/g, ' ')
        .slice(0, 80);
    return cleaned || fallback;
}
async function generateSmartSharePackageSummary(params, options) {
    const fallback = buildFallbackSharePackageSummary(params);
    const sourceContext = buildSharePackageSourceContext(params);
    if (!sourceContext) {
        return { summary: fallback, source: 'fallback' };
    }
    const startedAt = Date.now();
    options.log?.info?.('[local-share-summary] lightweight prompt start', {
        title: params.title,
        sourceContextLength: sourceContext.length,
        messageCount: params.messages.length,
        includesArtifact: params.messages.length === 0 && !!params.artifact,
        timeoutMs: options.timeoutMs,
    });
    try {
        const result = await options.runLightweightPrompt({
            prompt: buildSharePackageSummaryPrompt(sourceContext),
            systemPrompt: '你是一个简洁可靠的上下文摘要器。',
            workspaceLabel: 'local-share-summary',
            timeoutMs: options.timeoutMs,
            _meta: {
                purpose: 'local_share_summary',
                ...(params.sessionId ? { session_id: params.sessionId } : {}),
            },
        });
        const summary = normalizeSmartShareSummary(result.text);
        options.log?.info?.('[local-share-summary] lightweight prompt success', {
            elapsedMs: Date.now() - startedAt,
            rawOutputLength: result.text.length,
            summaryLength: summary.length,
        });
        if (!summary) {
            options.log?.warn?.('[local-share-summary] lightweight prompt empty summary', {
                elapsedMs: Date.now() - startedAt,
                rawOutputLength: result.text.length,
            });
            return { summary: fallback, source: 'fallback', error: '模型返回空摘要' };
        }
        return { summary, source: 'model' };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        options.log?.warn?.('[local-share-summary] lightweight prompt failed, fallback to truncated context', {
            elapsedMs: Date.now() - startedAt,
            error: message,
            sourceContextLength: sourceContext.length,
        });
        return { summary: fallback, source: 'fallback', error: message };
    }
}
async function copySharePackageResources(params) {
    const resourcesDir = path.join(params.stagingDir, 'resources');
    fs.mkdirSync(resourcesDir, { recursive: true });
    return (0, shareAssets_1.prepareShareAssets)({
        payload: params.payload,
        resolveLocalResource: candidate => resolveSharePackageResource({
            candidate,
            sessionId: params.sessionId,
            userDataPath: params.userDataPath,
            resolveSessionPath: params.resolveSessionPath,
            warn: params.warn,
        }),
        storeAsset: storeParams => storeZipShareAsset(resourcesDir, storeParams),
        warn: params.warn,
    });
}
function buildLocalShareHtml(params) {
    const resolveAssetSrc = (0, shareAssets_1.createShareAssetResolver)(params.resources);
    const continueUrl = `${params.deepLinkProtocol}://local-agent?id=${encodeURIComponent(params.sessionId)}`;
    const downloadUrl = params.clientDownloadUrl;
    const hasMessages = params.messages.length > 0;
    const isReportShare = !!params.artifact && !hasMessages;
    const messageHtml = params.messages
        .map((message, index) => {
        const role = message?.role === 'user' ? '我' : '浣熊';
        const roleClass = message?.role === 'user' ? 'user' : 'assistant';
        return `<article class="message-row ${roleClass}">
        <section class="message">
          <div class="role"><span>${escapeHtml(role)}</span><time>第 ${index + 1} 条</time></div>
          <div class="markdown">${renderShareMarkdown(messageToText(message), resolveAssetSrc)}</div>
        </section>
      </article>`;
    })
        .join('\n');
    const artifactHtml = params.artifact
        ? `<section class="panel artifact ${isReportShare ? 'report' : ''}"><h2>${isReportShare ? '报告内容' : '本次产物'}</h2><h3>${escapeHtml(params.artifact.title || '产物')}</h3>${renderArtifactContent(params.artifact.content, resolveAssetSrc)}</section>`
        : '';
    const conversationHtml = hasMessages
        ? `<h2 class="section-title">完整对话</h2>
    <div class="conversation">
      ${messageHtml}
    </div>`
        : '';
    const resourceHtml = params.resources.length
        ? `<section class="panel resources"><h2>资源文件</h2><ul>${params.resources
            .map(resource => `<li><a href="resources/${encodeURIComponent(resource.name)}">${escapeHtml(resource.name)}</a></li>`)
            .join('')}</ul></section>`
        : '';
    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(params.title)}</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #202124; background: #f4f5f2; }
    main { max-width: 980px; margin: 0 auto; padding: 28px 20px 128px; }
    header { display: flex; flex-direction: column; align-items: flex-start; gap: 18px; margin: 0 0 24px; padding: 0 0 20px; border-bottom: 1px solid #e1e4dc; }
    h1 { margin: 0; max-width: 720px; font-size: 26px; line-height: 1.25; letter-spacing: 0; }
    h2 { margin: 0 0 14px; font-size: 17px; line-height: 1.35; }
    h3 { margin: -6px 0 12px; font-size: 14px; font-weight: 500; color: #687066; }
    .meta { margin-top: 8px; color: #687066; font-size: 13px; }
    .continue-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; display: flex; justify-content: center; padding: 20px 20px max(20px, env(safe-area-inset-bottom)); }
    .continue-stack { display: flex; flex-direction: column; align-items: center; gap: 12px; width: min(420px, 100%); }
    .continue { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 54px; min-width: 260px; padding: 0 36px; border: none; border-radius: 16px; background: linear-gradient(135deg, #6366f1, #8b5cf6, #a855f7); color: white; font-size: 17px; font-weight: 700; letter-spacing: 0.02em; text-decoration: none; white-space: nowrap; box-shadow: 0 8px 28px rgba(99, 102, 241, 0.35), 0 2px 8px rgba(139, 92, 246, 0.2); transition: transform 0.18s cubic-bezier(.4,0,.2,1), box-shadow 0.18s cubic-bezier(.4,0,.2,1), filter 0.18s ease; cursor: pointer; }
    .continue::after { content: "→"; font-size: 18px; opacity: 0.9; transition: transform 0.18s ease; }
    .continue:hover::after { transform: translateX(3px); }
    .continue.is-opening { pointer-events: none; filter: brightness(0.92); }
    .continue.is-opening::after { content: ""; width: 16px; height: 16px; border: 2.5px solid rgba(255,255,255,0.3); border-top-color: white; border-radius: 999px; animation: spin 0.72s linear infinite; }
    .continue:hover { transform: translateY(-2px); box-shadow: 0 14px 36px rgba(99, 102, 241, 0.42), 0 4px 12px rgba(139, 92, 246, 0.25); }
    .continue:active { transform: translateY(0); box-shadow: 0 4px 16px rgba(99, 102, 241, 0.3); }
    .download-fallback { display: none; align-items: center; justify-content: center; gap: 6px; color: #6366f1; font-size: 13px; font-weight: 500; text-decoration: none; padding: 8px 16px; border-radius: 10px; background: rgba(99, 102, 241, 0.08); transition: background 0.15s ease, color 0.15s ease; }
    .download-fallback.is-visible { display: inline-flex; }
    .download-fallback:hover { color: #4f46e5; background: rgba(99, 102, 241, 0.14); text-decoration: none; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .section-title { margin: 26px 0 12px; color: #4b514a; font-size: 13px; font-weight: 600; letter-spacing: 0; }
    .conversation { display: flex; flex-direction: column; gap: 14px; }
    .message-row { display: flex; }
    .message-row.user { justify-content: flex-end; }
    .message-row.assistant { justify-content: flex-start; }
    .message { width: min(760px, 88%); border: 1px solid #e0e4dc; border-radius: 8px; padding: 14px 16px; background: white; box-shadow: 0 1px 2px rgba(20, 27, 20, 0.04); }
    .message-row.user .message { border-color: #caddeb; background: #f1f7fb; }
    .role { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; font-size: 12px; font-weight: 600; color: #215f47; }
    .role time { flex: none; font-weight: 400; color: #8a9088; }
    .panel { margin: 18px 0; border: 1px solid #e0e4dc; border-radius: 8px; background: white; padding: 16px; box-shadow: 0 1px 2px rgba(20, 27, 20, 0.04); }
    .markdown { font-size: 14px; line-height: 1.68; word-break: break-word; }
    .markdown > *:first-child { margin-top: 0; }
    .markdown > *:last-child { margin-bottom: 0; }
    .markdown p { margin: 0 0 10px; }
    .markdown h3, .markdown h4, .markdown h5 { margin: 16px 0 8px; line-height: 1.35; }
    .markdown h3 { font-size: 18px; }
    .markdown h4 { font-size: 16px; }
    .markdown h5 { font-size: 15px; }
    .markdown pre { overflow-x: auto; margin: 12px 0; padding: 12px; border-radius: 7px; background: #f6f8fa; font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .markdown code { border-radius: 4px; background: #eef1eb; padding: 1px 4px; font: 0.92em ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .markdown pre code { background: transparent; padding: 0; }
    .markdown blockquote { margin: 10px 0; padding-left: 12px; border-left: 3px solid #d5ddd3; color: #58615a; }
    .markdown ul, .markdown ol { margin: 8px 0 12px; padding-left: 22px; }
    .markdown li { margin: 3px 0; }
    .markdown img { display: block; max-width: 100%; height: auto; margin: 12px 0; border: 1px solid #e0e4dc; border-radius: 8px; background: white; }
    .artifact.report { padding: 24px; }
    .artifact.report > h2 { color: #4b514a; font-size: 13px; }
    .artifact.report > h3 { margin-bottom: 18px; color: #202124; font-size: 20px; font-weight: 600; }
    .share-image { margin: 16px 0 22px; }
    .share-image img { display: block; max-width: 100%; height: auto; border: 1px solid #e0e4dc; border-radius: 8px; background: white; }
    .table-wrap { overflow-x: auto; margin: 12px 0 18px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { border: 1px solid #e0e4dc; padding: 8px 10px; text-align: left; vertical-align: top; }
    th { background: #f6f8f4; font-weight: 600; }
    .file-note { margin: 8px 0; color: #687066; font-size: 13px; }
    ul { margin: 0; padding-left: 20px; }
    a { color: #215f47; }
    @media (max-width: 640px) {
      main { padding: 20px 14px 124px; }
      header { margin-bottom: 20px; padding-bottom: 18px; }
      h1 { font-size: 22px; }
      .continue-bar { padding: 16px 14px max(16px, env(safe-area-inset-bottom)); }
      .continue { width: 100%; min-width: 0; border-radius: 14px; }
      .message { width: 100%; }
    }
  </style>
</head>
<body>
  <main>
    <header>
      <div>
        <h1>${escapeHtml(params.title)}</h1>
        <div class="meta">${isReportShare ? '本地报告分享' : '本地对话分享'} · ${escapeHtml(new Date().toLocaleString('zh-CN'))}</div>
      </div>
    </header>
    ${artifactHtml}
    ${conversationHtml}
    ${resourceHtml}
  </main>
  <div class="continue-bar">
    <div class="continue-stack">
      <a id="continue-chat" class="continue" href="${escapeHtml(continueUrl)}">继续聊</a>
      <a id="download-client" class="download-fallback" href="${escapeHtml(downloadUrl)}" target="_blank" rel="noopener noreferrer">没有客户端？下载商汤小浣熊</a>
    </div>
  </div>
  <script>
    (function () {
      var link = document.getElementById('continue-chat');
      var downloadLink = document.getElementById('download-client');
      if (!link) return;
      var downloadUrl = ${JSON.stringify(downloadUrl)};
      var deepLink = link.href;
      if (window.location.protocol === 'file:') {
        var packagePath = window.location.href || decodeURIComponent(window.location.pathname || '');
        if (packagePath) {
          deepLink = '${params.deepLinkProtocol}://local-agent-import?packagePath=' + encodeURIComponent(packagePath);
          link.href = deepLink;
        }
      }
      var openedClient = false;
      var fallbackTimer = null;
      var markOpened = function () {
        openedClient = true;
        if (fallbackTimer) window.clearTimeout(fallbackTimer);
      };
      window.addEventListener('pagehide', markOpened);
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) markOpened();
      });
      link.addEventListener('click', function (event) {
        event.preventDefault();
        openedClient = false;
        link.classList.add('is-opening');
        link.textContent = '正在打开客户端';
        window.location.href = deepLink;
        fallbackTimer = window.setTimeout(function () {
          if (openedClient || document.hidden) return;
          if (downloadLink) downloadLink.classList.add('is-visible');
          link.classList.remove('is-opening');
          link.textContent = '继续聊';
        }, 3600);
      });
    })();
  </script>
</body>
</html>`;
}
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
function messageToText(message) {
    if (!message)
        return '';
    if (Array.isArray(message.contents)) {
        return message.contents.map((item) => messageToText(item)).join('\n\n');
    }
    const content = message.content;
    if (typeof content === 'string')
        return content;
    if (content == null)
        return '';
    return JSON.stringify(content, null, 2);
}
function normalizeShareMarkdownSource(value) {
    return String(value ?? '')
        .replace(/<span\b[^>]*>\s*\(AI生成\)\s*<\/span>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<strong\b[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
        .replace(/<b\b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**')
        .replace(/<em\b[^>]*>([\s\S]*?)<\/em>/gi, '*$1*')
        .replace(/<i\b[^>]*>([\s\S]*?)<\/i>/gi, '*$1*')
        .replace(/<\/?[^>]+>/g, '')
        .trim();
}
function renderShareInlineMarkdown(value, resolveAssetSrc) {
    return escapeHtml(value)
        .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_match, alt, src) => `<img src="${escapeHtml(resolveAssetSrc?.(src) || src)}" alt="${alt}" loading="lazy" />`)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label, href) => `<a href="${escapeHtml(resolveAssetSrc?.(href) || href)}" target="_blank" rel="noreferrer">${label}</a>`);
}
function renderShareMarkdown(value, resolveAssetSrc) {
    const lines = normalizeShareMarkdownSource(value).replace(/\r\n/g, '\n').split('\n');
    const html = [];
    let paragraph = [];
    let listItems = [];
    let orderedListItems = [];
    let codeLines = [];
    let inCodeBlock = false;
    const flushParagraph = () => {
        if (!paragraph.length)
            return;
        html.push(`<p>${paragraph.map(line => renderShareInlineMarkdown(line, resolveAssetSrc)).join('<br />')}</p>`);
        paragraph = [];
    };
    const flushList = () => {
        if (listItems.length) {
            html.push(`<ul>${listItems.map(item => `<li>${item}</li>`).join('')}</ul>`);
            listItems = [];
        }
        if (orderedListItems.length) {
            html.push(`<ol>${orderedListItems.map(item => `<li>${item}</li>`).join('')}</ol>`);
            orderedListItems = [];
        }
    };
    const flushCode = () => {
        if (!codeLines.length)
            return;
        html.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = [];
    };
    const isTableDivider = (line) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
    const isTableRow = (line) => line.includes('|') && /^\s*\|?.+\|.+\|?\s*$/.test(line);
    const splitTableRow = (line) => line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map(cell => cell.trim());
    const renderTableAt = (start) => {
        if (start + 1 >= lines.length ||
            !isTableRow(lines[start]) ||
            !isTableDivider(lines[start + 1])) {
            return start;
        }
        flushParagraph();
        flushList();
        const headers = splitTableRow(lines[start]);
        const rows = [];
        let cursor = start + 2;
        while (cursor < lines.length && isTableRow(lines[cursor])) {
            rows.push(splitTableRow(lines[cursor]));
            cursor += 1;
        }
        html.push(`<div class="table-wrap"><table><thead><tr>${headers
            .map(header => `<th>${renderShareInlineMarkdown(header, resolveAssetSrc)}</th>`)
            .join('')}</tr></thead><tbody>${rows
            .map(row => `<tr>${headers
            .map((_header, index) => `<td>${renderShareInlineMarkdown(row[index] || '', resolveAssetSrc)}</td>`)
            .join('')}</tr>`)
            .join('')}</tbody></table></div>`);
        return cursor - 1;
    };
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const trimmed = line.trim();
        if (/^```/.test(trimmed)) {
            if (inCodeBlock) {
                flushCode();
                inCodeBlock = false;
            }
            else {
                flushParagraph();
                flushList();
                inCodeBlock = true;
            }
            continue;
        }
        if (!inCodeBlock && isTableRow(line) && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
            i = renderTableAt(i);
            continue;
        }
        if (inCodeBlock) {
            codeLines.push(line);
            continue;
        }
        if (!trimmed) {
            flushParagraph();
            flushList();
            continue;
        }
        const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
            flushParagraph();
            flushList();
            const level = headingMatch[1].length + 2;
            html.push(`<h${level}>${renderShareInlineMarkdown(headingMatch[2], resolveAssetSrc)}</h${level}>`);
            continue;
        }
        const unorderedMatch = trimmed.match(/^[-*]\s+(.+)$/);
        if (unorderedMatch) {
            flushParagraph();
            if (orderedListItems.length)
                flushList();
            listItems.push(renderShareInlineMarkdown(unorderedMatch[1], resolveAssetSrc));
            continue;
        }
        const orderedMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
        if (orderedMatch) {
            flushParagraph();
            if (listItems.length)
                flushList();
            orderedListItems.push(renderShareInlineMarkdown(orderedMatch[1], resolveAssetSrc));
            continue;
        }
        const quoteMatch = trimmed.match(/^>\s*(.+)$/);
        if (quoteMatch) {
            flushParagraph();
            flushList();
            html.push(`<blockquote>${renderShareInlineMarkdown(quoteMatch[1], resolveAssetSrc)}</blockquote>`);
            continue;
        }
        paragraph.push(line);
    }
    flushParagraph();
    flushList();
    flushCode();
    return html.join('\n') || '<p>暂无内容</p>';
}
function renderShareImage(src, alt = '', resolveAssetSrc) {
    const imageSrc = String(src || '').trim();
    if (!imageSrc)
        return '';
    return `<figure class="share-image"><img src="${escapeHtml(resolveAssetSrc?.(imageSrc) || imageSrc)}" alt="${escapeHtml(alt || '图表')}" loading="lazy" /></figure>`;
}
function renderArtifactContent(content, resolveAssetSrc) {
    const blocks = Array.isArray(content) ? content : [{ type: 'text', content }];
    const html = blocks
        .map((block) => {
        const type = String(block?.type || '').toLowerCase();
        if (type === 'plot' || type === 'image') {
            return renderShareImage(block?.url || block?.content, block?.title || '图表', resolveAssetSrc);
        }
        if (type === 'text' || type === 'markdown' || !type) {
            return `<div class="markdown">${renderShareMarkdown(block?.content ?? block, resolveAssetSrc)}</div>`;
        }
        if (type === 'file') {
            const text = typeof block?.content === 'string' ? block.content : block?.content?.filename;
            return text ? `<p class="file-note">${escapeHtml(text)}</p>` : '';
        }
        return '';
    })
        .filter(Boolean)
        .join('\n');
    return html || '<div class="markdown"><p>暂无内容</p></div>';
}
function artifactToSummaryText(artifact) {
    if (!artifact)
        return '';
    const blocks = Array.isArray(artifact.content)
        ? artifact.content
        : [{ type: 'text', content: artifact.content }];
    const text = blocks
        .map((block) => {
        const type = String(block?.type || '').toLowerCase();
        if (type === 'text' || type === 'markdown' || !type) {
            return messageToText({ content: block?.content ?? block }).trim();
        }
        return '';
    })
        .filter(Boolean)
        .join('\n\n');
    return [`报告标题: ${artifact.title || '未命名报告'}`, text].filter(Boolean).join('\n\n');
}
function buildSharePackageSourceContext(params) {
    const turns = params.messages
        .map((message) => {
        const role = message?.role === 'user' ? '用户' : '助手';
        const text = messageToText(message).trim();
        if (!text)
            return '';
        return `${role}: ${text}`;
    })
        .filter(Boolean)
        .join('\n\n');
    const reportText = params.messages.length === 0 ? artifactToSummaryText(params.artifact) : '';
    const raw = `分享标题: ${params.title}\n\n${turns || reportText}`.trim();
    const maxLength = 24000;
    if (raw.length <= maxLength) {
        return raw;
    }
    return `${raw.slice(0, maxLength)}\n\n[原始上下文因内容过长已截断，完整内容请查看分享包 index.html]`;
}
function buildFallbackSharePackageSummary(params) {
    const raw = buildSharePackageSourceContext(params);
    const maxLength = 2000;
    if (raw.length <= maxLength) {
        return raw;
    }
    return `${raw.slice(0, maxLength)}\n\n[摘要生成失败，已回退为截断上下文；完整内容请查看分享包 index.html]`;
}
function normalizeSmartShareSummary(text) {
    return String(text || '')
        .replace(/^```(?:markdown|md|text)?\s*/i, '')
        .replace(/```$/i, '')
        .replace(/^#+\s*上下文摘要\s*/i, '')
        .replace(/^上下文摘要[:：]?\s*/i, '')
        .replace(/^本次对话(?:的)?主题是(?:围绕)?[^\n。；;]{0,80}[。；;]\s*/i, '')
        .replace(/^用户(?:希望|需要|想要|要求)[^\n。；;]{0,120}[。；;]\s*/i, '')
        .trim();
}
function buildSharePackageSummaryPrompt(sourceContext) {
    return [
        '你要为一个“本地对话分享包”生成继续对话用的上下文摘要。',
        '这个摘要会被导入到接收方自己的新本地会话中，帮助模型接着聊；接收方仍可在 HTML 中查看完整原文。',
        '',
        '要求：',
        '1. 用中文输出，最多 500 字；能说清楚就更短。',
        '2. 直接提炼可继承内容：核心结论、关键数据、策略建议、约束和下一步。不要解释你在摘要什么。',
        '3. 输出要结构化，可以使用 2-5 条短项目符号；不要用 Markdown 标题、表格、代码块或 JSON。',
        '4. 不要写“缺少上下文/没有提供/无法确认”等缺失说明；如果信息少，就只写已经能确定的内容。',
        '5. 如果原文有具体数字、排名、口径、文件路径、产品决策或待办，不要遗漏关键项。',
        '6. 对报告分享，要从报告正文中提炼业务结论和关键数据，不要只复述标题。',
        '7. 不要添加客套话，不要调用任何工具或 skill，只根据下面提供的文本生成摘要。',
        '',
        '原始对话上下文如下：',
        sourceContext,
    ].join('\n');
}
function downloadRemoteShareResource(url, destination, redirects = 0) {
    return new Promise((resolve, reject) => {
        const client = url.startsWith('https:') ? https : http;
        const request = client.get(url, response => {
            const status = response.statusCode || 0;
            const location = response.headers.location;
            if (status >= 300 && status < 400 && location && redirects < 3) {
                response.resume();
                const nextUrl = new URL(location, url).toString();
                downloadRemoteShareResource(nextUrl, destination, redirects + 1).then(resolve, reject);
                return;
            }
            if (status < 200 || status >= 300) {
                response.resume();
                reject(new Error(`HTTP ${status}`));
                return;
            }
            const chunks = [];
            let size = 0;
            const maxSize = 30 * 1024 * 1024;
            response.on('data', chunk => {
                size += chunk.length;
                if (size > maxSize) {
                    request.destroy(new Error('远程资源超过 30MB'));
                    return;
                }
                chunks.push(chunk);
            });
            response.on('end', () => {
                fs.writeFileSync(destination, Buffer.concat(chunks));
                resolve();
            });
            response.on('error', reject);
        });
        request.setTimeout(15000, () => request.destroy(new Error('远程资源下载超时')));
        request.on('error', reject);
    });
}
function resolveSharePackageResource(params) {
    try {
        let resolvedPath = params.candidate;
        if (/^https?:\/\//i.test(resolvedPath) || /^data:/i.test(resolvedPath)) {
            return null;
        }
        if (resolvedPath.startsWith('sandbox:')) {
            resolvedPath = path.join(params.userDataPath, 'mnt', params.sessionId, resolvedPath.replace(/^sandbox:\/?/, ''));
        }
        else if (resolvedPath.startsWith('local-file://')) {
            resolvedPath = localFileUrlToPath(resolvedPath);
        }
        try {
            resolvedPath = decodeURIComponent(resolvedPath);
        }
        catch {
            /* keep raw path */
        }
        resolvedPath = params.resolveSessionPath(params.sessionId, resolvedPath);
        if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
            params.warn?.('分享资源本地文件不存在，跳过', params.candidate, resolvedPath);
            return null;
        }
        return resolvedPath;
    }
    catch (error) {
        params.warn?.('解析分享包资源失败:', params.candidate, error);
        return null;
    }
}
function localFileUrlToPath(value) {
    const rawPath = value.replace(/^local-file:\/\//, '');
    if (/^[A-Za-z]:[\\/]/.test(rawPath)) {
        return rawPath;
    }
    if (/^\/[A-Za-z]:[\\/]/.test(rawPath)) {
        return rawPath.slice(1);
    }
    const url = new URL(value);
    const pathname = decodeURI(url.pathname);
    if (/^[A-Za-z]$/.test(url.hostname)) {
        return `${url.hostname}:${pathname}`;
    }
    return url.hostname ? `/${url.hostname}${pathname}` : pathname;
}
async function storeZipShareAsset(resourcesDir, { candidate, input, fileName }) {
    const destination = path.join(resourcesDir, fileName);
    if (input.type === 'local') {
        fs.copyFileSync(input.path, destination);
        return {
            name: fileName,
            source: input.path,
            original: candidate,
            sharedSrc: `resources/${encodeURIComponent(fileName)}`,
        };
    }
    await downloadRemoteShareResource(input.url, destination);
    return {
        name: fileName,
        source: input.url,
        original: candidate,
        sharedSrc: `resources/${encodeURIComponent(fileName)}`,
    };
}
//# sourceMappingURL=sharePackage.js.map