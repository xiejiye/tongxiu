"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MobileRelayRetention = void 0;
exports.cleanupStaleAttachmentPartials = cleanupStaleAttachmentPartials;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const DAY_MS = 24 * 60 * 60_000;
const COMMAND_RETENTION_MS = 30 * DAY_MS;
const DELIVERED_EVENT_RETENTION_MS = 7 * DAY_MS;
const ATTACHMENT_PARTIAL_RETENTION_MS = DAY_MS;
class MobileRelayRetention {
    deps;
    constructor(deps) {
        this.deps = deps;
    }
    async run(accountScope, signal) {
        throwIfAborted(signal);
        const now = this.deps.now?.() || new Date();
        const commandCutoff = new Date(now.getTime() - COMMAND_RETENTION_MS);
        const deliveredEventCutoff = new Date(now.getTime() - DELIVERED_EVENT_RETENTION_MS);
        const attachmentCutoff = new Date(now.getTime() - ATTACHMENT_PARTIAL_RETENTION_MS);
        const [mappings, acks] = await Promise.all([
            this.deps.mappings.list(accountScope),
            this.deps.acks.list(accountScope),
        ]);
        throwIfAborted(signal);
        const confirmedTerminalCommandIds = new Set(acks
            .filter(ack => Boolean(ack.deliveredAt) &&
            (ack.ack.status === 'completed' ||
                ack.ack.status === 'rejected' ||
                ack.ack.status === 'failed'))
            .map(ack => ack.commandId));
        const workspaceDirs = Array.from(new Set(mappings.flatMap(mapping => typeof mapping.workspaceDir === 'string' ? [mapping.workspaceDir] : [])));
        const partialFiles = await (this.deps.cleanupPartials || cleanupStaleAttachmentPartials)(workspaceDirs, attachmentCutoff, signal);
        throwIfAborted(signal);
        const [attachmentReceipts, deliveredEvents, terminalCommands] = await Promise.all([
            this.deps.attachments.pruneStalePartialBefore(accountScope, attachmentCutoff),
            this.deps.events.pruneDeliveredBefore(accountScope, deliveredEventCutoff),
            this.deps.commands.pruneTerminalBefore(accountScope, commandCutoff, confirmedTerminalCommandIds),
        ]);
        throwIfAborted(signal);
        const deliveredAcks = await this.deps.acks.pruneDeliveredBefore(accountScope, commandCutoff);
        throwIfAborted(signal);
        const expiredDeletedMappings = mappings.filter(mapping => mapping.state === 'deleted' && isBefore(mapping.updatedAt, commandCutoff));
        let checkpoints = 0;
        let attachmentConversationReceipts = 0;
        let artifactReceipts = 0;
        for (const mapping of expiredDeletedMappings) {
            throwIfAborted(signal);
            if (await this.deps.checkpoints.remove(accountScope, mapping.localConversationId)) {
                checkpoints += 1;
            }
            attachmentConversationReceipts += await this.deps.attachments.removeConversation(accountScope, mapping.localConversationId);
            artifactReceipts += await this.deps.artifacts.removeConversation(accountScope, mapping.localConversationId);
        }
        throwIfAborted(signal);
        const expiredDeletedMappingIds = new Set(expiredDeletedMappings.map(mapping => mapping.localConversationId));
        const deletedMappings = await this.deps.mappings.pruneDeletedBefore(accountScope, commandCutoff, expiredDeletedMappingIds);
        return {
            terminalCommands,
            deliveredAcks,
            deliveredEvents,
            attachmentReceipts,
            partialFiles,
            deletedMappings: deletedMappings.length,
            checkpoints,
            attachmentConversationReceipts,
            artifactReceipts,
        };
    }
}
exports.MobileRelayRetention = MobileRelayRetention;
async function cleanupStaleAttachmentPartials(workspaceDirs, cutoff, signal) {
    let removed = 0;
    for (const workspaceDir of new Set(workspaceDirs)) {
        throwIfAborted(signal);
        if (!node_path_1.default.isAbsolute(workspaceDir))
            continue;
        let workspaceRealPath;
        try {
            workspaceRealPath = await promises_1.default.realpath(workspaceDir);
        }
        catch (error) {
            if (isMissing(error))
                continue;
            throw error;
        }
        const configuredInputRoot = node_path_1.default.join(workspaceRealPath, '.remote-input');
        let inputRoot;
        try {
            const rootStat = await promises_1.default.lstat(configuredInputRoot);
            if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
                continue;
            inputRoot = await promises_1.default.realpath(configuredInputRoot);
            if (!isInside(workspaceRealPath, inputRoot))
                continue;
        }
        catch (error) {
            if (isMissing(error))
                continue;
            throw error;
        }
        let commandEntries;
        try {
            commandEntries = await promises_1.default.readdir(inputRoot, { withFileTypes: true });
        }
        catch (error) {
            if (isMissing(error))
                continue;
            throw error;
        }
        for (const commandEntry of commandEntries) {
            throwIfAborted(signal);
            if (!commandEntry.isDirectory() || commandEntry.isSymbolicLink())
                continue;
            const commandDir = node_path_1.default.join(inputRoot, commandEntry.name);
            if (!isInside(inputRoot, commandDir))
                continue;
            let commandRealPath;
            let fileEntries;
            try {
                const commandStat = await promises_1.default.lstat(commandDir);
                if (!commandStat.isDirectory() || commandStat.isSymbolicLink())
                    continue;
                commandRealPath = await promises_1.default.realpath(commandDir);
                if (!isInside(inputRoot, commandRealPath))
                    continue;
                fileEntries = await promises_1.default.readdir(commandRealPath, { withFileTypes: true });
            }
            catch (error) {
                if (isMissing(error))
                    continue;
                throw error;
            }
            for (const fileEntry of fileEntries) {
                throwIfAborted(signal);
                if (!fileEntry.isFile() ||
                    fileEntry.isSymbolicLink() ||
                    !fileEntry.name.endsWith('.partial')) {
                    continue;
                }
                const partialPath = node_path_1.default.join(commandRealPath, fileEntry.name);
                if (!isInside(commandRealPath, partialPath))
                    continue;
                try {
                    const stat = await promises_1.default.lstat(partialPath);
                    if (!stat.isFile() || stat.isSymbolicLink() || stat.mtimeMs >= cutoff.getTime()) {
                        continue;
                    }
                    const partialRealPath = await promises_1.default.realpath(partialPath);
                    if (!isInside(commandRealPath, partialRealPath) ||
                        !isInside(inputRoot, partialRealPath)) {
                        continue;
                    }
                    const currentCommandRealPath = await promises_1.default.realpath(commandDir);
                    if (currentCommandRealPath !== commandRealPath)
                        continue;
                    await promises_1.default.rm(partialRealPath, { force: true });
                    removed += 1;
                }
                catch (error) {
                    if (isMissing(error))
                        continue;
                    throw error;
                }
            }
        }
    }
    return removed;
}
function throwIfAborted(signal) {
    if (signal?.aborted)
        throw new DOMException('The operation was aborted', 'AbortError');
}
function isInside(root, target) {
    const relative = node_path_1.default.relative(root, target);
    return Boolean(relative) && !relative.startsWith('..') && !node_path_1.default.isAbsolute(relative);
}
function isMissing(error) {
    return error?.code === 'ENOENT';
}
function isBefore(value, cutoff) {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && timestamp < cutoff.getTime();
}
//# sourceMappingURL=mobileRelayRetention.js.map