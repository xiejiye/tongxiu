"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeRemoteSelections = normalizeRemoteSelections;
exports.selectWecomRemoteSelections = selectWecomRemoteSelections;
const REMOTE_PROVIDERS = new Set(['lark', 'dingtalk', 'wecom']);
const REMOTE_KINDS = new Set([
    'doc',
    'docx',
    'sheet',
    'bitable',
    'file',
    'drive_file',
    'disk_file',
]);
function normalizeRemoteSelections(value) {
    if (!Array.isArray(value))
        return [];
    return value.map((item) => {
        const provider = String(item?.remoteProvider || '').trim();
        const kind = String(item?.remoteKind || '').trim();
        return {
            sourceId: String(item?.sourceId || '').trim(),
            relativePath: String(item?.relativePath || '').trim(),
            remoteUrl: item?.remoteUrl ? String(item.remoteUrl).trim() : undefined,
            remoteToken: item?.remoteToken ? String(item.remoteToken).trim() : undefined,
            remoteKind: REMOTE_KINDS.has(kind)
                ? kind
                : undefined,
            remoteProvider: REMOTE_PROVIDERS.has(provider)
                ? provider
                : undefined,
            remoteId: item?.remoteId ? String(item.remoteId).trim() : undefined,
            remoteContainerId: item?.remoteContainerId
                ? String(item.remoteContainerId).trim()
                : undefined,
            searchText: item?.searchText ? String(item.searchText).trim() : undefined,
        };
    });
}
function selectWecomRemoteSelections(relativePaths, selections) {
    const requestedPaths = new Set(relativePaths);
    const matching = selections.filter(item => item.remoteProvider === 'wecom' && requestedPaths.has(item.relativePath));
    return [
        ...new Map(matching.map(item => [item.remoteId || item.remoteUrl || item.relativePath, item])).values(),
    ];
}
//# sourceMappingURL=remoteDataSourceSelection.js.map