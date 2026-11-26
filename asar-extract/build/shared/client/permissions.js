"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.safetyPermissionResources = void 0;
exports.canApproveLocalAgentPermission = canApproveLocalAgentPermission;
/** Safety approvals must name the exact command; other scopes retain their policy. */
function canApproveLocalAgentPermission(request) {
    return (request.scope !== 'safety' ||
        (typeof request.command === 'string' && Boolean(request.command.trim())));
}
exports.safetyPermissionResources = {
    zh: {
        title: '需要确认危险命令',
        description: '本地 Agent 准备执行一个高风险命令。请核对下方实际命令后再决定是否允许。',
        command: '即将执行的命令',
        reason: '原因',
        missingCommand: '命令详情缺失，无法批准。请取消并重试。',
        fallbackReason: '该命令需要你确认后才能执行。',
        cancel: '取消',
        allowOnce: '仅本次允许',
        allowAlways: '持续允许',
    },
    en: {
        title: 'Confirm dangerous command',
        description: 'The local Agent is about to run a high-risk command. Review the exact command below before allowing it.',
        command: 'Command to run',
        reason: 'Reason',
        missingCommand: 'Command details are missing, so approval is unavailable. Cancel and try again.',
        fallbackReason: 'This command requires your confirmation before it can run.',
        cancel: 'Cancel',
        allowOnce: 'Allow once',
        allowAlways: 'Always allow',
    },
    ja: {
        title: '危険なコマンドの確認',
        description: 'ローカル Agent が高リスクのコマンドを実行しようとしています。許可する前に、以下の実際のコマンドを確認してください。',
        command: '実行するコマンド',
        reason: '理由',
        missingCommand: 'コマンドの詳細がないため許可できません。キャンセルして再度お試しください。',
        fallbackReason: 'このコマンドの実行には確認が必要です。',
        cancel: 'キャンセル',
        allowOnce: '今回のみ許可',
        allowAlways: '常に許可',
    },
};
//# sourceMappingURL=permissions.js.map