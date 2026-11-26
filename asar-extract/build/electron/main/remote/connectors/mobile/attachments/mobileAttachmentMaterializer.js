"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MobileAttachmentMaterializer = void 0;
exports.parseRelayAttachmentRefs = parseRelayAttachmentRefs;
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:dns/promises");
const promises_2 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const security_1 = require("../../../security");
const attachmentSecurity_1 = require("./attachmentSecurity");
const MAX_REDIRECTS = 3;
function parseRelayAttachmentRefs(value) {
    if (value === undefined || value === null)
        return [];
    if (!Array.isArray(value))
        throw new Error('ATTACHMENT_REFERENCE_INVALID');
    if (value.length > security_1.MAX_EXTERNAL_ATTACHMENT_COUNT)
        throw new Error('ATTACHMENT_COUNT_EXCEEDED');
    const seen = new Set();
    return value.map(item => {
        if (!isRecord(item))
            throw new Error('ATTACHMENT_REFERENCE_INVALID');
        const attachmentId = (0, attachmentSecurity_1.readString)(item.attachment_id);
        if (!attachmentId || attachmentId.length > 200 || seen.has(attachmentId)) {
            throw new Error('ATTACHMENT_REFERENCE_INVALID');
        }
        seen.add(attachmentId);
        return { attachmentId };
    });
}
class MobileAttachmentMaterializer {
    httpsApi;
    fetchImpl;
    resolveHost;
    constructor(httpsApi, options = {}) {
        this.httpsApi = httpsApi;
        this.fetchImpl = options.fetchImpl || ((input, init) => fetch(input, init));
        this.resolveHost =
            options.resolveHost ||
                (async (hostname) => (await (0, promises_1.lookup)(hostname, { all: true })).map(entry => entry.address));
        this.allowHttp = options.allowHttp ?? false;
        this.receipts = options.receipts;
    }
    allowHttp;
    receipts;
    async materialize(input) {
        if (input.attachments.length === 0)
            return [];
        const { targetDir, workspaceRealPath } = await (0, attachmentSecurity_1.ensureTargetDirectory)(input.workspaceDir, input.commandId);
        let totalBytes = 0;
        let nextIndex = 0;
        const results = new Array(input.attachments.length);
        const worker = async () => {
            while (nextIndex < input.attachments.length) {
                const index = nextIndex++;
                const ref = input.attachments[index];
                try {
                    const result = await this.downloadOne({
                        ref,
                        accountScope: input.accountScope,
                        commandId: input.commandId,
                        conversationId: input.conversationId,
                        localConversationId: input.localConversationId,
                        targetDir,
                        workspaceDir: workspaceRealPath,
                        signal: input.signal,
                        reserveBytes: bytes => {
                            totalBytes += bytes;
                            if (totalBytes > security_1.MAX_EXTERNAL_ATTACHMENTS_TOTAL_BYTES) {
                                throw new Error('ATTACHMENT_TOTAL_TOO_LARGE');
                            }
                        },
                    });
                    results[index] = result;
                }
                catch (error) {
                    await this.receipts?.save({
                        accountScope: input.accountScope,
                        commandId: input.commandId,
                        conversationId: input.conversationId,
                        localConversationId: input.localConversationId,
                        attachmentId: ref.attachmentId,
                    }, 'failed', { errorCode: (0, attachmentSecurity_1.safeErrorCode)(error) });
                    throw error;
                }
            }
        };
        const settled = await Promise.allSettled(Array.from({ length: Math.min(2, input.attachments.length) }, () => worker()));
        const failure = settled.find((result) => result.status === 'rejected');
        if (failure) {
            await promises_2.default.rm(targetDir, { recursive: true, force: true }).catch(() => undefined);
            throw failure.reason;
        }
        return results;
    }
    async downloadOne(input) {
        const receiptIdentity = {
            accountScope: input.accountScope,
            commandId: input.commandId,
            conversationId: input.conversationId,
            localConversationId: input.localConversationId,
            attachmentId: input.ref.attachmentId,
        };
        const reusable = await this.reuseMaterializedReceipt(receiptIdentity, input.workspaceDir);
        if (reusable)
            return reusable;
        await this.receipts?.save(receiptIdentity, 'downloading');
        let descriptor;
        try {
            descriptor = await this.httpsApi.getAttachmentDownloadUrl(input.ref.attachmentId, {
                signal: input.signal,
            });
        }
        catch {
            if (input.signal?.aborted)
                throw new Error('ATTACHMENT_DOWNLOAD_CANCELLED');
            throw new Error('ATTACHMENT_DOWNLOAD_URL_FAILED');
        }
        const attachment = (0, attachmentSecurity_1.validateDescriptor)(descriptor, input.ref.attachmentId, input.conversationId);
        const filename = (0, attachmentSecurity_1.safeFilename)(attachment.name, input.ref.attachmentId);
        const mimeType = (0, attachmentSecurity_1.readString)(attachment.mime_type) || (0, security_1.getMimeFromFilename)(filename);
        (0, attachmentSecurity_1.assertSafeMimeType)(mimeType);
        const expectedSize = (0, attachmentSecurity_1.readSize)(attachment.size_bytes);
        if (expectedSize !== undefined && expectedSize > security_1.MAX_EXTERNAL_ATTACHMENT_BYTES) {
            throw new Error('ATTACHMENT_TOO_LARGE');
        }
        const expectedHash = (0, attachmentSecurity_1.normalizeSha256)(attachment.hash);
        const response = await this.fetchWithSafeRedirects((0, attachmentSecurity_1.requireString)(descriptor.download_url, 'ATTACHMENT_DOWNLOAD_URL_INVALID'), input.signal);
        if (!response.ok || !response.body)
            throw new Error('ATTACHMENT_DOWNLOAD_FAILED');
        const uniqueFilename = `${(0, security_1.stableDigest)(input.ref.attachmentId, 10)}-${filename}`;
        const targetPath = node_path_1.default.join(input.targetDir, uniqueFilename);
        const partialPath = `${targetPath}.${(0, node_crypto_1.randomUUID)()}.partial`;
        const handle = await promises_2.default.open(partialPath, 'wx', 0o600);
        const hash = (0, node_crypto_1.createHash)('sha256');
        let sizeBytes = 0;
        const reader = response.body.getReader();
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done)
                    break;
                if (!value?.byteLength)
                    continue;
                sizeBytes += value.byteLength;
                if (sizeBytes > security_1.MAX_EXTERNAL_ATTACHMENT_BYTES)
                    throw new Error('ATTACHMENT_TOO_LARGE');
                input.reserveBytes(value.byteLength);
                hash.update(value);
                await handle.write(value);
            }
            await handle.sync();
        }
        catch (error) {
            await reader.cancel().catch(() => undefined);
            await handle.close().catch(() => undefined);
            await promises_2.default.rm(partialPath, { force: true }).catch(() => undefined);
            if (input.signal?.aborted)
                throw new Error('ATTACHMENT_DOWNLOAD_CANCELLED');
            throw error;
        }
        await handle.close();
        const actualHash = hash.digest('hex');
        if (expectedSize !== undefined && expectedSize !== sizeBytes) {
            await promises_2.default.rm(partialPath, { force: true }).catch(() => undefined);
            throw new Error('ATTACHMENT_SIZE_MISMATCH');
        }
        if (expectedHash !== undefined && expectedHash !== actualHash) {
            await promises_2.default.rm(partialPath, { force: true }).catch(() => undefined);
            throw new Error('ATTACHMENT_HASH_MISMATCH');
        }
        await this.receipts?.save(receiptIdentity, 'verified', {
            name: filename,
            mimeType,
            sizeBytes,
            sha256: actualHash,
        });
        await (0, attachmentSecurity_1.installWithoutOverwrite)(partialPath, targetPath, sizeBytes, actualHash);
        const relativePath = node_path_1.default.relative(input.workspaceDir, targetPath).split(node_path_1.default.sep).join('/');
        if (!relativePath || relativePath.startsWith('../') || node_path_1.default.isAbsolute(relativePath)) {
            throw new Error('ATTACHMENT_PATH_UNSAFE');
        }
        const result = {
            attachmentId: input.ref.attachmentId,
            name: filename,
            relativePath,
            mimeType,
            sizeBytes,
            sha256: actualHash,
        };
        await this.receipts?.save(receiptIdentity, 'materialized', {
            name: result.name,
            relativePath: result.relativePath,
            mimeType: result.mimeType,
            sizeBytes: result.sizeBytes,
            sha256: result.sha256,
            errorCode: undefined,
        });
        return result;
    }
    async reuseMaterializedReceipt(identity, workspaceDir) {
        const receipt = await this.receipts?.get(identity);
        if (receipt?.state !== 'materialized' ||
            !receipt.name ||
            !receipt.relativePath ||
            !receipt.mimeType ||
            receipt.sizeBytes === undefined ||
            !receipt.sha256) {
            return undefined;
        }
        const targetPath = node_path_1.default.resolve(workspaceDir, ...receipt.relativePath.split('/'));
        if (!(0, attachmentSecurity_1.isPathInside)(node_path_1.default.resolve(workspaceDir), targetPath))
            return undefined;
        try {
            const stat = await promises_2.default.lstat(targetPath);
            if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== receipt.sizeBytes) {
                return undefined;
            }
            if ((await (0, attachmentSecurity_1.hashFile)(targetPath)) !== receipt.sha256)
                return undefined;
        }
        catch {
            return undefined;
        }
        return {
            attachmentId: identity.attachmentId,
            name: receipt.name,
            relativePath: receipt.relativePath,
            mimeType: receipt.mimeType,
            sizeBytes: receipt.sizeBytes,
            sha256: receipt.sha256,
        };
    }
    async fetchWithSafeRedirects(url, signal) {
        let current = url;
        for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
            await (0, attachmentSecurity_1.validateDownloadUrl)(current, this.allowHttp, this.resolveHost);
            let response;
            try {
                response = await this.fetchImpl(current, { redirect: 'manual', signal });
            }
            catch {
                if (signal?.aborted)
                    throw new Error('ATTACHMENT_DOWNLOAD_CANCELLED');
                throw new Error('ATTACHMENT_DOWNLOAD_FAILED');
            }
            if (![301, 302, 303, 307, 308].includes(response.status))
                return response;
            if (redirects === MAX_REDIRECTS)
                throw new Error('ATTACHMENT_REDIRECT_LIMIT');
            const location = response.headers.get('location');
            if (!location)
                throw new Error('ATTACHMENT_DOWNLOAD_FAILED');
            current = new URL(location, current).toString();
        }
        throw new Error('ATTACHMENT_REDIRECT_LIMIT');
    }
}
exports.MobileAttachmentMaterializer = MobileAttachmentMaterializer;
function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
//# sourceMappingURL=mobileAttachmentMaterializer.js.map