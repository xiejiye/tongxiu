"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeExternalReplyStream = sanitizeExternalReplyStream;
exports.sanitizeExternalReply = sanitizeExternalReply;
const ACTION_HINT_FENCE_RE = /[“"']?```action_hint[ \t]*(?:\r?\n)?[\s\S]*?[ \t\r\n]*```[”"']?/gi;
const ACTION_HINT_XML_RE = /<action_hint\b[^>]*>[\s\S]*?<\/action_hint>/gi;
const PARTIAL_ACTION_HINT_RE = /(?:[“"']?```action_hint(?:[\s{]|$)|<action_hint\b)[\s\S]*$/i;
const RAW_OPEN_SETTINGS_ACTION_RE = /"action"\s*:\s*"open_settings"/i;
const ACTION_HINT_START_TOKENS = [
    '```action_hint',
    '“```action_hint',
    '"```action_hint',
    "'```action_hint",
    '<action_hint',
];
const MARKDOWN_IMAGE_RE = /!\[[^\]]*]\(\s*(?:<[^>\r\n]+>|[^)\r\n]+)\s*\)/g;
const OUTPUT_MARKDOWN_LINK_RE = /\[[^\]]*]\(\s*<?(?:\.\/)?output\/[^)\s>]+>?(?:\s+["'][^"']*["'])?\s*\)/gi;
const BARE_OUTPUT_PATH_RE = /(?:\.\/)?output\/[^\s)'"<>，。；！？,;!?]+/gi;
const EMPTY_ARTIFACT_LABEL_RE = /^(?:附件|文件|图片|下载|路径|附件路径|文件路径|图片路径|下载链接)\s*[:：-]?$/;
function removeWholeArtifactLines(text) {
    return text
        .replace(/^[ \t]*!\[[^\]]*]\(\s*(?:<[^>\r\n]+>|[^)\r\n]+)\s*\)[ \t]*(?:\r?\n|$)/gm, '')
        .replace(/^[ \t]*\[[^\]]*]\(\s*<?(?:\.\/)?output\/[^)\s>]+>?(?:\s+["'][^"']*["'])?\s*\)[ \t]*(?:\r?\n|$)/gim, '');
}
function removeTrailingRawActionHint(text) {
    const candidateStarts = [0];
    for (let index = 0; index < text.length; index += 1) {
        if (text[index] === '\n')
            candidateStarts.push(index + 1);
    }
    for (let index = candidateStarts.length - 1; index >= 0; index -= 1) {
        const start = candidateStarts[index];
        const candidate = text.slice(start).trim();
        if (!candidate.startsWith('{'))
            continue;
        try {
            const value = JSON.parse(candidate);
            if (value?.action === 'open_settings') {
                return text.slice(0, start);
            }
        }
        catch { }
    }
    return text;
}
function removeActionHints(text) {
    return removeTrailingRawActionHint(text
        .replace(ACTION_HINT_FENCE_RE, '')
        .replace(ACTION_HINT_XML_RE, '')
        .replace(PARTIAL_ACTION_HINT_RE, ''));
}
function lineStarts(text) {
    const starts = [0];
    for (let index = 0; index < text.length; index += 1) {
        if (text[index] === '\n')
            starts.push(index + 1);
    }
    return starts;
}
function withholdTrailingRawJson(text, final) {
    const candidates = lineStarts(text)
        .map(start => ({ start, value: text.slice(start).trim() }))
        .filter(candidate => candidate.value.startsWith('{'));
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
        const candidate = candidates[index];
        if (RAW_OPEN_SETTINGS_ACTION_RE.test(candidate.value)) {
            return text.slice(0, candidate.start);
        }
    }
    if (final)
        return text;
    const candidate = candidates.at(-1);
    if (!candidate)
        return text;
    try {
        JSON.parse(candidate.value);
        return text;
    }
    catch {
        return text.slice(0, candidate.start);
    }
}
function withholdPotentialActionHintPrefix(text) {
    const lower = text.toLowerCase();
    const maxLength = Math.max(...ACTION_HINT_START_TOKENS.map(token => token.length));
    for (let length = Math.min(lower.length, maxLength - 1); length > 0; length -= 1) {
        const suffix = lower.slice(-length);
        if (ACTION_HINT_START_TOKENS.some(token => token.startsWith(suffix))) {
            return text.slice(0, -length);
        }
    }
    return text;
}
function sanitizeExternalReplyStream(text, options = {}) {
    const withoutKnownHints = removeActionHints(text);
    const withoutRawCandidate = withholdTrailingRawJson(withoutKnownHints, options.final === true);
    return withholdPotentialActionHintPrefix(removeActionHints(withoutRawCandidate));
}
function sanitizeExternalReply(text, options = {}) {
    let cleaned = removeActionHints(text);
    cleaned = removeWholeArtifactLines(cleaned)
        .replace(MARKDOWN_IMAGE_RE, '')
        .replace(OUTPUT_MARKDOWN_LINK_RE, '')
        .replace(BARE_OUTPUT_PATH_RE, '')
        .split(/\r?\n/)
        .map(line => line.trimEnd())
        .filter(line => !EMPTY_ARTIFACT_LABEL_RE.test(line.trim()))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    if (cleaned)
        return cleaned;
    return options.hasArtifacts ? '文件已生成，请查看附件。' : '模型未返回可展示内容，请重试。';
}
//# sourceMappingURL=externalReplySanitizer.js.map