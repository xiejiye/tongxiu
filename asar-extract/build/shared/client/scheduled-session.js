"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isScheduledWorkspace = isScheduledWorkspace;
exports.isScheduledSession = isScheduledSession;
const scheduledRunId = /^schedule-run-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
function isScheduledWorkspace(path) {
    return scheduledRunId.test(path.split(/[\\/]/).filter(Boolean).at(-1) || '');
}
/** Includes legacy runs that predate the explicit result-conversation origin. */
function isScheduledSession(session) {
    return (session.clientOrigin?.kind === 'schedule-result' ||
        !!session.clientSidebarOpenedAt ||
        scheduledRunId.test(session.id || '') ||
        isScheduledWorkspace(session.workspace_dir || ''));
}
//# sourceMappingURL=scheduled-session.js.map