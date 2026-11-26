"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerScheduleResults = registerScheduleResults;
function registerScheduleResults(dependencies) {
    const { handle, resultConversations } = dependencies;
    handle('desktop-client:open-schedule-conversation', (payload, check) => {
        // Opening a saved result neither sends a prompt nor changes another run's state.
        return resultConversations.open(payload, check);
    });
}
//# sourceMappingURL=registerScheduleResults.js.map