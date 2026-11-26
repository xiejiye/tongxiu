"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScenarioExamplesStore = void 0;
/** 场景磁盘缓存：staging 校验完成后原子发布 current/previous manifest 和对象资源。 */
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const scenario_example_schema_1 = require("../scenario-example-schema");
const CURRENT_MANIFEST_FILE = 'current.json';
const PREVIOUS_MANIFEST_FILE = 'previous.json';
const OBJECTS_DIR = 'objects';
const STAGING_DIR = 'staging';
function cloneManifest(manifest) {
    return manifest ? structuredClone(manifest) : null;
}
async function pathExists(filePath) {
    try {
        await node_fs_1.default.promises.access(filePath);
        return true;
    }
    catch {
        return false;
    }
}
async function ensureRealDirectory(directoryPath) {
    try {
        const stat = await node_fs_1.default.promises.lstat(directoryPath);
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
            throw new Error(`scenario cache path must be a real directory: ${directoryPath}`);
        }
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
        await node_fs_1.default.promises.mkdir(directoryPath, { mode: 0o700 });
        const stat = await node_fs_1.default.promises.lstat(directoryPath);
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
            throw new Error(`scenario cache path must be a real directory: ${directoryPath}`);
        }
    }
}
async function hashFileSha256(filePath) {
    return new Promise((resolve, reject) => {
        const hash = (0, node_crypto_1.createHash)('sha256');
        const stream = node_fs_1.default.createReadStream(filePath);
        stream.on('data', chunk => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}
async function isAssetFileValid(filePath, record) {
    const stat = await node_fs_1.default.promises.lstat(filePath).catch(() => null);
    if (!stat?.isFile() || stat.isSymbolicLink() || stat.size !== record.size)
        return false;
    return (await hashFileSha256(filePath).catch(() => null)) === record.sha256;
}
class ScenarioExamplesStore {
    rootPath;
    objectsPath;
    stagingPath;
    currentManifestPath;
    previousManifestPath;
    now;
    currentManifest = null;
    previousManifest = null;
    currentSnapshot = null;
    constructor(options) {
        this.rootPath = node_path_1.default.resolve(options.rootPath);
        this.objectsPath = node_path_1.default.join(this.rootPath, OBJECTS_DIR);
        this.stagingPath = node_path_1.default.join(this.rootPath, STAGING_DIR);
        this.currentManifestPath = node_path_1.default.join(this.rootPath, CURRENT_MANIFEST_FILE);
        this.previousManifestPath = node_path_1.default.join(this.rootPath, PREVIOUS_MANIFEST_FILE);
        this.now = options.now ?? Date.now;
    }
    async initialize() {
        await node_fs_1.default.promises.mkdir(this.rootPath, { recursive: true, mode: 0o700 });
        await ensureRealDirectory(this.objectsPath);
        await ensureRealDirectory(this.stagingPath);
        await this.clearStagingRoot();
        await this.clearManifestTempFiles();
        const current = await this.readManifestFile(this.currentManifestPath);
        const previous = await this.readManifestFile(this.previousManifestPath);
        if (current && (await this.hasAllAssets(current))) {
            this.setCurrent(current, previous && (await this.hasAllAssets(previous)) ? previous : null);
        }
        else if (previous && (await this.hasAllAssets(previous))) {
            await this.writeManifestAtomically(this.currentManifestPath, previous);
            this.setCurrent(previous, null);
        }
        else {
            this.setCurrent(null, null);
        }
        await this.cleanupOrphans();
    }
    getSnapshot() {
        return this.currentSnapshot ? structuredClone(this.currentSnapshot) : null;
    }
    getCurrentManifest() {
        return cloneManifest(this.currentManifest);
    }
    getPreviousManifest() {
        return cloneManifest(this.previousManifest);
    }
    getAllowedAsset(fileName) {
        return (this.currentManifest?.assets[fileName] ?? this.previousManifest?.assets[fileName] ?? null);
    }
    resolveObjectPath(fileName) {
        return node_path_1.default.join(this.objectsPath, fileName);
    }
    async hasAllAssets(manifest) {
        await ensureRealDirectory(this.objectsPath);
        for (const fileName of (0, scenario_example_schema_1.listManifestAssetFileNames)(manifest)) {
            const objectPath = this.resolveObjectPath(fileName);
            if (!(await isAssetFileValid(objectPath, manifest.assets[fileName])))
                return false;
        }
        return true;
    }
    async createStagingDirectory() {
        await ensureRealDirectory(this.stagingPath);
        return node_fs_1.default.promises.mkdtemp(node_path_1.default.join(this.stagingPath, `${process.pid}-${(0, node_crypto_1.randomUUID)()}-`));
    }
    async stageAsset(params) {
        await ensureRealDirectory(this.objectsPath);
        await ensureRealDirectory(this.stagingPath);
        const digest = (0, node_crypto_1.createHash)('sha256').update(params.bytes).digest('hex');
        const extension = params.extension.replace(/^\./, '').toLowerCase();
        const fileName = `${digest}.${extension}`;
        const record = {
            fileName,
            sha256: digest,
            mediaType: params.mediaType,
            size: params.bytes.byteLength,
            sourceIdentityHash: params.sourceIdentityHash,
        };
        const existingPath = this.resolveObjectPath(fileName);
        if (await isAssetFileValid(existingPath, record))
            return { record, stagedPath: null };
        const resolvedStaging = node_path_1.default.resolve(params.stagingDirectory);
        const stagingRoot = `${node_path_1.default.resolve(this.stagingPath)}${node_path_1.default.sep}`;
        if (!`${resolvedStaging}${node_path_1.default.sep}`.startsWith(stagingRoot)) {
            throw new Error('staging directory is outside the scenario cache root');
        }
        const stagedPath = node_path_1.default.join(resolvedStaging, fileName);
        if (await pathExists(stagedPath))
            return { record, stagedPath };
        try {
            await node_fs_1.default.promises.writeFile(stagedPath, params.bytes, { mode: 0o600, flag: 'wx' });
        }
        catch (error) {
            // 并发下载的不同 URL 可能返回完全相同的内容。首个写入者持有 wx 文件，
            // 其他写入者复用同一摘要路径；publish 会在所有 worker 完成后再校验内容摘要。
            if (error.code !== 'EEXIST')
                throw error;
        }
        return { record, stagedPath };
    }
    async publish(manifestValue, stagingDirectory) {
        await ensureRealDirectory(this.objectsPath);
        await ensureRealDirectory(this.stagingPath);
        const manifest = (0, scenario_example_schema_1.parseScenarioExamplesManifest)(manifestValue);
        const resolvedStaging = node_path_1.default.resolve(stagingDirectory);
        const stagingRoot = `${node_path_1.default.resolve(this.stagingPath)}${node_path_1.default.sep}`;
        if (!`${resolvedStaging}${node_path_1.default.sep}`.startsWith(stagingRoot)) {
            throw new Error('staging directory is outside the scenario cache root');
        }
        for (const fileName of Object.keys(manifest.assets)) {
            const objectPath = this.resolveObjectPath(fileName);
            const record = manifest.assets[fileName];
            if (await isAssetFileValid(objectPath, record))
                continue;
            const stagedPath = node_path_1.default.join(resolvedStaging, fileName);
            if (!(await isAssetFileValid(stagedPath, record))) {
                throw new Error(`staged asset is missing or corrupt: ${fileName}`);
            }
            await node_fs_1.default.promises.rm(objectPath, { force: true });
            await node_fs_1.default.promises.rename(stagedPath, objectPath);
        }
        if (!(await this.hasAllAssets(manifest)))
            throw new Error('published assets are incomplete');
        if (this.currentManifest) {
            await this.writeManifestAtomically(this.previousManifestPath, this.currentManifest);
        }
        else {
            await node_fs_1.default.promises.rm(this.previousManifestPath, { force: true });
        }
        await this.writeManifestAtomically(this.currentManifestPath, manifest);
        this.setCurrent(manifest, this.currentManifest);
        await this.discardStaging(stagingDirectory);
        await this.cleanupOrphans();
        return this.getSnapshot();
    }
    async discardStaging(stagingDirectory) {
        const resolved = node_path_1.default.resolve(stagingDirectory);
        const stagingRoot = `${node_path_1.default.resolve(this.stagingPath)}${node_path_1.default.sep}`;
        if (!`${resolved}${node_path_1.default.sep}`.startsWith(stagingRoot))
            return;
        await node_fs_1.default.promises.rm(resolved, { recursive: true, force: true });
    }
    async cleanupOrphans() {
        await ensureRealDirectory(this.objectsPath);
        const referenced = new Set();
        for (const manifest of [this.currentManifest, this.previousManifest]) {
            if (!manifest)
                continue;
            for (const fileName of Object.keys(manifest.assets))
                referenced.add(fileName);
        }
        const entries = await node_fs_1.default.promises
            .readdir(this.objectsPath, { withFileTypes: true })
            .catch(() => []);
        for (const entry of entries) {
            if (entry.isFile() && !referenced.has(entry.name)) {
                await node_fs_1.default.promises.rm(node_path_1.default.join(this.objectsPath, entry.name), { force: true });
            }
        }
    }
    createManifest(params) {
        return {
            version: 1,
            updatedAt: this.now(),
            schemaVersion: params.payload.schemaVersion,
            revision: params.revision,
            fingerprint: params.fingerprint,
            payload: params.payload,
            assets: params.assets,
        };
    }
    setCurrent(current, previous) {
        this.currentManifest = cloneManifest(current);
        this.previousManifest = cloneManifest(previous);
        this.currentSnapshot = current ? (0, scenario_example_schema_1.scenarioManifestToSnapshot)(current) : null;
    }
    async readManifestFile(filePath) {
        try {
            const raw = await node_fs_1.default.promises.readFile(filePath, 'utf8');
            return (0, scenario_example_schema_1.parseScenarioExamplesManifest)(JSON.parse(raw));
        }
        catch {
            return null;
        }
    }
    async writeManifestAtomically(targetPath, manifest) {
        await node_fs_1.default.promises.mkdir(node_path_1.default.dirname(targetPath), { recursive: true, mode: 0o700 });
        const tempPath = `${targetPath}.${process.pid}.${(0, node_crypto_1.randomUUID)()}.tmp`;
        const serialized = JSON.stringify(manifest, null, 2);
        try {
            await node_fs_1.default.promises.writeFile(tempPath, serialized, { encoding: 'utf8', mode: 0o600 });
            (0, scenario_example_schema_1.parseScenarioExamplesManifest)(JSON.parse(await node_fs_1.default.promises.readFile(tempPath, 'utf8')));
            await node_fs_1.default.promises.rename(tempPath, targetPath);
        }
        finally {
            await node_fs_1.default.promises.rm(tempPath, { force: true }).catch(() => undefined);
        }
    }
    async clearStagingRoot() {
        await ensureRealDirectory(this.stagingPath);
        const entries = await node_fs_1.default.promises
            .readdir(this.stagingPath, { withFileTypes: true })
            .catch(() => []);
        for (const entry of entries) {
            await node_fs_1.default.promises.rm(node_path_1.default.join(this.stagingPath, entry.name), {
                recursive: true,
                force: true,
            });
        }
    }
    async clearManifestTempFiles() {
        const entries = await node_fs_1.default.promises
            .readdir(this.rootPath, { withFileTypes: true })
            .catch(() => []);
        for (const entry of entries) {
            if (entry.isFile() &&
                (entry.name.startsWith(`${CURRENT_MANIFEST_FILE}.`) ||
                    entry.name.startsWith(`${PREVIOUS_MANIFEST_FILE}.`)) &&
                entry.name.endsWith('.tmp')) {
                await node_fs_1.default.promises.rm(node_path_1.default.join(this.rootPath, entry.name), { force: true });
            }
        }
    }
}
exports.ScenarioExamplesStore = ScenarioExamplesStore;
//# sourceMappingURL=scenario-cache-store.js.map