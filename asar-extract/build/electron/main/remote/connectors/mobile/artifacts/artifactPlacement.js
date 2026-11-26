"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveArtifactPlacement = resolveArtifactPlacement;
exports.artifactPlacementRequest = artifactPlacementRequest;
exports.artifactPlacementMatches = artifactPlacementMatches;
const node_path_1 = __importDefault(require("node:path"));
function resolveArtifactPlacement(relativePath, operationId, anchors = []) {
    const normalizedPath = normalizePath(relativePath);
    const fileName = node_path_1.default.posix.basename(normalizedPath).toLowerCase();
    const exactPathMatches = anchors.filter(anchor => anchor.relativePath && normalizePath(anchor.relativePath) === normalizedPath);
    const matches = exactPathMatches.length
        ? exactPathMatches
        : anchors.filter(anchor => anchor.fileName.toLowerCase() === fileName);
    const turnIds = [...new Set(matches.map(anchor => anchor.turnId).filter(Boolean))];
    const metadata = {
        strategy: matches[0]?.strategy || '',
        matched_relative_path: matches.length ? normalizedPath : '',
        operation_id: operationId,
        ...(turnIds.length > 1
            ? {
                candidate_turn_ids: turnIds.slice(0, 20),
                candidate_turn_count: turnIds.length,
            }
            : {}),
    };
    if (turnIds.length !== 1) {
        return {
            sourceMessageIndex: -1,
            confidence: turnIds.length > 1 ? 'ambiguous' : 'none',
            metadata,
        };
    }
    const anchor = matches.find(candidate => candidate.turnId === turnIds[0]);
    return {
        sourceTurnId: anchor.turnId,
        ...(anchor.messageId ? { sourceMessageId: anchor.messageId } : {}),
        sourceMessageIndex: anchor.messageIndex,
        sourceMessageType: anchor.messageType,
        confidence: 'exact',
        metadata,
    };
}
function artifactPlacementRequest(placement) {
    return {
        source_turn_id: placement.sourceTurnId || '',
        source_message_id: placement.sourceMessageId || '',
        source_message_index: placement.sourceMessageIndex,
        source_message_type: placement.sourceMessageType || '',
        placement_confidence: placement.confidence,
        placement_metadata: placement.metadata,
    };
}
function artifactPlacementMatches(placement, candidate) {
    return Boolean(placement && candidate) && canonicalJson(placement) === canonicalJson(candidate);
}
function normalizePath(value) {
    return value.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}
function canonicalJson(value) {
    if (value === undefined)
        return 'null';
    if (value === null || typeof value !== 'object')
        return JSON.stringify(value) ?? 'null';
    if (Array.isArray(value))
        return `[${value.map(canonicalJson).join(',')}]`;
    const record = value;
    return `{${Object.keys(record)
        .filter(key => record[key] !== undefined)
        .sort()
        .map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
        .join(',')}}`;
}
//# sourceMappingURL=artifactPlacement.js.map