"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOCAL_AGENT_WORKSPACE_HTML_WRITE_LIMIT = void 0;
exports.hashWorkspaceFileContent = hashWorkspaceFileContent;
exports.isControlledRoadmapHtmlContent = isControlledRoadmapHtmlContent;
exports.isRoadmapHtmlContent = isRoadmapHtmlContent;
exports.requiresControlledArtifactWrite = requiresControlledArtifactWrite;
exports.writeLocalAgentWorkspaceHtmlFile = writeLocalAgentWorkspaceHtmlFile;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
exports.LOCAL_AGENT_WORKSPACE_HTML_WRITE_LIMIT = 16 * 1024 * 1024;
const inFlightWrites = new Map();
function hashWorkspaceFileContent(content) {
    return (0, node_crypto_1.createHash)('sha256').update(content).digest('hex');
}
function isSha256(value) {
    return /^[a-f0-9]{64}$/i.test(value);
}
function isHtmlFilePath(filePath) {
    return ['.html', '.htm'].includes(node_path_1.default.extname(filePath).toLowerCase());
}
function isControlledRoadmapHtmlContent(content) {
    if (!content || /<(?:base|embed|iframe|object|template)\b/i.test(content))
        return false;
    if (/\son[a-z]+\s*=/i.test(content) || /<script\b[^>]*\bsrc\s*=/i.test(content))
        return false;
    if (/<meta\b[^>]*\bhttp-equiv\s*=\s*["']?refresh/i.test(content))
        return false;
    const requiredPatterns = [
        /<meta\b(?=[^>]*\bname\s*=\s*["']generator["'])(?=[^>]*\bcontent\s*=\s*["']Box Agent Roadmap Artifact v1["'])[^>]*>/i,
        /<meta\b(?=[^>]*\bname\s*=\s*["']box-agent-artifact-layout-id["'])(?=[^>]*\bcontent\s*=\s*["']roadmap-swimlane-v1["'])[^>]*>/i,
        /<meta\b(?=[^>]*\bname\s*=\s*["']box-agent-artifact-version["'])(?=[^>]*\bcontent\s*=\s*["']1["'])[^>]*>/i,
        /<body\b(?=[^>]*\bdata-artifact-kind\s*=\s*["']roadmap["'])(?=[^>]*\bdata-layout-id\s*=\s*["']roadmap-swimlane-v1["'])(?=[^>]*\bdata-schema-version\s*=\s*["']1["'])(?=[^>]*\bdata-geometry-version\s*=\s*["']1["'])(?=[^>]*\bdata-renderer-version\s*=\s*["']1["'])[^>]*>/i,
    ];
    if (!requiredPatterns.every(pattern => pattern.test(content)))
        return false;
    const openingScriptCount = content.match(/<script\b/gi)?.length || 0;
    const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    const runtimeIds = new Set();
    let documentCount = 0;
    let matchedScriptCount = 0;
    for (const match of content.matchAll(scriptPattern)) {
        matchedScriptCount += 1;
        const attributes = match[1];
        const body = match[2];
        const type = attributes.match(/\btype\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
        if (type === 'application/json') {
            if (/\bid\s*=\s*["']deck-document["']/i.test(attributes)) {
                documentCount += 1;
                try {
                    JSON.parse(body.trim());
                }
                catch {
                    return false;
                }
            }
            continue;
        }
        const runtimeId = attributes.match(/\bdata-roadmap-runtime\s*=\s*["']([^"']+)["']/i)?.[1];
        if (!runtimeId ||
            !['contract-core', 'geometry-core', 'editor'].includes(runtimeId) ||
            runtimeIds.has(runtimeId)) {
            return false;
        }
        runtimeIds.add(runtimeId);
    }
    return matchedScriptCount === openingScriptCount && documentCount === 1 && runtimeIds.size === 3;
}
function isRoadmapHtmlContent(content) {
    if (!content)
        return false;
    return (/<meta\b(?=[^>]*\bname\s*=\s*["']box-agent-artifact-layout-id["'])(?=[^>]*\bcontent\s*=\s*["']roadmap-swimlane-v1["'])[^>]*>/i.test(content) || /<body\b(?=[^>]*\bdata-artifact-kind\s*=\s*["']roadmap["'])[^>]*>/i.test(content));
}
function requiresControlledArtifactWrite(currentContent, nextContent) {
    return isRoadmapHtmlContent(currentContent) || isRoadmapHtmlContent(nextContent);
}
async function performWorkspaceHtmlWrite(params) {
    const { targetPath, content, expectedSha256 } = params;
    const maxBytes = params.maxBytes ?? exports.LOCAL_AGENT_WORKSPACE_HTML_WRITE_LIMIT;
    if (!isHtmlFilePath(targetPath)) {
        throw new Error('workspace file is not HTML');
    }
    if (typeof content !== 'string') {
        throw new Error('HTML content must be a string');
    }
    if (!isSha256(expectedSha256)) {
        throw new Error('expectedSha256 is required');
    }
    const nextContent = Buffer.from(content, 'utf8');
    if (nextContent.byteLength > maxBytes) {
        throw new Error(`HTML content exceeds ${maxBytes} bytes`);
    }
    const stats = await promises_1.default.stat(targetPath);
    if (!stats.isFile()) {
        throw new Error('workspace path is not a file');
    }
    if (stats.size > maxBytes) {
        throw new Error(`existing HTML exceeds ${maxBytes} bytes`);
    }
    const currentContent = await promises_1.default.readFile(targetPath);
    const currentSha256 = hashWorkspaceFileContent(currentContent);
    if (currentSha256 !== expectedSha256.toLowerCase()) {
        return {
            ok: false,
            code: 'conflict',
            error: 'HTML file changed outside the editor',
            currentSha256,
        };
    }
    const temporaryPath = node_path_1.default.join(node_path_1.default.dirname(targetPath), `.${node_path_1.default.basename(targetPath)}.${process.pid}.${(0, node_crypto_1.randomUUID)()}.tmp`);
    try {
        await promises_1.default.writeFile(temporaryPath, nextContent, { mode: stats.mode });
        await promises_1.default.rename(temporaryPath, targetPath);
    }
    finally {
        await promises_1.default.rm(temporaryPath, { force: true }).catch(() => undefined);
    }
    const savedStats = await promises_1.default.stat(targetPath);
    return {
        ok: true,
        size: nextContent.byteLength,
        sha256: hashWorkspaceFileContent(nextContent),
        modifiedAt: savedStats.mtime.toISOString(),
    };
}
function writeLocalAgentWorkspaceHtmlFile(params) {
    const lockKey = node_path_1.default.resolve(params.targetPath);
    const previousWrite = inFlightWrites.get(lockKey);
    const nextWrite = (previousWrite ? previousWrite.catch(() => undefined) : Promise.resolve()).then(() => performWorkspaceHtmlWrite(params));
    inFlightWrites.set(lockKey, nextWrite);
    return nextWrite.finally(() => {
        if (inFlightWrites.get(lockKey) === nextWrite) {
            inFlightWrites.delete(lockKey);
        }
    });
}
//# sourceMappingURL=localAgentWorkspaceHtml.js.map