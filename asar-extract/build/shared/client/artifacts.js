"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ARTIFACT_PREVIEW_EXPIRED_ERROR = exports.ARTIFACT_PREVIEW_UNAVAILABLE_ERROR = exports.ARTIFACT_TOO_LARGE_ERROR = exports.ARTIFACT_SCHEME = void 0;
exports.isArtifactProtocolMetadataPath = isArtifactProtocolMetadataPath;
exports.isArtifactProtocolMetadata = isArtifactProtocolMetadata;
exports.clientPreviewKind = clientPreviewKind;
exports.ARTIFACT_SCHEME = 'raccoon-artifact';
exports.ARTIFACT_TOO_LARGE_ERROR = 'ARTIFACT_TOO_LARGE';
exports.ARTIFACT_PREVIEW_UNAVAILABLE_ERROR = 'ARTIFACT_PREVIEW_UNAVAILABLE';
exports.ARTIFACT_PREVIEW_EXPIRED_ERROR = 'ARTIFACT_PREVIEW_EXPIRED';
/** Reserved producer metadata, distinct from ordinary JSON and hidden user files. */
function isArtifactProtocolMetadataPath(value) {
    const name = value.replace(/\\/g, '/').split('/').at(-1) || '';
    return (name === '.artifact-delivery.json' ||
        (name.startsWith('.') &&
            name.endsWith('.artifact.json') &&
            name.length > '.artifact.json'.length + 1));
}
function isArtifactProtocolMetadata(content) {
    const values = typeof content === 'string'
        ? [content]
        : content && typeof content === 'object' && !Array.isArray(content)
            ? ['rel_path', 'abs_path', 'absolute_path', 'path', 'uri', 'filename'].map(key => content[key])
            : [];
    return values.some(value => {
        if (typeof value !== 'string')
            return false;
        let path = value;
        if (/^(?:local-file|file):\/\//i.test(path)) {
            try {
                path = decodeURI(path);
            }
            catch {
                // Preserve malformed URI escapes as literal text.
            }
        }
        return isArtifactProtocolMetadataPath(path);
    });
}
const CODE_PREVIEW_EXTENSIONS = new Set([
    '.astro',
    '.bash',
    '.bat',
    '.c',
    '.cc',
    '.cfg',
    '.cjs',
    '.cmd',
    '.conf',
    '.cpp',
    '.cs',
    '.css',
    '.cts',
    '.cxx',
    '.dart',
    '.env',
    '.erl',
    '.ex',
    '.exs',
    '.fish',
    '.fs',
    '.fsx',
    '.go',
    '.gql',
    '.gradle',
    '.graphql',
    '.groovy',
    '.h',
    '.hh',
    '.hpp',
    '.hrl',
    '.hxx',
    '.ini',
    '.java',
    '.js',
    '.json',
    '.jsonl',
    '.jsx',
    '.kt',
    '.kts',
    '.less',
    '.log',
    '.lua',
    '.m',
    '.mjs',
    '.mm',
    '.mts',
    '.ndjson',
    '.php',
    '.pl',
    '.pm',
    '.properties',
    '.proto',
    '.ps1',
    '.py',
    '.r',
    '.rb',
    '.rs',
    '.sass',
    '.scala',
    '.scss',
    '.sh',
    '.sql',
    '.styl',
    '.svelte',
    '.swift',
    '.toml',
    '.ts',
    '.tsx',
    '.txt',
    '.vb',
    '.vue',
    '.xml',
    '.yaml',
    '.yml',
    '.zsh',
]);
const CODE_PREVIEW_FILENAMES = new Set([
    '.babelrc',
    '.editorconfig',
    '.eslintrc',
    '.gitattributes',
    '.gitignore',
    '.npmrc',
    '.prettierrc',
    '.yarnrc',
    'brewfile',
    'dockerfile',
    'fastfile',
    'gemfile',
    'jenkinsfile',
    'justfile',
    'makefile',
    'podfile',
    'procfile',
    'rakefile',
    'vagrantfile',
]);
function clientPreviewKind(name) {
    const filename = name.split(/[\\/]/).at(-1)?.toLowerCase() || '';
    const extensionStart = filename.lastIndexOf('.');
    const extension = extensionStart >= 0 ? filename.slice(extensionStart) : '';
    if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg'].includes(extension))
        return 'image';
    if (extension === '.pdf')
        return 'pdf';
    if (['.html', '.htm'].includes(extension))
        return 'html';
    if (['.csv', '.tsv'].includes(extension))
        return 'csv';
    if (['.md', '.mdx', '.markdown'].includes(extension))
        return 'markdown';
    if (['.mp4', '.webm', '.ogg', '.mov', '.avi', '.mkv'].includes(extension))
        return 'video';
    if (['.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx'].includes(extension))
        return 'office';
    if (CODE_PREVIEW_EXTENSIONS.has(extension) || CODE_PREVIEW_FILENAMES.has(filename))
        return 'code';
    return 'unsupported';
}
//# sourceMappingURL=artifacts.js.map