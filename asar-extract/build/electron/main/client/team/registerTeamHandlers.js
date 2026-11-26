"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerTeamHandlers = registerTeamHandlers;
const node_path_1 = __importDefault(require("node:path"));
const teamDocumentAI_1 = require("./teamDocumentAI");
const teamFileMaterializer_1 = require("./teamFileMaterializer");
const teamTaskWorkspace_1 = require("./teamTaskWorkspace");
function registerTeamHandlers({ handle, profile, chooseDirectory, account, onAccountChange, documentRunner, }) {
    const files = new teamFileMaterializer_1.TeamFileMaterializer();
    const workspaces = new teamTaskWorkspace_1.TeamTaskWorkspaceManager(node_path_1.default.join(profile.userData, 'team-workspaces'), files, () => account().profile?.id || '');
    const documentRequests = new Map();
    const owners = new Map();
    const revoke = (ownerId) => {
        documentRequests.get(ownerId)?.controller.abort();
        files.revoke(ownerId);
        owners.delete(ownerId);
    };
    let unsubscribe;
    const checkedOwner = (check, ownerId) => {
        check();
        const actor = account().profile?.id;
        if (!actor)
            throw new Error('TEAM_WORKSPACE_AUTH_REQUIRED');
        // Subscribe on first Team access, without eagerly creating the host account at startup.
        unsubscribe ??= onAccountChange(state => {
            for (const [ownerId, actor] of owners) {
                if (state.status !== 'signed-in' || state.profile?.id !== actor)
                    revoke(ownerId);
            }
        });
        const previous = owners.get(ownerId);
        if (previous && previous !== actor)
            revoke(ownerId);
        owners.set(ownerId, actor);
        return () => {
            check();
            if (account().profile?.id !== actor) {
                revoke(ownerId);
                throw new Error('TEAM_WORKSPACE_AUTH_REQUIRED');
            }
        };
    };
    handle('desktop-client:team-cancel-document-generation', (payload, check, event) => {
        checkedOwner(check, event.sender.id)();
        const request = documentRequests.get(event.sender.id);
        if (request && request.requestId === payload.requestId)
            request.controller.abort();
    });
    handle('desktop-client:team-suggest-document', async (payload, check, event) => {
        const current = checkedOwner(check, event.sender.id);
        if (typeof payload.requestId !== 'string' ||
            !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(payload.requestId))
            throw new Error('TEAM_DOCUMENT_REQUEST_INVALID');
        if (documentRequests.has(event.sender.id))
            throw new Error('TEAM_DOCUMENT_REQUEST_BUSY');
        const request = { requestId: payload.requestId, controller: new AbortController() };
        documentRequests.set(event.sender.id, request);
        const abort = () => request.controller.abort();
        const navigate = (_event, _url, _inPlace, mainFrame) => {
            if (mainFrame)
                abort();
        };
        event.sender.once('destroyed', abort);
        event.sender.on('did-start-navigation', navigate);
        let streamSize = 0;
        try {
            const result = await (0, teamDocumentAI_1.generateTeamDocumentSuggestion)(payload, documentRunner, {
                requestId: request.requestId,
                signal: request.controller.signal,
                onUpdate: update => {
                    if (request.controller.signal.aborted)
                        return;
                    try {
                        current();
                    }
                    catch {
                        abort();
                        return;
                    }
                    streamSize += update.text.length;
                    if (streamSize > 400000) {
                        abort();
                        return;
                    }
                    event.sender.send('desktop-client:team-document-generation', {
                        requestId: request.requestId,
                        ...update,
                    });
                },
            });
            current();
            if (request.controller.signal.aborted)
                throw new Error('TEAM_DOCUMENT_REQUEST_CANCELLED');
            return result;
        }
        catch (error) {
            current();
            throw error;
        }
        finally {
            event.sender.removeListener('destroyed', abort);
            event.sender.removeListener('did-start-navigation', navigate);
            documentRequests.delete(event.sender.id);
        }
    });
    handle('desktop-client:team-select-project-directory', async (_payload, check, event) => {
        const current = checkedOwner(check, event.sender.id);
        if (!chooseDirectory)
            throw new Error('TEAM_WORKSPACE_AUTH_REQUIRED');
        const directory = await chooseDirectory(profile.workspace);
        current();
        if (!directory)
            return { cancelled: true };
        await files.grant(event.sender.id, directory);
        current();
        event.sender.once('destroyed', () => revoke(event.sender.id));
        return { cancelled: false, workspaceDir: directory };
    });
    handle('desktop-client:team-prepare-workspace', async (payload, check, event) => {
        const current = checkedOwner(check, event.sender.id);
        const result = await workspaces.prepare(event.sender.id, payload);
        current();
        return result;
    });
    handle('desktop-client:team-materialize', async (payload, check, event) => {
        const current = checkedOwner(check, event.sender.id);
        const result = await files.materialize(event.sender.id, payload);
        current();
        return result;
    });
    handle('desktop-client:team-cancel', (payload, check, event) => {
        const current = checkedOwner(check, event.sender.id);
        if (typeof payload.requestId !== 'string')
            throw new Error('TEAM_FILE_REQUEST_INVALID');
        files.cancel(event.sender.id, payload.requestId);
        current();
    });
    handle('desktop-client:team-describe-artifacts', async (payload, check, event) => {
        const current = checkedOwner(check, event.sender.id);
        const result = await workspaces.describe(payload.workspace, payload.references);
        current();
        return result;
    });
    handle('desktop-client:team-bundle-artifacts', async (payload, check, event) => {
        const current = checkedOwner(check, event.sender.id);
        const result = await workspaces.bundle(payload.workspace, payload.references);
        current();
        return result;
    });
    handle('desktop-client:team-read-artifact', async (payload, check, event) => {
        const current = checkedOwner(check, event.sender.id);
        const result = await workspaces.read(payload.workspace, payload.reference);
        current();
        return result;
    });
    return {
        workspaces,
        dispose() {
            unsubscribe?.();
            for (const ownerId of owners.keys())
                revoke(ownerId);
        },
    };
}
//# sourceMappingURL=registerTeamHandlers.js.map