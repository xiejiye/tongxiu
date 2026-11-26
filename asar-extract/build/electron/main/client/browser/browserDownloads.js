"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createBrowserDownloads = createBrowserDownloads;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
/** One actual Electron download, shared by the user-facing list and Playwright. */
function createBrowserDownloads(options) {
    const records = new Map();
    const listeners = new Set();
    let artifactDirectory;
    let ownedArtifacts;
    const artifactsPath = () => (ownedArtifacts ||= node_fs_1.default.mkdtempSync(node_path_1.default.join(node_os_1.default.tmpdir(), 'raccoon-browser-downloads-')));
    let accepted = true;
    let disposed = false;
    let update;
    const emit = (method, params) => {
        if (!disposed)
            for (const listener of listeners)
                listener({ method, params });
    };
    const current = () => {
        options.current();
        if (disposed)
            throw new Error('BROWSER_DOWNLOAD_EXPIRED');
    };
    return {
        artifactsPath,
        snapshot(scope) {
            return [...records.values()].map(({ value }) => ({ ...value, scope }));
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        configure(params) {
            current();
            if (!['allowAndName', 'deny', 'default'].includes(params.behavior))
                throw new Error('BROWSER_DOWNLOAD_POLICY_INVALID');
            if (params.behavior === 'deny') {
                accepted = false;
                return;
            }
            // The host allocates this context's directory; MCP TMPDIR may differ from the client.
            if (typeof params.downloadPath !== 'string' || !node_path_1.default.isAbsolute(params.downloadPath))
                throw new Error('BROWSER_DOWNLOAD_PATH_INVALID');
            const directory = node_fs_1.default.realpathSync(params.downloadPath);
            const stat = node_fs_1.default.lstatSync(directory);
            if (directory !== node_fs_1.default.realpathSync(artifactsPath()) ||
                !stat.isDirectory() ||
                (process.getuid && stat.uid !== process.getuid()) ||
                (process.platform !== 'win32' && (stat.mode & 0o077) !== 0))
                throw new Error('BROWSER_DOWNLOAD_PATH_INVALID');
            artifactDirectory = directory;
            accepted = true;
        },
        start(item, guest, pageId) {
            current();
            const id = (0, node_crypto_1.randomUUID)();
            const filename = item
                .getFilename()
                // eslint-disable-next-line no-control-regex -- Strip control characters from download filenames.
                .replace(/[\\/\x00-\x1f\x7f:]/g, '_')
                .replace(/^\.+$/, '_')
                .slice(0, 180) || 'download';
            const root = node_path_1.default.join(options.directory(), 'Raccoon Work', id);
            node_fs_1.default.mkdirSync(root, { recursive: true, mode: 0o700 });
            const file = node_path_1.default.join(root, filename);
            item.setSavePath(file);
            const value = {
                id,
                pageId,
                filename,
                state: 'progressing',
                received: 0,
                total: item.getTotalBytes(),
            };
            records.set(id, { value, item, file });
            const artifacts = artifactDirectory;
            const announce = (async () => {
                if (!listeners.size)
                    return;
                const { frameTree } = await guest.debugger.sendCommand('Page.getFrameTree');
                current();
                emit('Browser.downloadWillBegin', {
                    frameId: frameTree.frame.id,
                    guid: id,
                    url: item.getURL(),
                    suggestedFilename: filename,
                });
            })();
            const progress = (state) => emit('Browser.downloadProgress', {
                guid: id,
                totalBytes: item.getTotalBytes(),
                receivedBytes: item.getReceivedBytes(),
                state,
            });
            void announce.catch(() => item.cancel());
            item.on('updated', (_event, state) => {
                if (disposed)
                    return;
                value.received = item.getReceivedBytes();
                value.total = item.getTotalBytes();
                value.state = state;
                if (!update)
                    update = setTimeout(() => {
                        update = undefined;
                        if (!disposed)
                            options.changed();
                    }, 100);
                void announce.then(() => progress('inProgress')).catch(() => item.cancel());
            });
            item.once('done', (_event, state) => {
                void (async () => {
                    try {
                        await announce;
                        current();
                        if (state === 'completed' && artifacts)
                            await node_fs_1.default.promises.copyFile(file, node_path_1.default.join(artifacts, id), node_fs_1.default.constants.COPYFILE_EXCL);
                        current();
                        value.state = state;
                        value.saved = state === 'completed';
                        value.received = item.getReceivedBytes();
                        value.total = item.getTotalBytes();
                        progress(state === 'completed' ? 'completed' : 'canceled');
                    }
                    catch {
                        value.state = 'interrupted';
                        value.saved = state === 'completed' && node_fs_1.default.existsSync(file);
                        progress('canceled');
                    }
                    if (state !== 'completed') {
                        await node_fs_1.default.promises.rm(file, { force: true }).catch(() => { });
                        await node_fs_1.default.promises.rmdir(root).catch(() => { });
                    }
                    if (!disposed)
                        options.changed();
                })();
            });
            options.changed();
            if (!accepted)
                item.cancel();
            return announce;
        },
        cancel(id) {
            current();
            const record = records.get(id);
            if (!record)
                throw new Error('BROWSER_DOWNLOAD_EXPIRED');
            if (record.value.state === 'progressing' || record.value.state === 'interrupted')
                record.item.cancel();
        },
        file(id) {
            current();
            const record = records.get(id);
            if (!record ||
                (!record.value.saved && record.value.state !== 'completed') ||
                !node_fs_1.default.existsSync(record.file))
                throw new Error('BROWSER_DOWNLOAD_UNAVAILABLE');
            return record.file;
        },
        dispose() {
            clearTimeout(update);
            for (const { item, value } of records.values())
                if (value.state === 'progressing' || value.state === 'interrupted')
                    item.cancel();
            disposed = true;
            listeners.clear();
            records.clear();
            if (ownedArtifacts)
                node_fs_1.default.rmSync(ownedArtifacts, { recursive: true, force: true });
        },
    };
}
//# sourceMappingURL=browserDownloads.js.map