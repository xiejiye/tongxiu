"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createTaskDefaults = createTaskDefaults;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const external_session_1 = require("../../../../shared/client/external-session");
function createTaskDefaults(userData, defaultWorkspace) {
    const file = node_path_1.default.join(userData, 'task-workspaces.json');
    let entries = [{ id: 'default', path: defaultWorkspace, taskType: 'general' }];
    function retainDefault(next) {
        if (next.some(item => item.id === 'default'))
            return next;
        return [...next, entries.find(item => item.id === 'default')];
    }
    if (node_fs_1.default.existsSync(file)) {
        const stat = node_fs_1.default.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
            throw new Error('工作区配置无效');
        const parsed = JSON.parse(node_fs_1.default.readFileSync(file, 'utf8'));
        if (!Array.isArray(parsed) ||
            !parsed.length ||
            parsed.some(item => !item ||
                typeof item.id !== 'string' ||
                typeof item.path !== 'string' ||
                !node_path_1.default.isAbsolute(item.path) ||
                node_path_1.default.resolve(item.path) !== item.path ||
                !['general', 'code'].includes(item.taskType) ||
                (item.explicitlySelected !== undefined && item.explicitlySelected !== true) ||
                (item.sidebarOrigin !== undefined && item.sidebarOrigin !== 'mobile-relay')) ||
            new Set(parsed.map(item => item.id)).size !== parsed.length)
            throw new Error('工作区配置无效');
        // The default entry follows the current client default; custom selections stay intact.
        entries = retainDefault(parsed.map((item) => item.id === 'default' ? { ...item, path: defaultWorkspace } : item));
    }
    function save(next) {
        next = retainDefault(next);
        const temporary = `${file}.${(0, node_crypto_1.randomUUID)()}.tmp`;
        try {
            node_fs_1.default.writeFileSync(temporary, JSON.stringify(next), { mode: 0o600, flag: 'wx' });
            node_fs_1.default.renameSync(temporary, file);
            entries = next;
        }
        finally {
            if (node_fs_1.default.existsSync(temporary))
                node_fs_1.default.unlinkSync(temporary);
        }
    }
    function resolve(id = entries[0].id) {
        const entry = entries.find(item => item.id === id);
        if (!entry)
            throw new Error('请选择已授权的工作目录');
        return { ...entry };
    }
    const publicEntry = (entry) => ({
        id: entry.id,
        path: entry.path,
        taskType: entry.taskType,
    });
    function recentEntries(projects) {
        const recent = projects.slice(0, 10);
        if (!recent.some(item => item.id === 'default'))
            recent.splice(9, 1, projects.find(item => item.id === 'default'));
        return recent;
    }
    const snapshot = () => {
        const projects = entries.map(publicEntry);
        return { current: projects[0], recent: recentEntries(projects), projects };
    };
    async function sidebarSnapshot(storage, check) {
        const saved = entries.map(entry => ({ ...entry }));
        const hidden = new Map();
        const verified = new Map();
        await Promise.all(saved.map(async (entry) => {
            if (entry.explicitlySelected)
                return;
            const id = node_path_1.default.basename(entry.path);
            if (!(0, external_session_1.isMobileRelaySessionId)(id) || entry.path !== node_path_1.default.join(userData, 'mnt', id))
                return;
            const session = await storage.getSession(id);
            check();
            if (!session) {
                if (entry.sidebarOrigin === 'mobile-relay')
                    hidden.set(entry.id, entry.path);
                return;
            }
            if (session.id !== id ||
                session.workspace_dir !== entry.path ||
                (session.clientBinding && session.clientBinding.workspaceDir !== entry.path) ||
                session.clientWorkspaceGrant ||
                session.workspace_binding !== undefined ||
                session.clientOrigin)
                return;
            hidden.set(entry.id, entry.path);
            verified.set(entry.id, entry.path);
        }));
        check();
        // Persist presentation provenance against the live entries so awaited reads never undo a choice.
        let changed = false;
        const next = entries.map(entry => {
            if (entry.explicitlySelected ||
                entry.sidebarOrigin === 'mobile-relay' ||
                verified.get(entry.id) !== entry.path)
                return entry;
            changed = true;
            return { ...entry, sidebarOrigin: 'mobile-relay' };
        });
        if (changed)
            save(next);
        const projects = entries.map(entry => {
            const item = publicEntry(entry);
            if (entry.explicitlySelected)
                return { ...item, sidebarProject: true };
            return hidden.get(entry.id) === entry.path ? { ...item, sidebarProject: false } : item;
        });
        return { current: projects[0], recent: recentEntries(projects), projects };
    }
    // Selection remembers an authorized path; the Agent prepares it when a task starts.
    function selectPersisted(directory, explicitlySelected = false) {
        if (!node_path_1.default.isAbsolute(directory) || node_path_1.default.resolve(directory) !== directory)
            throw new Error('工作区路径无效');
        const entry = {
            ...(entries.find(item => item.path === directory) || {
                id: (0, node_crypto_1.randomUUID)(),
                path: directory,
                taskType: 'general',
            }),
            ...(explicitlySelected ? { explicitlySelected: true } : {}),
        };
        save([entry, ...entries.filter(item => item.id !== entry.id)]);
        return snapshot();
    }
    return {
        snapshot,
        sidebarSnapshot,
        resolve,
        selectPersisted,
        choose(directory) {
            const canonical = node_fs_1.default.realpathSync(directory);
            if (!node_fs_1.default.statSync(canonical).isDirectory())
                throw new Error('请选择文件夹');
            return selectPersisted(canonical, true);
        },
        update(input) {
            const entry = resolve(input.workspaceId);
            if (input.taskType !== undefined && input.taskType !== 'general' && input.taskType !== 'code')
                throw new Error('任务类型无效');
            if (input.taskType)
                entry.taskType = input.taskType;
            save([entry, ...entries.filter(item => item.id !== entry.id)]);
            return snapshot();
        },
    };
}
//# sourceMappingURL=taskDefaults.js.map