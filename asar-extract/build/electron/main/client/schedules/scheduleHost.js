"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.publicScheduleTask = publicScheduleTask;
exports.createClientScheduleHost = createClientScheduleHost;
const node_crypto_1 = require("node:crypto");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const scheduleBindings_1 = require("./scheduleBindings");
const scheduleFiles_1 = require("./scheduleFiles");
const scheduleInput_1 = require("./scheduleInput");
const connector_status_1 = require("../../../../shared/client/connector-status");
const scheduleManager_1 = require("../../schedules/scheduleManager");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
function storedId(file) {
    return `stored:${(0, node_crypto_1.createHash)('sha256').update(file.path).digest('hex')}`;
}
function publicScheduleTask(task) {
    const { uploadedFiles, sourceBindings, ...record } = task;
    return {
        ...record,
        sourceBindingCount: sourceBindings.length,
        localSourceBindings: (0, scheduleBindings_1.clientLocalBindings)(sourceBindings),
        otherSourceBindingCount: sourceBindings.filter(binding => !(0, scheduleBindings_1.isClientLocalBinding)(binding))
            .length,
        files: uploadedFiles.map(file => ({
            id: storedId(file),
            fileName: file.name,
            size: file.size || 0,
        })),
    };
}
function createClientScheduleHost(options) {
    let closed = false, revision = 0, initialization, error;
    let chain = Promise.resolve();
    let shutdown;
    let generation = 0;
    let suspension;
    const uploads = (0, scheduleFiles_1.createScheduleFileGrants)();
    const workspaces = new Map();
    const snapshot = (tasks) => ({
        revision: ++revision,
        tasks: tasks.map(publicScheduleTask),
        ...(error ? { error } : {}),
    });
    const unsubscribe = scheduleManager_1.scheduleManager.onChange(tasks => {
        if (!closed)
            options.emit(snapshot(tasks));
    });
    function checkOpen(check) {
        if (closed)
            throw new Error('定时任务服务已关闭');
        if (options.isAuthenticated?.() === false)
            throw new Error('请先登录客户端');
        check();
    }
    function start(retry = false) {
        if (closed)
            return Promise.reject(new Error('定时任务服务已关闭'));
        if (options.isAuthenticated?.() === false)
            return Promise.reject(new Error('请先登录客户端'));
        const owner = generation;
        const active = () => !closed && owner === generation && options.isAuthenticated?.() !== false;
        if (retry && error)
            initialization = undefined;
        initialization ??= (async () => {
            await suspension;
            if (!active())
                return;
            const tasks = await scheduleManager_1.scheduleManager.listTasks();
            if (!active())
                return;
            if (tasks.some(task => task.status === 'active' && task.triggerType !== 'manual'))
                await options.prepareRuntime();
            if (!active())
                return;
            await scheduleManager_1.scheduleManager.start();
            if (!active())
                return;
            error = undefined;
        })().catch(reason => {
            if (!active())
                return;
            scheduleManager_1.scheduleManager.stop();
            error = reason instanceof Error ? reason.message : '定时任务初始化失败';
        });
        return initialization;
    }
    async function task(id) {
        if (typeof id !== 'string' || !/^schedule-task-[0-9a-f-]{36}$/.test(id))
            throw new Error('任务标识无效');
        const value = (await scheduleManager_1.scheduleManager.listTasks()).find(task => task.id === id);
        if (!value)
            throw new Error('当前客户端中不存在该任务');
        return value;
    }
    function mutate(check, operation) {
        const result = chain
            .catch(() => { })
            .then(async () => {
            await start();
            checkOpen(check);
            if (error)
                throw new Error(error);
            return operation();
        });
        chain = result;
        return result;
    }
    return {
        start,
        async resume() {
            const owner = generation;
            await start();
            if (!closed && owner === generation && options.isAuthenticated?.() !== false && !error)
                await scheduleManager_1.scheduleManager.compensateMissedToday('resume');
        },
        register(handle) {
            handle('desktop-client:get-schedule-tasks', async (_payload, check) => {
                await start(true);
                checkOpen(check);
                const tasks = await scheduleManager_1.scheduleManager.listTasks();
                checkOpen(check);
                return snapshot(tasks);
            });
            handle('desktop-client:choose-schedule-workspace', async (_payload, check) => {
                checkOpen(check);
                const selected = await options.chooseWorkspace();
                checkOpen(check);
                if (!selected)
                    return null;
                const root = await promises_1.default.realpath(selected), stat = await promises_1.default.stat(root);
                checkOpen(check);
                if (!stat.isDirectory() ||
                    node_path_1.default.parse(root).root === root ||
                    root === (await promises_1.default.realpath(node_os_1.default.homedir())))
                    throw new Error('请选择具体任务目录，不要选择磁盘根目录或个人主目录');
                if (workspaces.size >= 32)
                    workspaces.delete(workspaces.keys().next().value);
                const token = (0, node_crypto_1.randomUUID)();
                workspaces.set(token, { path: root, dev: stat.dev, ino: stat.ino });
                return { token, path: root };
            });
            handle('desktop-client:upload-schedule-attachment', (payload, check) => uploads.upload(payload, () => checkOpen(check)));
            handle('desktop-client:remove-schedule-attachment', (payload, check) => {
                checkOpen(check);
                if (typeof payload.fileId !== 'string')
                    throw new Error('附件标识无效');
                return uploads.remove((0, scheduleFiles_1.scheduleDraftId)(payload.sessionId), payload.fileId);
            });
            handle('desktop-client:save-schedule-task', (payload, check) => mutate(check, async () => {
                const fields = (0, scheduleInput_1.clientScheduleFields)(payload), draft = (0, scheduleFiles_1.scheduleDraftId)(payload.draftId);
                const existing = payload.id === undefined ? undefined : await task(payload.id);
                if (existing?.executionAgent === 'remote_agent')
                    throw new Error('远程定时任务尚未实现，不会自动改成本地执行');
                const available = new Set(await options.skillNames());
                if (fields.skillNames.some(name => !available.has(name)))
                    throw new Error('部分 Skill 不可用，请重新选择');
                let workspaceDir = existing?.workspaceDir;
                if (payload.workspaceToken === null)
                    workspaceDir = undefined;
                else if (payload.workspaceToken !== undefined) {
                    const grant = typeof payload.workspaceToken === 'string'
                        ? workspaces.get(payload.workspaceToken)
                        : undefined;
                    if (!grant)
                        throw new Error('工作区未由当前窗口选择');
                    const current = await promises_1.default.lstat(grant.path);
                    if (!current.isDirectory() ||
                        current.isSymbolicLink() ||
                        current.dev !== grant.dev ||
                        current.ino !== grant.ino ||
                        (await promises_1.default.realpath(grant.path)) !== grant.path)
                        throw new Error('已选工作区发生变化，请重新选择');
                    workspaceDir = grant.path;
                }
                if (!Array.isArray(payload.fileIds) ||
                    payload.fileIds.length > 20 ||
                    payload.fileIds.some(id => typeof id !== 'string'))
                    throw new Error('附件列表无效，最多 20 个文件');
                const files = [...new Set(payload.fileIds)].map(id => {
                    if (id.startsWith('stored:')) {
                        const file = existing?.uploadedFiles.find(file => storedId(file) === id);
                        if (!file)
                            throw new Error('附件不属于当前任务');
                        return file;
                    }
                    return uploads.resolve(draft, id);
                });
                for (const file of files) {
                    const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(node_path_1.default.join(options.userData, 'schedule-assets'), file.path);
                    if (!entry.stat.isFile() || entry.stat.nlink !== 1)
                        throw new Error('任务附件不可用');
                }
                checkOpen(check);
                const sourceBindings = payload.localSourceBindings === undefined && payload.sourceReferenceIds === undefined
                    ? undefined
                    : [
                        ...(payload.preserveOtherSourceBindings === false
                            ? []
                            : (existing?.sourceBindings || []).filter(binding => !(0, scheduleBindings_1.isClientLocalBinding)(binding))),
                        ...(payload.localSourceBindings === undefined
                            ? (0, scheduleBindings_1.clientLocalBindings)(existing?.sourceBindings || [])
                            : await (options.validateLocalBindings ||
                                (async () => {
                                    throw new Error('本地数据源选择器不可用');
                                }))(payload.localSourceBindings, (0, scheduleBindings_1.clientLocalBindings)(existing?.sourceBindings || []))),
                        ...(payload.sourceReferenceIds === undefined
                            ? []
                            : (options.resolveSourceReferenceIds ||
                                (() => {
                                    throw new Error('外部数据源选择器不可用');
                                }))(payload.sourceReferenceIds)),
                    ];
                checkOpen(check);
                const input = {
                    ...fields,
                    workspaceDir,
                    uploadedFiles: files,
                    ...(sourceBindings ? { sourceBindings } : {}),
                };
                const saved = existing
                    ? await scheduleManager_1.scheduleManager.updateTask(existing.id, input)
                    : await scheduleManager_1.scheduleManager.createTask(input);
                return publicScheduleTask(saved);
            }));
            handle('desktop-client:set-schedule-task-connectors', (payload, check) => mutate(check, async () => {
                const current = await task(payload.id);
                checkOpen(check);
                if (current.executionAgent === 'remote_agent')
                    throw new Error('远程定时任务尚未实现，不会自动改成本地执行');
                return publicScheduleTask(await scheduleManager_1.scheduleManager.updateTask(current.id, {
                    connectorIds: (0, connector_status_1.normalizeConnectorIds)(payload.connectorIds),
                }));
            }));
            handle('desktop-client:set-schedule-task-enabled', (payload, check) => mutate(check, async () => {
                if (typeof payload.enabled !== 'boolean')
                    throw new Error('任务开关无效');
                const current = await task(payload.id);
                checkOpen(check);
                if ((current.status === 'active') === payload.enabled)
                    return publicScheduleTask(current);
                return publicScheduleTask(await scheduleManager_1.scheduleManager.toggleTask(current.id));
            }));
            handle('desktop-client:delete-schedule-tasks', (payload, check) => mutate(check, async () => {
                if (!Array.isArray(payload.ids) || !payload.ids.length || payload.ids.length > 10)
                    throw new Error('删除任务列表无效');
                const tasks = await Promise.all(payload.ids.map(id => task(id)));
                checkOpen(check);
                return scheduleManager_1.scheduleManager.deleteTasks(tasks.map(task => task.id));
            }));
            handle('desktop-client:run-schedule-task', (payload, check) => mutate(check, async () => {
                const current = await task(payload.id);
                checkOpen(check);
                await options.prepareRuntime();
                checkOpen(check);
                return scheduleManager_1.scheduleManager.triggerNow(current.id);
            }));
            handle('desktop-client:cancel-schedule-task', (payload, check) => mutate(check, async () => {
                const current = await task(payload.id);
                checkOpen(check);
                return scheduleManager_1.scheduleManager.cancelTask(current.id);
            }));
        },
        async suspend() {
            generation++;
            const starting = initialization;
            initialization = undefined;
            // Stop the timer immediately, including while runtime preparation is pending.
            // A subsequent login waits for this stop before starting another scheduler.
            suspension = Promise.all([starting?.catch(() => { }), scheduleManager_1.scheduleManager.stopAndWait()]).then(() => { });
            await suspension;
        },
        retire() {
            closed = true;
            unsubscribe();
            shutdown = scheduleManager_1.scheduleManager.stopAndWait();
        },
        async settled() {
            await suspension;
            await initialization;
            await chain.catch(() => { });
            await shutdown;
            await scheduleManager_1.scheduleManager.stopAndWait();
            await uploads.dispose();
            workspaces.clear();
        },
    };
}
//# sourceMappingURL=scheduleHost.js.map