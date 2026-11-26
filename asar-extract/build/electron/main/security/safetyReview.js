"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getChangedDisplayName = getChangedDisplayName;
exports.collectChangedMcpFields = collectChangedMcpFields;
exports.reviewText = reviewText;
exports.reviewFields = reviewFields;
const electron_log_1 = __importDefault(require("electron-log"));
const safetyReview_1 = require("../../../src/lib/safetyReview");
const desktopAuthState_1 = require("../account/desktopAuthState");
const requestHeaders_1 = require("../client/requestHeaders");
const scheduleAuth_1 = require("../schedules/scheduleAuth");
function getChangedDisplayName(value, previousValue, generatedValues) {
    const name = value?.trim();
    if (!name || name === previousValue?.trim())
        return undefined;
    const generatedNames = generatedValues.map(item => item?.trim()).filter(Boolean);
    return generatedNames.includes(name) ? undefined : name;
}
function collectChangedMcpFields(previous, next, excludedNames) {
    const fields = [];
    for (const [serverName, value] of Object.entries(next)) {
        if (excludedNames.has(serverName) || !value || typeof value !== 'object')
            continue;
        const nextServer = value;
        const previousValue = previous[serverName];
        const previousServer = previousValue && typeof previousValue === 'object'
            ? previousValue
            : undefined;
        if (!previousServer)
            fields.push({ name: 'name', value: serverName });
        if (nextServer.command !== previousServer?.command && typeof nextServer.command === 'string') {
            fields.push({ name: 'command', value: nextServer.command });
        }
        if (JSON.stringify(nextServer.args) !== JSON.stringify(previousServer?.args)) {
            const args = Array.isArray(nextServer.args)
                ? nextServer.args.map(item => String(item)).join(' ')
                : '';
            if (args)
                fields.push({ name: 'args', value: args });
        }
    }
    return fields;
}
// 启动脚本会注入对应环境：本地 test，安装包 production。
const REVIEW_URL = `${process.env.NEXT_PUBLIC_API_URL}${process.env.NEXT_PUBLIC_BASIC_API_PREFIX}/safety_review/v1/text`;
const TIMEOUT_MS = 15_000;
async function getToken() {
    const auth = (0, desktopAuthState_1.readDesktopAuthState)();
    if (auth.accessToken || auth.refreshToken) {
        try {
            return await (0, scheduleAuth_1.getDesktopAccessToken)();
        }
        catch {
            throw new Error((0, safetyReview_1.getSafetyErrorMessage)(200003));
        }
    }
    throw new Error((0, safetyReview_1.getSafetyErrorMessage)(200001));
}
/**
 * 统一文字检测入口：POST /safety_review/v1/text，正文为 { content, resource }。
 * resource 是后端检测分类，不是页面或字段名；nickname 也可能检测会话标题。
 *
 * 当前直接调用清单（仅本客户端，不代表其它产品或后端内部的检测）：
 * - api/localApi.ts / handleSqliteSession：nickname，PATCH 会话的 title（默认“新会话”跳过）。
 * - api/localApi.ts / handleLocalProfile：nickname，PATCH 资料的 displayName、username。
 * - schedules/scheduleManager.ts / reviewTaskContent：command，创建/修改任务的 name、prompt。
 * - experts/profiles.ts / reviewProfileContent：command，创建/修改专家或专家团的完整配置 JSON。
 * - skills/skillManager.ts / draftQuickSkill：command，润色前的名称、描述、补充说明组成的 Markdown。
 * - skills/skillManager.ts / createQuickSkill：command，最终要写入的 SKILL.md。
 * - skills/skillManager.ts / createSkillFromBlueprint：command，蓝图中的 SKILL.md。
 * - skills/skillManager.ts / updateSkillDetail：command，修改后最终要写入的 SKILL.md。
 * - agent/boxAgentMemory.ts / writeMemoryEntries：query，新增/修改的记忆 title、content（含问卷）。
 *
 * reviewFields 会保留 [字段名] 标记：nickname 内容中的 [title] 对应会话，
 * [displayName]/[username] 对应资料。上述 nickname 是 Local API 路径，不能直接等同于
 * 新桌面独立的 local-profile.json 写入或 createConversationTitles.rename 路径。
 * 排查时结合 resource、字段标记、客户端版本和响应 X-Raccoon-Request-Id；页面头只作辅助。
 * 当前没有直接调用 websearch/file/share/response；复制/分享导入专家和 skipReview 记忆不走此入口。
 * 新增或修改调用时同步此清单。生成前检查和最终写入检查独立，不缓存结果以绕过最后检查。
 */
async function reviewText(content, resource) {
    const text = content.trim();
    if (!text)
        return;
    const token = await getToken();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response;
    try {
        response = await fetch(REVIEW_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
                // 原生 fetch 不经过云端 API，在实际发请求处补统一来源头。
                ...(0, requestHeaders_1.clientRequestHeaders)(),
            },
            body: JSON.stringify({ content: text, resource }),
            signal: controller.signal,
        });
    }
    catch {
        throw new Error(safetyReview_1.SAFETY_FAILED_MESSAGE);
    }
    finally {
        clearTimeout(timeout);
    }
    let body;
    try {
        body = (await response.json());
    }
    catch {
        throw new Error(safetyReview_1.SAFETY_FAILED_MESSAGE);
    }
    const requestId = response.headers.get('X-Raccoon-Request-Id')?.trim() || undefined;
    if (body.code === 100031) {
        electron_log_1.default.info('[safety-review] skipped oversized content', { requestId, code: body.code });
        return;
    }
    if (!response.ok) {
        electron_log_1.default.warn('[safety-review] request failed', {
            requestId,
            status: response.status,
            code: body.code,
            message: body.message,
        });
        throw new Error((0, safetyReview_1.getSafetyErrorMessage)(body.code));
    }
    if (body.data?.passed === false) {
        electron_log_1.default.warn('[safety-review] content rejected', {
            requestId,
            code: body.code,
            message: body.message,
        });
        throw new Error(safetyReview_1.SAFETY_REJECTED_MESSAGE);
    }
    if (body.data?.passed !== true)
        throw new Error(safetyReview_1.SAFETY_FAILED_MESSAGE);
}
/** 只合并属于同一 resource 的字段；来源不同的内容应分别调用。 */
async function reviewFields(fields, resource) {
    const content = fields
        .map(({ name, value }) => ({ name: name.trim(), value: value?.trim() }))
        .filter(field => field.name && field.value)
        .map(field => `[${field.name}]\n${field.value}`)
        .join('\n\n');
    if (content)
        await reviewText(content, resource);
}
//# sourceMappingURL=safetyReview.js.map