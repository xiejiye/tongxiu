"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeDesktopAuthState = normalizeDesktopAuthState;
exports.isTrustedDesktopAuthUrl = isTrustedDesktopAuthUrl;
exports.readDesktopAuthState = readDesktopAuthState;
exports.resolveAuthoritativeAccessToken = resolveAuthoritativeAccessToken;
exports.onDesktopAuthStateChanged = onDesktopAuthStateChanged;
exports.updateDesktopAuthState = updateDesktopAuthState;
exports.migrateDesktopAuthState = migrateDesktopAuthState;
exports.clearDesktopAuthState = clearDesktopAuthState;
const boxAgentAuthFile_1 = require("../agent/boxAgentAuthFile");
const MAX_TOKEN_LENGTH = 64 * 1024;
const MAX_IDENTITY_LENGTH = 1024;
const LOCAL_DEVELOPMENT_RENDERER_ORIGIN = 'http://localhost:44218';
const stateListeners = new Set();
function normalizeValue(value, maxLength) {
    if (typeof value !== 'string')
        return undefined;
    const normalized = value.trim();
    if (!normalized || normalized.length > maxLength)
        return undefined;
    return normalized;
}
function normalizeDesktopAuthState(value) {
    if (!value || typeof value !== 'object')
        return {};
    const state = value;
    return {
        accessToken: normalizeValue(state.accessToken, MAX_TOKEN_LENGTH),
        refreshToken: normalizeValue(state.refreshToken, MAX_TOKEN_LENGTH),
        officeIdentity: normalizeValue(state.officeIdentity, MAX_IDENTITY_LENGTH),
        officeOrgName: normalizeValue(state.officeOrgName, MAX_IDENTITY_LENGTH),
        officeOrgRole: normalizeValue(state.officeOrgRole, MAX_IDENTITY_LENGTH),
    };
}
function compactState(state) {
    return Object.fromEntries(Object.entries(state).filter(([, value]) => typeof value === 'string' && value.length > 0));
}
function isTrustedDesktopAuthUrl(rawUrl, options = {}) {
    try {
        const url = new URL(rawUrl);
        if (url.protocol === 'app:' && url.hostname === 'raccoon') {
            return true;
        }
        return (options.allowLocalDevelopmentRenderer === true &&
            url.origin === LOCAL_DEVELOPMENT_RENDERER_ORIGIN);
    }
    catch {
        return false;
    }
}
function readDesktopAuthState() {
    return compactState(normalizeDesktopAuthState((0, boxAgentAuthFile_1.readBoxAgentDesktopAuthState)()));
}
function resolveAuthoritativeAccessToken(requestedAccessToken) {
    const accessToken = readDesktopAuthState().accessToken || '';
    const requested = normalizeValue(requestedAccessToken, MAX_TOKEN_LENGTH) || '';
    return {
        accessToken,
        ignoredStaleToken: Boolean(requested && requested !== accessToken),
    };
}
function notifyDesktopAuthStateChanged() {
    const state = readDesktopAuthState();
    for (const listener of stateListeners) {
        listener(state);
    }
}
function onDesktopAuthStateChanged(listener) {
    stateListeners.add(listener);
    return () => stateListeners.delete(listener);
}
async function updateDesktopAuthState(patch) {
    const rawPatch = patch && typeof patch === 'object' ? patch : {};
    const currentState = readDesktopAuthState();
    const nextState = { ...currentState };
    for (const field of [
        'accessToken',
        'refreshToken',
        'officeIdentity',
        'officeOrgName',
        'officeOrgRole',
    ]) {
        if (!Object.prototype.hasOwnProperty.call(rawPatch, field))
            continue;
        const maxLength = field === 'accessToken' || field === 'refreshToken' ? MAX_TOKEN_LENGTH : MAX_IDENTITY_LENGTH;
        const value = normalizeValue(rawPatch[field], maxLength);
        if (value) {
            nextState[field] = value;
        }
        else {
            delete nextState[field];
        }
    }
    (0, boxAgentAuthFile_1.writeBoxAgentDesktopAuthState)(compactState(nextState));
    notifyDesktopAuthStateChanged();
    return { persisted: true };
}
async function migrateDesktopAuthState(patch) {
    const currentState = readDesktopAuthState();
    if (currentState.accessToken || currentState.refreshToken) {
        return { migrated: false, persisted: false };
    }
    const migrationState = compactState(normalizeDesktopAuthState(patch));
    if (!migrationState.accessToken) {
        return { migrated: false, persisted: false };
    }
    const result = await updateDesktopAuthState(migrationState);
    return { migrated: true, persisted: result.persisted };
}
async function clearDesktopAuthState() {
    (0, boxAgentAuthFile_1.clearBoxAgentDesktopAuthState)();
    notifyDesktopAuthStateChanged();
}
//# sourceMappingURL=desktopAuthState.js.map