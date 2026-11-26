"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MobileRelayDiagnostics = void 0;
class MobileRelayDiagnostics {
    deps;
    constructor(deps) {
        this.deps = deps;
    }
    getSnapshot() {
        return this.capture(0);
    }
    async capture(attempt) {
        const accountScope = this.deps.getAccountScope();
        if (!accountScope)
            return this.emptySnapshot();
        const [commands, acks, events, artifacts] = await Promise.all([
            this.deps.listCommands(accountScope),
            this.deps.listAcks(accountScope),
            this.deps.listEvents(accountScope),
            this.deps.listArtifacts(accountScope),
        ]);
        if (accountScope !== this.deps.getAccountScope()) {
            return attempt === 0 ? this.capture(1) : this.emptySnapshot();
        }
        return this.createSnapshot({
            accountActive: true,
            pendingCommands: commands.filter(command => !isTerminalCommand(command.state)).length,
            pendingAcks: acks.filter(record => !record.deliveredAt).length,
            pendingEvents: events.filter(record => !record.deliveredAt).length,
            pendingArtifacts: artifacts.filter(artifact => isPendingArtifact(artifact.state)).length,
            failedArtifacts: artifacts.filter(artifact => artifact.state === 'failed').length,
            attachments: this.deps.getAttachmentTransferCount(accountScope),
            artifacts: this.deps.getArtifactTransferCount(accountScope),
        });
    }
    emptySnapshot() {
        return this.createSnapshot({
            accountActive: false,
            pendingCommands: 0,
            pendingAcks: 0,
            pendingEvents: 0,
            pendingArtifacts: 0,
            failedArtifacts: 0,
            attachments: 0,
            artifacts: 0,
        });
    }
    createSnapshot(input) {
        return {
            schemaVersion: 1,
            generatedAt: (this.deps.now?.() || new Date()).toISOString(),
            appVersion: this.deps.appVersion,
            platform: this.deps.platform,
            accountActive: input.accountActive,
            modules: {
                trustedDevice: this.deps.getTrustedState().status,
                relay: this.deps.getRelayState().status,
                historySync: this.deps.isHistorySyncRunning() ? 'running' : 'stopped',
            },
            queues: {
                pendingCommands: input.pendingCommands,
                pendingAcks: input.pendingAcks,
                pendingEvents: input.pendingEvents,
                pendingArtifacts: input.pendingArtifacts,
                failedArtifacts: input.failedArtifacts,
            },
            transfers: {
                attachments: input.attachments,
                artifacts: input.artifacts,
            },
        };
    }
}
exports.MobileRelayDiagnostics = MobileRelayDiagnostics;
function isTerminalCommand(state) {
    return state === 'completed' || state === 'rejected' || state === 'failed';
}
function isPendingArtifact(state) {
    return state !== 'confirmed' && state !== 'failed' && state !== 'missing_on_desktop';
}
//# sourceMappingURL=mobileRelayDiagnostics.js.map