"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.scheduleConversationId = scheduleConversationId;
exports.publicResultConversation = publicResultConversation;
exports.createScheduleConversationService = createScheduleConversationService;
const node_crypto_1 = require("node:crypto");
const node_path_1 = __importDefault(require("node:path"));
const localFileAccess_1 = require("../../workspace/localFileAccess");
/** An opaque, deterministic UUID-shaped key enables retry; the key is never workspace authority. */
function scheduleConversationId(taskId, runId) {
    const bytes = (0, node_crypto_1.createHash)('sha256')
        .update(JSON.stringify(['office-desktop-schedule-result-v1', taskId, runId]))
        .digest()
        .subarray(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function publicResultConversation(record) {
    return {
        id: String(record.id),
        title: String(record.title),
        workspace_dir: String(record.workspace_dir),
        expertSelection: record.expertSelection || null,
    };
}
function createScheduleConversationService(options) {
    const pending = new Map();
    async function open(payload, check) {
        if (typeof payload.id !== 'string' ||
            !/^schedule-task-[0-9a-f-]{36}$/.test(payload.id) ||
            typeof payload.runId !== 'string' ||
            !/^schedule-run-[0-9a-f-]{36}$/.test(payload.runId))
            throw new Error('任务或运行记录标识无效');
        const taskId = payload.id, runId = payload.runId, id = scheduleConversationId(taskId, runId);
        let operation = pending.get(id);
        if (!operation) {
            operation = (async () => {
                const task = (await options.scheduler.listTasks()).find(task => task.id === taskId);
                const run = task?.runs.find(run => run.id === runId);
                if (!task || !run || run.status !== 'success' || !run.output?.trim())
                    throw new Error('该任务运行还没有可继续对话的成功结果');
                if (typeof run.workspaceDir !== 'string' || !node_path_1.default.isAbsolute(run.workspaceDir))
                    throw new Error('SCHEDULE_RESULT_WORKSPACE_UNAVAILABLE');
                const workspace = await (0, localFileAccess_1.resolveWorkspaceEntry)(run.workspaceDir, '').catch(() => {
                    throw new Error('SCHEDULE_RESULT_WORKSPACE_UNAVAILABLE');
                });
                if (workspace.path !== node_path_1.default.resolve(run.workspaceDir))
                    throw new Error('原任务工作区已变化，请检查目录');
                check();
                if (run.conversationSessionId &&
                    run.conversationSessionId !== id &&
                    (await options.storage.getSession(run.conversationSessionId))) {
                    throw new Error('此结果已关联其他现有对话，不会覆盖该关联');
                }
                let record = await options.storage.getSession(id);
                const origin = { kind: 'schedule-result', taskId, runId };
                if (record &&
                    (record.clientOrigin?.kind !== origin.kind ||
                        record.clientOrigin?.taskId !== taskId ||
                        record.clientOrigin?.runId !== runId ||
                        record.clientWorkspaceGrant?.path !== workspace.path))
                    throw new Error('结果对话关联冲突，不会覆盖已有对话');
                if (!record) {
                    const now = Date.now();
                    const messageBase = { created_at: now, updated_at: now };
                    // Use original Office semantic message types, not a fabricated Agent run or copied permissions.
                    record = await options.storage.createSessionWithMessages({
                        id,
                        title: task.name.trim(),
                        chat_type: 'local_agent',
                        available: false,
                        workspace_dir: workspace.path,
                        created_at: now,
                        last_chatted_at: now,
                        clientOrigin: origin,
                        clientWorkspaceGrant: { version: 1, ...origin, path: workspace.path },
                        clientBinding: { workspaceDir: workspace.path },
                    }, [
                        // Legacy runs may not have an instruction snapshot. Import only their
                        // actual result rather than inventing a question from today's task config.
                        ...(run.prompt?.trim()
                            ? [
                                {
                                    ...messageBase,
                                    role: 'user',
                                    type: 'text',
                                    content: run.prompt.trim(),
                                    turn_id: `schedule_user_${id}`,
                                    uuid: `schedule_user_${id}`,
                                },
                            ]
                            : []),
                        {
                            ...messageBase,
                            role: 'assistant',
                            type: 'generate',
                            content: run.output.trim(),
                            turn_id: `schedule_assistant_${id}`,
                            uuid: `schedule_assistant_${id}`,
                            message_config: {
                                deep_think: false,
                                enable_web_search: false,
                                skill_template_codes: [],
                            },
                        },
                    ]);
                }
                check();
                const linked = await options.scheduler.linkRunConversation(taskId, runId, id, run.conversationSessionId);
                check();
                if (linked.conversationSessionId !== id)
                    throw new Error('任务结果已关联其他对话，请刷新后重试');
                if (record.available === false &&
                    !(await options.storage.updateSession(id, { available: true })))
                    throw new Error('结果对话未能完成保存，请重试');
                check();
                return publicResultConversation({ ...record, available: true });
            })();
            pending.set(id, operation);
            void operation.then(() => pending.delete(id), () => pending.delete(id));
        }
        const result = await operation;
        check();
        return result;
    }
    return {
        open,
        async settled() {
            await Promise.allSettled([...pending.values()]);
        },
    };
}
//# sourceMappingURL=scheduleConversation.js.map