"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isFileUsableForContext = isFileUsableForContext;
exports.filterFilesForContext = filterFilesForContext;
exports.isFileUsableForAnalysisSource = isFileUsableForAnalysisSource;
exports.filterFilesForAnalysisSource = filterFilesForAnalysisSource;
const TEXT_FILE_EXTENSIONS = new Set([
    '.txt',
    '.md',
    '.markdown',
    '.json',
    '.jsonl',
    '.xml',
    '.yaml',
    '.yml',
    '.sql',
    '.log',
]);
const TABULAR_FILE_EXTENSIONS = new Set(['.csv', '.tsv', '.xls', '.xlsx']);
const OFFICE_FILE_EXTENSIONS = new Set(['.doc', '.docx', '.pdf', '.ppt', '.pptx']);
const IMAGE_FILE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif']);
function getNormalizedRelativePath(relativePath) {
    return relativePath.replaceAll('\\', '/').trim();
}
function getRelativePathSegments(relativePath) {
    return getNormalizedRelativePath(relativePath).split('/').filter(Boolean);
}
function isHiddenOrSystemPath(relativePath, allowHiddenFile) {
    const segments = getRelativePathSegments(relativePath);
    if (segments.length === 0) {
        return true;
    }
    return segments.some((segment, index) => {
        const lower = segment.toLowerCase();
        return ((segment.startsWith('.') && (!allowHiddenFile || index < segments.length - 1)) ||
            lower === 'thumbs.db' ||
            lower === 'desktop.ini' ||
            lower === '__macosx');
    });
}
function getFileExtension(relativePath) {
    const normalized = getNormalizedRelativePath(relativePath);
    const lastDotIndex = normalized.lastIndexOf('.');
    if (lastDotIndex < 0) {
        return '';
    }
    return normalized.slice(lastDotIndex).toLowerCase();
}
function getAllowedExtensionSet(context) {
    switch (context) {
        case 'analysis':
            return new Set([
                ...TEXT_FILE_EXTENSIONS,
                ...TABULAR_FILE_EXTENSIONS,
                ...OFFICE_FILE_EXTENSIONS,
                ...IMAGE_FILE_EXTENSIONS,
            ]);
        case 'ppt':
            return new Set([
                ...TEXT_FILE_EXTENSIONS,
                ...OFFICE_FILE_EXTENSIONS,
                ...IMAGE_FILE_EXTENSIONS,
            ]);
        case 'knowledge':
            return new Set([
                ...TEXT_FILE_EXTENSIONS,
                ...TABULAR_FILE_EXTENSIONS,
                ...OFFICE_FILE_EXTENSIONS,
            ]);
        case 'automation':
            return new Set([
                ...TEXT_FILE_EXTENSIONS,
                ...TABULAR_FILE_EXTENSIONS,
                ...OFFICE_FILE_EXTENSIONS,
                ...IMAGE_FILE_EXTENSIONS,
            ]);
        default:
            return new Set();
    }
}
function isFileUsableForContext(context, relativePath, options = {}) {
    if (!relativePath || isHiddenOrSystemPath(relativePath, options.allowHiddenFile === true)) {
        return false;
    }
    if (options.allowVirtualPath !== false &&
        (relativePath.startsWith('云空间/') || relativePath.startsWith('知识库/'))) {
        return true;
    }
    const extension = getFileExtension(relativePath);
    if (!extension) {
        return false;
    }
    return getAllowedExtensionSet(context).has(extension);
}
function filterFilesForContext(context, files) {
    return files.filter(file => isFileUsableForContext(context, file.relativePath));
}
function isFileUsableForAnalysisSource(relativePath) {
    return isFileUsableForContext('analysis', relativePath);
}
function filterFilesForAnalysisSource(files) {
    return filterFilesForContext('analysis', files);
}
//# sourceMappingURL=dataSourceFileTypes.js.map