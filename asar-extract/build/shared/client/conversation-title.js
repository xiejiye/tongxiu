"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isGenericConversationTitle = void 0;
exports.localAgentRequestTitle = localAgentRequestTitle;
const GENERIC_TITLES = new Set([
    '',
    '本地会话',
    '新对话',
    '新会话',
    '未命名任务',
    'New conversation',
    '新しい会話',
]);
const normalize = (value) => value
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
const isGenericConversationTitle = (title) => GENERIC_TITLES.has(normalize(title));
exports.isGenericConversationTitle = isGenericConversationTitle;
/** OfficeV3 getLocalAgentTaskTitle: derive the first request title without a model call. */
function localAgentRequestTitle(title = '', visibleInput = '', manual = false) {
    const normalizedTitle = normalize(title);
    if (normalizedTitle && (manual || !(0, exports.isGenericConversationTitle)(normalizedTitle)))
        return normalizedTitle.slice(0, 15);
    const input = visibleInput
        .split('<hidden_appshot_context>')[0]
        .split('<selected_expert_team_task>')[0]
        .split('<selected_expert_task>')[0];
    return (normalize(input) || normalizedTitle).slice(0, 15);
}
//# sourceMappingURL=conversation-title.js.map