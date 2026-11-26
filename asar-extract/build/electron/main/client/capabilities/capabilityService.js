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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.clientSkill = clientSkill;
exports.createClientCapabilities = createClientCapabilities;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const service_1 = require("./experts/service");
const skillService = __importStar(require("../../skills/skillManager"));
const skills_1 = require("../../../../shared/client/skills");
const workspaceFiles_1 = require("../workspace/workspaceFiles");
const defaults = { ...skillService, ...service_1.expertDefaults };
function identifier(value, label) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(value))
        throw new Error(`${label}无效`);
    return value;
}
function text(value, label, max = 1_000_000) {
    if (typeof value !== 'string' || !value.trim() || value.length > max)
        throw new Error(`${label}无效`);
    return value;
}
function clientSkill(skill) {
    if (skill.source === 'connector' || skill.source === 'expert')
        throw new Error('连接器技能由连接器管理');
    const { name, description, enabled, category, displayName, author, source } = skill;
    return { name, description, enabled, category, displayName, author, source };
}
/** Original Office services remain owners of validation, moderation, persistence and dependencies. */
function createClientCapabilities(options, services = defaults) {
    let tail = Promise.resolve();
    let mutations = 0;
    // Skill、专家、设置和会话选择共用写队列；配置写入不打断正在执行的轮次，
    // 但仍阻止新轮次在写入中启动，会话选择和账号操作保留执行中门禁。
    async function mutate(check, operation, sessionId, configuration = false) {
        mutations++;
        const result = tail.then(async () => {
            check();
            if (!configuration)
                options.assertCanMutate(sessionId);
            return operation();
        });
        tail = result.then(() => undefined, () => undefined);
        try {
            return await result;
        }
        finally {
            mutations--;
        }
    }
    const configure = (check, operation) => mutate(check, operation, undefined, true);
    async function skill(name, userOnly = false) {
        const id = identifier(name, '技能名称');
        const found = (await services.listSkills({ includeDisabled: true })).find(item => item.name === id && item.source !== 'connector' && item.source !== 'expert');
        if (!found || (userOnly && (found.source !== 'user' || (0, skills_1.isBuiltinSkill)(found))))
            throw new Error(userOnly ? '只能修改用户安装的技能' : '技能不存在');
        return found;
    }
    async function validateUserSkillFile(current) {
        const root = node_path_1.default.join(options.agentHome, 'skills');
        const directory = await promises_1.default.lstat(node_path_1.default.join(root, current.name));
        const file = await promises_1.default.lstat(node_path_1.default.join(root, current.name, 'SKILL.md'));
        if (!directory.isDirectory() ||
            directory.isSymbolicLink() ||
            !file.isFile() ||
            file.isSymbolicLink() ||
            file.nlink !== 1)
            throw new Error('只能修改普通用户技能文件');
        const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(root, node_path_1.default.join(current.name, 'SKILL.md'));
        if (!entry.stat.isFile() || entry.stat.nlink !== 1)
            throw new Error('技能文件不可用');
    }
    const experts = (0, service_1.createExpertService)({
        ...options.expert,
        runMutation: configure,
        releaseExpert: options.releaseExpert,
    }, services);
    return {
        assertReadyForSession() {
            if (mutations)
                throw new Error('能力配置正在保存，请稍后发送');
        },
        runMutation: mutate,
        runConfigurationMutation: configure,
        async list() {
            const [skills, catalog] = await Promise.all([
                services.listSkills({ includeDisabled: true }),
                experts.list(),
            ]);
            return {
                skills: skills
                    .filter(item => item.source !== 'connector' && item.source !== 'expert')
                    .map(clientSkill),
                ...catalog,
            };
        },
        experts,
        resolveSelection: experts.resolveSelection,
        async detail(payload) {
            const current = await skill(payload.name);
            const root = current.source === 'user' ? node_path_1.default.join(options.agentHome, 'skills') : options.runtimeRoot;
            const requested = current.path || node_path_1.default.join(options.agentHome, 'skills', current.name, 'SKILL.md');
            const file = await (0, workspaceFiles_1.readClientWorkspaceFile)(root, requested);
            const bytes = new Uint8Array(file.bytes);
            return {
                skill: clientSkill(current),
                truncated: bytes.length > 1024 * 1024,
                content: new TextDecoder().decode(bytes.subarray(0, 1024 * 1024)) +
                    (bytes.length > 1024 * 1024 ? '\n\n… (内容过长，已截断)' : ''),
            };
        },
        enable: (payload, check) => configure(check, async () => {
            if (typeof payload.enabled !== 'boolean')
                throw new Error('技能开关无效');
            const current = await skill(payload.name);
            check();
            return clientSkill((await services.setSkillEnabled(current.name, payload.enabled)).skill);
        }),
        createSkill: (payload, check) => configure(check, async () => {
            const name = text(payload.name, '技能名称', 200), description = text(payload.description, '技能描述', 2000);
            const instructions = payload.instructions === undefined || payload.instructions === ''
                ? ''
                : text(payload.instructions, '技能说明');
            return clientSkill(await services.createQuickSkill({ name, description, instructions }));
        }),
        updateSkill: (payload, check) => configure(check, async () => {
            const current = await skill(payload.name, true);
            await validateUserSkillFile(current);
            const content = text(payload.content, '技能内容');
            check();
            const result = await services.updateSkillDetail(current.name, content);
            return { ...result, skill: clientSkill(result.skill) };
        }),
        removeSkill: (payload, check) => configure(check, async () => {
            const current = await skill(payload.name, true);
            await validateUserSkillFile(current);
            check();
            return services.uninstallSkill(current.name);
        }),
        importSkill: (payload, check) => configure(check, async () => {
            if (payload.kind !== 'zip' && payload.kind !== 'directory')
                throw new Error('技能来源无效');
            const source = await options.chooseSkillSource(payload.kind);
            check();
            if (!source)
                return { cancelled: true };
            const installed = payload.kind === 'zip'
                ? await services.installSkillFromZip(source)
                : await services.installSkillFromDirectory(source);
            return { cancelled: false, skill: clientSkill(installed) };
        }),
    };
}
//# sourceMappingURL=capabilityService.js.map