"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerExternalSources = registerExternalSources;
const node_crypto_1 = require("node:crypto");
/** Uses the existing Office managers, behind the same sender/lifetime fence as local sources. */
function registerExternalSources(options) {
    const { handle, checkOpen, mutate } = options;
    const data = () => Promise.resolve().then(() => __importStar(require('../../data-sources/dataSourceManager')));
    const database = () => Promise.resolve().then(() => __importStar(require('../../data-sources/dbConnectionManager')));
    async function restoreDatabaseState(restore, finalError = new Error('EXTERNAL_DATABASE_SYNC_FAILED')) {
        if (!restore().success)
            throw new Error('EXTERNAL_DATABASE_ROLLBACK_FAILED');
        try {
            await options.reconcileDatabases?.();
        }
        catch {
            throw new Error('EXTERNAL_DATABASE_ROLLBACK_SYNC_FAILED');
        }
        throw finalError;
    }
    const vaultView = (source) => ({
        id: source.id,
        name: source.name,
        rootPath: source.rootPath,
        type: 'obsidian_vault',
        status: source.status,
        lastSyncedAt: source.lastSyncedAt,
        partial: source.isTruncated === true,
    });
    async function vault(id) {
        const source = (await (await data()).listDataSources()).find(s => s.id === id && s.type === 'obsidian_vault');
        if (!source || source.type !== 'obsidian_vault')
            throw new Error('EXTERNAL_SOURCE_MISSING');
        return source;
    }
    handle('desktop-client:list-vault-sources', async (_payload, check) => {
        const sources = await (await data()).listDataSources();
        checkOpen(check);
        return sources
            .filter((s) => s.type === 'obsidian_vault')
            .map(vaultView);
    });
    handle('desktop-client:add-vault-source', (_payload, check) => mutate(check, async () => {
        const selected = await options.chooseDirectory();
        checkOpen(check);
        if (!selected)
            return null;
        const result = await (await data()).createObsidianVaultSource(selected);
        checkOpen(check);
        const { checkObsidianCliStatus } = await Promise.resolve().then(() => __importStar(require('../../data-sources/obsidianCliManager')));
        const status = await checkObsidianCliStatus().catch(() => null);
        checkOpen(check);
        const hostConfig = await Promise.resolve().then(() => __importStar(require('../../data-sources/obsidianHostConfig')));
        const previousHostConfig = hostConfig.readObsidianHostConfigSync();
        let hostConfigChanged = false;
        try {
            await hostConfig.enableObsidianHostConfig(result.source, status);
            hostConfigChanged = true;
            checkOpen(check);
            await options.applyVaultRuntime();
            checkOpen(check);
        }
        catch (error) {
            try {
                await hostConfig.restoreObsidianHostConfig(previousHostConfig);
                if (hostConfigChanged)
                    await options.applyVaultRuntime();
                if (!result.alreadyExists) {
                    await (await data()).removeDataSource(result.source.id);
                }
            }
            catch {
                throw new Error('EXTERNAL_VAULT_SYNC_FAILED');
            }
            throw error;
        }
        return vaultView(result.source);
    }));
    handle('desktop-client:rescan-vault-source', (payload, check) => mutate(check, async () => {
        const source = await vault(payload.sourceId);
        checkOpen(check);
        await (await data()).rescanLocalDirectorySource(source.id);
        checkOpen(check);
    }));
    handle('desktop-client:remove-vault-source', (payload, check) => mutate(check, async () => {
        const source = await vault(payload.sourceId);
        checkOpen(check);
        const hostConfig = await Promise.resolve().then(() => __importStar(require('../../data-sources/obsidianHostConfig')));
        await hostConfig.disableObsidianHostConfig();
        checkOpen(check);
        try {
            await options.applyVaultRuntime();
        }
        catch {
            throw new Error('EXTERNAL_VAULT_SYNC_FAILED');
        }
        checkOpen(check);
        options.revoke(source.id);
        try {
            await (await data()).removeDataSource(source.id);
        }
        catch (error) {
            const { checkObsidianCliStatus } = await Promise.resolve().then(() => __importStar(require('../../data-sources/obsidianCliManager')));
            const status = await checkObsidianCliStatus().catch(() => null);
            try {
                await hostConfig.enableObsidianHostConfig(source, status);
                await options.applyVaultRuntime();
            }
            catch {
                throw new Error('EXTERNAL_VAULT_SYNC_FAILED');
            }
            throw error;
        }
        checkOpen(check);
    }));
    handle('desktop-client:search-vault-source', async (payload, check) => {
        const source = await vault(payload.sourceId);
        if (payload.query !== undefined &&
            (typeof payload.query !== 'string' || payload.query.length > 200))
            throw new Error('THIRD_PARTY_INVALID_QUERY');
        checkOpen(check);
        const result = await (await data()).searchDataSourceFiles({
            sourceType: 'obsidian_vault',
            sourceIds: [source.id],
            query: String(payload.query || ''),
            limit: 500,
        });
        checkOpen(check);
        return {
            files: result.files.map(options.publishFile),
            partial: result.partial === true || result.total >= 500,
        };
    });
    async function input(payload) {
        const text = (key, optional = false, max = 256) => {
            const value = payload[key];
            if (optional && value === undefined)
                return '';
            if (typeof value !== 'string' ||
                (!optional && !value.trim()) ||
                value.length > max ||
                /[\0\r\n]/.test(value))
                throw new Error('EXTERNAL_INVALID_INPUT');
            return key === 'password' ? value : value.trim();
        };
        if (!['mysql', 'postgres', 'sqlserver'].includes(String(payload.dbType)) ||
            !Number.isInteger(payload.port) ||
            Number(payload.port) < 1 ||
            Number(payload.port) > 65535 ||
            typeof payload.readOnly !== 'boolean' ||
            typeof payload.useSsl !== 'boolean' ||
            (payload.trustServerCertificate !== undefined &&
                typeof payload.trustServerCertificate !== 'boolean'))
            throw new Error('EXTERNAL_INVALID_INPUT');
        const db = await database();
        const name = text('name', true);
        const existing = name ? db.getExistingDbConnectionEntry(name) : undefined;
        if (name && existing?._dbMeta?.kind !== 'database')
            throw new Error('EXTERNAL_SOURCE_MISSING');
        if (existing && existing._dbMeta?.dbType !== payload.dbType)
            throw new Error('EXTERNAL_INVALID_INPUT');
        const tables = payload.allowedTables;
        if (tables !== undefined &&
            (!Array.isArray(tables) ||
                tables.length > 500 ||
                tables.some(t => typeof t !== 'string' || !t.trim() || t.length > 256 || /[\0\r\n]/.test(t))))
            throw new Error('EXTERNAL_INVALID_INPUT');
        const newPassword = text('password', true, 2048);
        const existingMeta = existing?._dbMeta;
        const canReusePassword = existingMeta?.kind === 'database' &&
            existingMeta.dbType === payload.dbType &&
            existingMeta.host === text('host') &&
            existingMeta.port === Number(payload.port) &&
            existingMeta.database === text('database') &&
            existingMeta.user === text('user');
        if (existing && !newPassword && !canReusePassword)
            throw new Error('EXTERNAL_PASSWORD_REQUIRED');
        const value = {
            name: name || undefined,
            displayName: text('displayName'),
            dbType: payload.dbType,
            host: text('host'),
            port: Number(payload.port),
            database: text('database'),
            user: text('user'),
            password: db.resolveEffectivePassword(payload.dbType, canReusePassword ? existing : undefined, newPassword),
            readOnly: payload.readOnly,
            useSsl: payload.useSsl,
            ...(payload.dbType === 'sqlserver'
                ? { trustServerCertificate: payload.trustServerCertificate === true }
                : {}),
            allowedTables: tables,
        };
        return { db, value };
    }
    handle('desktop-client:list-database-sources', async (_payload, check) => {
        const db = await database();
        checkOpen(check);
        return db.listDbConnections(); // Metadata only; never return MCP commands, env or passwords.
    });
    handle('desktop-client:test-database-source', async (payload, check) => {
        const { db, value } = await input(payload);
        checkOpen(check);
        const result = await db.testDbConnection(value);
        checkOpen(check);
        return { success: result.success, tableCount: result.tableCount };
    });
    handle('desktop-client:list-database-tables', async (payload, check) => {
        const { db, value } = await input(payload);
        if (payload.tableQuery !== undefined &&
            (typeof payload.tableQuery !== 'string' || payload.tableQuery.length > 200))
            throw new Error('EXTERNAL_INVALID_INPUT');
        const tableQuery = typeof payload.tableQuery === 'string' ? payload.tableQuery.trim() : '';
        checkOpen(check);
        const result = await db.listDbTables(value, tableQuery);
        checkOpen(check);
        return { success: result.success, tables: result.tables, partial: result.partial === true };
    });
    handle('desktop-client:save-database-source', (payload, check) => mutate(check, async () => {
        const { db, value } = await input(payload);
        checkOpen(check);
        const result = await db.testDbConnection(value);
        checkOpen(check);
        if (!result.success)
            throw new Error('EXTERNAL_DATABASE_TEST_FAILED');
        const name = value.name || `database-${(0, node_crypto_1.randomUUID)()}`;
        const previous = value.name ? db.getExistingDbConnectionEntry(value.name) : undefined;
        if (!db.saveDbConnection(name, value).success)
            throw new Error('EXTERNAL_DATABASE_SAVE_FAILED');
        try {
            checkOpen(check);
        }
        catch (error) {
            return restoreDatabaseState(() => previous ? db.restoreDbConnectionEntry(name, previous) : db.deleteDbConnection(name), error instanceof Error ? error : new Error(String(error)));
        }
        try {
            await options.reconcileDatabases?.();
        }
        catch {
            return restoreDatabaseState(() => previous ? db.restoreDbConnectionEntry(name, previous) : db.deleteDbConnection(name));
        }
        checkOpen(check);
        return { name, synchronized: true };
    }));
    handle('desktop-client:remove-database-source', (payload, check) => mutate(check, async () => {
        const db = await database();
        checkOpen(check);
        if (typeof payload.name !== 'string')
            throw new Error('EXTERNAL_SOURCE_MISSING');
        const name = payload.name;
        const existing = db.getExistingDbConnectionEntry(name);
        if (existing?._dbMeta?.kind !== 'database')
            throw new Error('EXTERNAL_SOURCE_MISSING');
        const disabled = db.disableDbConnectionEntry(name);
        if (!disabled.success || !disabled.entry)
            throw new Error('EXTERNAL_DATABASE_SAVE_FAILED');
        try {
            await options.reconcileDatabases?.();
        }
        catch {
            return restoreDatabaseState(() => db.restoreDbConnectionEntry(name, existing));
        }
        if (!db.deleteDbConnection(name).success)
            return restoreDatabaseState(() => db.restoreDbConnectionEntry(name, existing), new Error('EXTERNAL_DATABASE_SAVE_FAILED'));
        try {
            await options.reconcileDatabases?.();
        }
        catch {
            return restoreDatabaseState(() => db.restoreDbConnectionEntry(name, existing));
        }
        checkOpen(check);
    }));
}
//# sourceMappingURL=externalSourceHost.js.map