"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getArtifactFileOpenerDefinitions = getArtifactFileOpenerDefinitions;
exports.getDirectoryOpenerDefinitions = getDirectoryOpenerDefinitions;
const node_path_1 = require("node:path");
const SYSTEM_OPENERS = {
    darwin: { id: 'system', label: '访达', kind: 'file-manager' },
    linux: { id: 'system', label: '文件管理器', kind: 'file-manager' },
    win32: { id: 'system', label: '文件资源管理器', kind: 'file-manager' },
};
const MAC_OPENERS = [
    { id: 'vscode', label: 'VS Code', kind: 'editor', macAppName: 'Visual Studio Code' },
    { id: 'cursor', label: 'Cursor', kind: 'editor', macAppName: 'Cursor' },
    { id: 'zed', label: 'Zed', kind: 'editor', macAppName: 'Zed' },
    { id: 'terminal', label: '终端', kind: 'terminal', macAppName: 'Terminal' },
    { id: 'iterm2', label: 'iTerm2', kind: 'terminal', macAppName: 'iTerm' },
    { id: 'ghostty', label: 'Ghostty', kind: 'terminal', macAppName: 'Ghostty' },
    { id: 'warp', label: 'Warp', kind: 'terminal', macAppName: 'Warp' },
    { id: 'xcode', label: 'Xcode', kind: 'editor', macAppName: 'Xcode' },
    {
        id: 'android-studio',
        label: 'Android Studio',
        kind: 'editor',
        macAppName: 'Android Studio',
    },
    {
        id: 'sublime-text',
        label: 'Sublime Text',
        kind: 'editor',
        macAppName: 'Sublime Text',
    },
];
const WINDOWS_OPENERS = [
    { id: 'vscode', label: 'VS Code', kind: 'editor', executableNames: ['code'] },
    { id: 'cursor', label: 'Cursor', kind: 'editor', executableNames: ['cursor'] },
    { id: 'zed', label: 'Zed', kind: 'editor', executableNames: ['zed'] },
    {
        id: 'windows-terminal',
        label: 'Windows Terminal',
        kind: 'terminal',
        executableNames: ['wt.exe', 'wt'],
    },
    {
        id: 'powershell',
        label: 'PowerShell',
        kind: 'terminal',
        executableNames: ['pwsh.exe', 'powershell.exe'],
    },
    {
        id: 'sublime-text',
        label: 'Sublime Text',
        kind: 'editor',
        executableNames: ['subl', 'sublime_text'],
    },
];
const LINUX_OPENERS = [
    { id: 'vscode', label: 'VS Code', kind: 'editor', executableNames: ['code'] },
    { id: 'cursor', label: 'Cursor', kind: 'editor', executableNames: ['cursor'] },
    { id: 'zed', label: 'Zed', kind: 'editor', executableNames: ['zed'] },
    {
        id: 'terminal',
        label: '终端',
        kind: 'terminal',
        executableNames: ['gnome-terminal', 'konsole', 'xfce4-terminal'],
    },
    {
        id: 'sublime-text',
        label: 'Sublime Text',
        kind: 'editor',
        executableNames: ['subl', 'sublime_text'],
    },
];
const BROWSER_OPENERS = {
    darwin: [
        { id: 'chrome', label: 'Google Chrome', kind: 'browser', macAppName: 'Google Chrome' },
        { id: 'safari', label: 'Safari', kind: 'browser', macAppName: 'Safari' },
        { id: 'edge', label: 'Microsoft Edge', kind: 'browser', macAppName: 'Microsoft Edge' },
        { id: 'firefox', label: 'Firefox', kind: 'browser', macAppName: 'Firefox' },
    ],
    win32: [
        {
            id: 'chrome',
            label: 'Google Chrome',
            kind: 'browser',
            executableNames: ['chrome.exe'],
            windowsInstallSubpaths: [['Google', 'Chrome', 'Application', 'chrome.exe']],
        },
        {
            id: 'edge',
            label: 'Microsoft Edge',
            kind: 'browser',
            executableNames: ['msedge.exe'],
            windowsInstallSubpaths: [['Microsoft', 'Edge', 'Application', 'msedge.exe']],
        },
        {
            id: 'firefox',
            label: 'Firefox',
            kind: 'browser',
            executableNames: ['firefox.exe'],
            windowsInstallSubpaths: [['Mozilla Firefox', 'firefox.exe']],
        },
    ],
    linux: [
        {
            id: 'chrome',
            label: 'Google Chrome',
            kind: 'browser',
            executableNames: ['google-chrome', 'chromium'],
        },
        { id: 'edge', label: 'Microsoft Edge', kind: 'browser', executableNames: ['microsoft-edge'] },
        { id: 'firefox', label: 'Firefox', kind: 'browser', executableNames: ['firefox'] },
    ],
};
const IMAGE_OPENERS = {
    darwin: [
        { id: 'preview', label: 'Preview', kind: 'image', macAppName: 'Preview' },
        { id: 'colorsync', label: 'ColorSync Utility', kind: 'image', macAppName: 'ColorSync Utility' },
    ],
    win32: [{ id: 'paint', label: 'Paint', kind: 'image', executableNames: ['mspaint.exe'] }],
};
const OFFICE_OPENERS = {
    darwin: {
        document: [
            { id: 'word', label: 'Microsoft Word', kind: 'office', macAppName: 'Microsoft Word' },
            { id: 'pages', label: 'Pages', kind: 'office', macAppName: 'Pages' },
            { id: 'libreoffice', label: 'LibreOffice', kind: 'office', macAppName: 'LibreOffice' },
        ],
        spreadsheet: [
            { id: 'excel', label: 'Microsoft Excel', kind: 'office', macAppName: 'Microsoft Excel' },
            { id: 'numbers', label: 'Numbers', kind: 'office', macAppName: 'Numbers' },
            { id: 'libreoffice', label: 'LibreOffice', kind: 'office', macAppName: 'LibreOffice' },
        ],
        presentation: [
            {
                id: 'powerpoint',
                label: 'Microsoft PowerPoint',
                kind: 'office',
                macAppName: 'Microsoft PowerPoint',
            },
            { id: 'keynote', label: 'Keynote', kind: 'office', macAppName: 'Keynote' },
            { id: 'libreoffice', label: 'LibreOffice', kind: 'office', macAppName: 'LibreOffice' },
        ],
    },
    win32: {
        document: [
            {
                id: 'word',
                label: 'Microsoft Word',
                kind: 'office',
                executableNames: ['WINWORD.EXE'],
                windowsInstallSubpaths: [['Microsoft Office', 'root', 'Office16', 'WINWORD.EXE']],
            },
            {
                id: 'libreoffice',
                label: 'LibreOffice',
                kind: 'office',
                executableNames: ['soffice.exe'],
                windowsInstallSubpaths: [['LibreOffice', 'program', 'soffice.exe']],
            },
        ],
        spreadsheet: [
            {
                id: 'excel',
                label: 'Microsoft Excel',
                kind: 'office',
                executableNames: ['EXCEL.EXE'],
                windowsInstallSubpaths: [['Microsoft Office', 'root', 'Office16', 'EXCEL.EXE']],
            },
            {
                id: 'libreoffice',
                label: 'LibreOffice',
                kind: 'office',
                executableNames: ['soffice.exe'],
                windowsInstallSubpaths: [['LibreOffice', 'program', 'soffice.exe']],
            },
        ],
        presentation: [
            {
                id: 'powerpoint',
                label: 'Microsoft PowerPoint',
                kind: 'office',
                executableNames: ['POWERPNT.EXE'],
                windowsInstallSubpaths: [['Microsoft Office', 'root', 'Office16', 'POWERPNT.EXE']],
            },
            {
                id: 'libreoffice',
                label: 'LibreOffice',
                kind: 'office',
                executableNames: ['soffice.exe'],
                windowsInstallSubpaths: [['LibreOffice', 'program', 'soffice.exe']],
            },
        ],
    },
    linux: {
        document: [
            { id: 'libreoffice', label: 'LibreOffice', kind: 'office', executableNames: ['libreoffice'] },
        ],
        spreadsheet: [
            { id: 'libreoffice', label: 'LibreOffice', kind: 'office', executableNames: ['libreoffice'] },
        ],
        presentation: [
            { id: 'libreoffice', label: 'LibreOffice', kind: 'office', executableNames: ['libreoffice'] },
        ],
    },
};
const OFFICE_FILE_KINDS = {
    '.doc': 'document',
    '.docx': 'document',
    '.odt': 'document',
    '.xls': 'spreadsheet',
    '.xlsx': 'spreadsheet',
    '.ods': 'spreadsheet',
    '.ppt': 'presentation',
    '.pptx': 'presentation',
    '.odp': 'presentation',
};
const TEXT_FILE_EXTENSIONS = new Set([
    '.css',
    '.csv',
    '.htm',
    '.html',
    '.js',
    '.json',
    '.jsx',
    '.md',
    '.mjs',
    '.py',
    '.svg',
    '.ts',
    '.tsx',
    '.txt',
    '.xml',
    '.yaml',
    '.yml',
]);
const IMAGE_FILE_EXTENSIONS = new Set([
    '.png',
    '.jpg',
    '.jpeg',
    '.gif',
    '.bmp',
    '.tif',
    '.tiff',
    '.webp',
    '.heic',
    '.heif',
    '.avif',
]);
const BROWSER_FILE_EXTENSIONS = new Set([
    '.htm',
    '.html',
    '.pdf',
    '.svg',
    '.png',
    '.jpg',
    '.jpeg',
    '.gif',
    '.bmp',
    '.webp',
    '.avif',
]);
function getArtifactFileOpenerDefinitions(filePath, platform = process.platform) {
    const extension = (0, node_path_1.extname)(filePath).toLowerCase();
    const definitions = [
        { id: 'system', label: '系统默认应用', kind: 'system' },
    ];
    if (IMAGE_FILE_EXTENSIONS.has(extension)) {
        definitions.push(...(IMAGE_OPENERS[platform] || []));
    }
    if (BROWSER_FILE_EXTENSIONS.has(extension)) {
        definitions.push(...(BROWSER_OPENERS[platform] || []));
    }
    const officeKind = OFFICE_FILE_KINDS[extension];
    if (officeKind)
        definitions.push(...(OFFICE_OPENERS[platform]?.[officeKind] || []));
    if (TEXT_FILE_EXTENSIONS.has(extension)) {
        definitions.push(...getDirectoryOpenerDefinitions(platform)
            .filter(definition => definition.kind === 'editor')
            .map(({ id, label, macAppName, executableNames }) => ({
            id,
            label,
            kind: 'editor',
            macAppName,
            executableNames,
        })));
    }
    return definitions;
}
function getDirectoryOpenerDefinitions(platform = process.platform) {
    const system = SYSTEM_OPENERS[platform] || {
        id: 'system',
        label: '文件管理器',
        kind: 'file-manager',
    };
    if (platform === 'darwin')
        return [system, ...MAC_OPENERS];
    if (platform === 'win32')
        return [system, ...WINDOWS_OPENERS];
    return [system, ...LINUX_OPENERS];
}
//# sourceMappingURL=directoryOpenerCatalog.js.map