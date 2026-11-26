"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClientAttachments = createClientAttachments;
const node_crypto_1 = require("node:crypto");
const node_path_1 = __importDefault(require("node:path"));
const external_session_1 = require("../../../../shared/client/external-session");
const localApi_1 = require("../../api/localApi");
const localFileAccess_1 = require("../../workspace/localFileAccess");
/** Profile/session-owned upload IDs; reuse Office's files DB instead of a renderer path cache. */
function createClientAttachments(userData, storage) {
    const inFlight = new Set();
    const temporaryRoot = node_path_1.default.join(userData, 'mnt', 'drafts');
    async function ownedRecords(sessionId, ids) {
        if (!Array.isArray(ids) || ids.length > 20 || ids.some(id => typeof id !== 'string'))
            throw new Error('当前会话无权使用这些附件');
        const records = (await (0, localApi_1.getDesktopAttachmentRecords)(sessionId, ids));
        if (records.length !== new Set(ids).size ||
            records.some(record => record.session_id && record.session_id !== sessionId))
            throw new Error('当前会话无权使用这些附件');
        return records;
    }
    async function validateFile(record, root) {
        const relative = node_path_1.default.relative(root, record.file_path);
        if (!relative ||
            node_path_1.default.isAbsolute(relative) ||
            relative === '..' ||
            relative.startsWith(`..${node_path_1.default.sep}`))
            throw new Error('附件不在所属文件目录中');
        const entry = await (0, localFileAccess_1.resolveWorkspaceEntry)(root, record.file_path);
        if (!entry.stat.isFile() ||
            entry.stat.nlink !== 1 ||
            entry.path !== node_path_1.default.resolve(entry.root, relative))
            throw new Error('附件已移动或不可用，请重新选择');
    }
    async function upload(sessionId, payload, assertCurrent) {
        const { name, type, bytes } = payload;
        if (typeof name !== 'string' ||
            !name ||
            name.length > 255 ||
            name !== node_path_1.default.basename(name) ||
            /[<>:"/\\|?*]/.test(name) ||
            Array.from(name).some(character => {
                const code = character.charCodeAt(0);
                return code < 32 || code === 127;
            }) ||
            name === '.' ||
            name === '..' ||
            typeof type !== 'string' ||
            !(bytes instanceof ArrayBuffer) ||
            bytes.byteLength > 100 * 1024 * 1024)
            throw new Error('附件名称或内容无效，单个文件最多 100 MB');
        if (inFlight.size >= 4)
            throw new Error('正在准备的附件过多，请稍后重试');
        const batch = (0, node_crypto_1.randomUUID)();
        inFlight.add(batch);
        try {
            const form = new FormData();
            form.set('file', new File([bytes], name, { type }));
            const response = await (0, localApi_1.uploadDesktopTemporaryFile)(new Request('http://desktop.invalid/upload', { method: 'POST', body: form }), batch);
            const result = await response.json();
            if (!response.ok || result.code !== 0 || !result.data?.file_list?.[0])
                throw new Error('附件准备失败');
            const record = result.data.file_list[0];
            try {
                assertCurrent();
                await (0, localApi_1.registerDesktopAttachmentDraft)(sessionId, record.id);
                assertCurrent();
            }
            catch (error) {
                await (0, localApi_1.removeDesktopTemporaryFile)(record.id);
                throw error;
            }
            return { id: record.id, fileName: record.file_name, size: record.file_size };
        }
        finally {
            inFlight.delete(batch);
        }
    }
    async function remove(sessionId, fileId) {
        const [record] = await ownedRecords(sessionId, [fileId]);
        if (!record.session_id)
            await validateFile(record, temporaryRoot).catch(error => {
                if (error.code !== 'ENOENT')
                    throw error;
            });
        const result = await (0, localApi_1.removeDesktopTemporaryFile)(record.id);
        await (0, localApi_1.setDesktopAttachmentDraftPending)(sessionId, [record.id], false);
        return { removed: result.removed };
    }
    async function materialize(sessionId, ids, workspaceDir, assertCurrent) {
        const { native, relay } = await sendRecords(sessionId, ids, assertCurrent);
        for (const record of native)
            await validateFile(record, record.session_id ? workspaceDir : temporaryRoot);
        const historyRecords = relay.map(file => relayRecord(sessionId, file, workspaceDir));
        for (const record of historyRecords)
            await validateFile(record, workspaceDir);
        assertCurrent();
        for (const record of historyRecords) {
            await (0, localApi_1.registerDesktopSessionAttachment)(sessionId, record);
            assertCurrent();
        }
        // Bound files already belong to this workspace. Keep Relay's .remote-input path stable.
        const temporary = native.filter(record => !record.session_id);
        const response = temporary.length
            ? await (0, localApi_1.materializeDesktopSessionFiles)(sessionId, temporary.map(record => record.id), workspaceDir)
            : undefined;
        const result = response ? await response.json() : undefined;
        assertCurrent();
        if (response && (!response.ok || result.code !== 0))
            throw new Error('附件无法准备到会话工作区');
        const files = (result?.data.file_list || []);
        if (files.length !== temporary.length)
            throw new Error('部分附件不可用，请重新选择');
        const prepared = new Map([...native.filter(record => record.session_id), ...files, ...historyRecords].map(record => [
            record.id,
            record,
        ]));
        return [...new Set(ids)].map(id => {
            const record = prepared.get(id);
            return {
                id: record.id,
                fileName: record.file_name,
                size: record.file_size,
                localPath: record.file_path,
            };
        });
    }
    async function listDraft(sessionId) {
        const records = await (0, localApi_1.getDesktopAttachmentRecords)(sessionId);
        return records
            .filter(record => !record.session_id || record.session_id === sessionId)
            .map(record => ({
            id: record.id,
            fileName: record.file_name,
            size: record.file_size,
        }));
    }
    async function resolvePreview(sessionId, fileId, workspaceDir, assertCurrent) {
        if (typeof fileId !== 'string' || !fileId || fileId.length > 200)
            throw new Error('当前会话无权使用这些附件');
        const records = await (0, localApi_1.getDesktopAttachmentRecords)(sessionId, [fileId]);
        assertCurrent();
        const history = records.length
            ? undefined
            : await relayHistoryAttachment(sessionId, fileId, assertCurrent);
        const record = records[0] ||
            (history && relayRecord(sessionId, history, workspaceDir));
        if (!record)
            throw new Error('当前会话无权使用这些附件');
        if (record.session_id !== sessionId)
            throw new Error('附件尚未准备到会话工作区');
        await validateFile(record, workspaceDir);
        assertCurrent();
        // Display names never participate in lookup. The existing reader revalidates this path.
        return {
            relativePath: node_path_1.default.relative(workspaceDir, record.file_path).split(node_path_1.default.sep).join('/'),
        };
    }
    async function relayHistoryAttachment(sessionId, fileId, assertCurrent) {
        if (!storage || !(0, external_session_1.isMobileRelaySessionId)(sessionId))
            return undefined;
        for (let offset = 0;;) {
            const page = await storage.getMessagePage(sessionId, 100, offset);
            assertCurrent();
            for (const message of page.messages) {
                if (message.role !== 'user' || !Array.isArray(message.attachments))
                    continue;
                const file = message.attachments.find(file => file?.attachment_id === fileId);
                if (!file)
                    continue;
                const relative = file.relative_path;
                if (typeof relative !== 'string' ||
                    !relative.startsWith('.remote-input/') ||
                    relative.includes('\\') ||
                    relative.includes('\0') ||
                    relative.split('/').some(part => !part || part === '.' || part === '..'))
                    throw new Error('附件不在所属文件目录中');
                return {
                    id: fileId,
                    fileName: typeof file.name === 'string' ? file.name : node_path_1.default.basename(relative),
                    size: typeof file.size_bytes === 'number' &&
                        Number.isFinite(file.size_bytes) &&
                        file.size_bytes >= 0
                        ? file.size_bytes
                        : 0,
                    relativePath: relative,
                };
            }
            offset += page.messages.length;
            if (!page.messages.length || offset >= page.paging.total)
                return undefined;
        }
    }
    function relayRecord(sessionId, file, workspaceDir) {
        return {
            id: file.id,
            file_name: file.fileName,
            file_size: file.size,
            file_path: node_path_1.default.resolve(workspaceDir, file.relativePath),
            session_id: sessionId,
        };
    }
    async function sendRecords(sessionId, ids, check = () => { }) {
        if (!Array.isArray(ids) || ids.length > 20 || ids.some(id => typeof id !== 'string'))
            throw new Error('当前会话无权使用这些附件');
        const native = (await (0, localApi_1.getDesktopAttachmentRecords)(sessionId, ids));
        check();
        if (native.some(record => record.session_id && record.session_id !== sessionId))
            throw new Error('当前会话无权使用这些附件');
        const relay = [];
        for (const id of new Set(ids)) {
            if (native.some(record => record.id === id))
                continue;
            const file = await relayHistoryAttachment(sessionId, id, check);
            if (!file)
                throw new Error('当前会话无权使用这些附件');
            relay.push(file);
        }
        return { native, relay };
    }
    async function markAccepted(sessionId, ids) {
        const { native } = await sendRecords(sessionId, ids);
        // Historical Relay attachments are already durable; only native draft IDs have pending flags.
        await (0, localApi_1.setDesktopAttachmentDraftPending)(sessionId, native.map(record => record.id), false);
    }
    async function restoreDraft(sessionId, ids) {
        const { native } = await sendRecords(sessionId, ids);
        await (0, localApi_1.setDesktopAttachmentDraftPending)(sessionId, native.map(record => record.id), true);
    }
    return { upload, remove, materialize, listDraft, markAccepted, restoreDraft, resolvePreview };
}
//# sourceMappingURL=attachments.js.map