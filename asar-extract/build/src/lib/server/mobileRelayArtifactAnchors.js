"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildMobileRelayArtifactAnchors = buildMobileRelayArtifactAnchors;
const node_path_1 = __importDefault(require("node:path"));
function buildMobileRelayArtifactAnchors(messages) {
    const anchors = [];
    const observed = new Set();
    messages.forEach((message, arrayIndex) => {
        if (message?.role !== 'assistant')
            return;
        const messageIndex = readMessageIndex(message.messageSeq, arrayIndex);
        const contents = Array.isArray(message.contents) ? message.contents : [message];
        for (const content of contents) {
            const turnId = readIdentifier(content?.turn_id || message.turn_id);
            if (!turnId)
                continue;
            const messageType = readMessageType(content?.type || message.type);
            const messageId = readIdentifier(content?.uuid ||
                content?.messageId ||
                message.uuid ||
                message.messageId ||
                message.externalMessageId);
            for (const candidate of extractPathCandidates(messageType, content?.content)) {
                const normalized = normalizeAnchorPath(candidate.value);
                if (!normalized)
                    continue;
                const key = [
                    normalized.relativePath || '',
                    normalized.fileName.toLowerCase(),
                    turnId,
                    messageIndex,
                    candidate.strategy,
                ].join('\u0000');
                if (observed.has(key))
                    continue;
                observed.add(key);
                anchors.push({
                    ...normalized,
                    turnId,
                    ...(messageId ? { messageId } : {}),
                    messageIndex,
                    messageType,
                    strategy: candidate.strategy,
                });
            }
        }
    });
    return anchors;
}
function readMessageIndex(value, fallback) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}
function extractPathCandidates(type, content) {
    const candidates = [];
    if (type === 'change_set' && isRecord(content) && Array.isArray(content.filesPreview)) {
        for (const file of content.filesPreview) {
            const relativePath = readString(file?.relativePath || file?.relative_path);
            if (relativePath) {
                candidates.push({ value: relativePath, strategy: 'change_set_relative_path' });
            }
        }
    }
    if ((type === 'local_agent_progress' || type === 'progress') && isRecord(content)) {
        const progressPath = readString(content.path || content.relativePath || content.relative_path);
        if (progressPath)
            candidates.push({ value: progressPath, strategy: 'progress_path' });
    }
    if (type === 'file') {
        for (const value of readPathValues(content)) {
            candidates.push({ value, strategy: 'message_file_path' });
        }
    }
    if (type === 'image') {
        for (const value of readPathValues(content)) {
            candidates.push({ value, strategy: 'image_local_file' });
        }
    }
    if (type === 'generate' || type === 'text') {
        for (const value of readLocalFileUrls(content)) {
            candidates.push({ value, strategy: 'assistant_markdown_local_file' });
        }
    }
    return candidates;
}
function readLocalFileUrls(value) {
    if (typeof value !== 'string')
        return [];
    const markdownTargets = [...value.matchAll(/\]\((local-file:\/\/[^)]+)\)/g)].map(match => match[1].trim());
    if (markdownTargets.length)
        return [...new Set(markdownTargets)];
    const bareTargets = value.match(/local-file:\/\/[^\s)"'`]+/g) || [];
    return [...new Set(bareTargets)];
}
function readPathValues(value) {
    if (typeof value === 'string') {
        const localFileUrls = readLocalFileUrls(value);
        return localFileUrls.length ? localFileUrls : [value];
    }
    if (!isRecord(value))
        return [];
    return [
        value.path,
        value.relativePath,
        value.relative_path,
        value.preview_url,
        value.url,
        value.filename,
        value.file_name,
    ].flatMap(item => (typeof item === 'string' && item.trim() ? [item.trim()] : []));
}
function normalizeAnchorPath(value) {
    let normalized = value.trim();
    if (!normalized)
        return undefined;
    if (normalized.startsWith('local-file://')) {
        normalized = normalized.slice('local-file://'.length);
        try {
            normalized = decodeURI(normalized);
        }
        catch {
            return undefined;
        }
    }
    normalized = normalized.split(/[?#]/, 1)[0].replace(/\\/g, '/').replace(/^\.\//, '');
    const outputIndex = normalized.toLowerCase().lastIndexOf('/output/');
    if (outputIndex >= 0)
        normalized = normalized.slice(outputIndex + 1);
    const relativePath = normalized.startsWith('output/') && isSafeRelativePath(normalized) ? normalized : undefined;
    const fileName = node_path_1.default.posix
        .basename(relativePath || normalized)
        .normalize('NFKC')
        .replace(/[\u0000-\u001f]/g, '')
        .slice(0, 255);
    if (!fileName || fileName === '.' || fileName === '/')
        return undefined;
    return { ...(relativePath ? { relativePath } : {}), fileName };
}
function isSafeRelativePath(value) {
    return value.split('/').every(segment => Boolean(segment) && segment !== '.' && segment !== '..');
}
function readIdentifier(value) {
    const identifier = readString(value);
    return identifier?.replace(/[^a-zA-Z0-9:._-]/g, '').slice(0, 255);
}
function readMessageType(value) {
    return (readString(value)?.toLowerCase() || '').replace(/[^a-z0-9_.-]/g, '').slice(0, 64);
}
function readString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
//# sourceMappingURL=mobileRelayArtifactAnchors.js.map