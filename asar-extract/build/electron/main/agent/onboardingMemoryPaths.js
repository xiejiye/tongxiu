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
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveOnboardingMemoryPaths = resolveOnboardingMemoryPaths;
const path = __importStar(require("node:path"));
/** Product-specific roots; path.join alone cannot decide where a product stores data. */
function resolveOnboardingMemoryPaths({ homeDir: home, platform, env, }) {
    const paths = platform === 'win32' ? path.win32 : path.posix;
    const absolute = (value) => {
        let result = value?.trim();
        if (!result)
            return;
        if (result === '~')
            result = home;
        else if (/^~[/\\]/.test(result))
            result = paths.join(home, result.slice(2));
        if (!paths.isAbsolute(result))
            return;
        if (platform === 'win32' && !/^(?:[a-z]:[/\\]|\\\\)/i.test(result))
            return;
        return paths.normalize(result);
    };
    const unique = (values) => {
        const seen = new Set();
        return values.filter((value) => {
            if (!value)
                return false;
            const key = platform === 'win32' ? value.toLowerCase() : value;
            if (seen.has(key))
                return false;
            seen.add(key);
            return true;
        });
    };
    const profile = env.OPENCLAW_PROFILE?.trim();
    const profileRoot = profile && profile !== 'default' && /^[a-z0-9_-]+$/i.test(profile)
        ? paths.join(home, `.openclaw-${profile}`)
        : undefined;
    const localAppData = absolute(env.LOCALAPPDATA) ?? paths.join(home, 'AppData', 'Local');
    return {
        openClawStateRoots: unique([
            absolute(env.OPENCLAW_STATE_DIR),
            profileRoot,
            paths.join(home, '.openclaw'),
        ]),
        openClawWorkspaces: unique([absolute(env.OPENCLAW_WORKSPACE_DIR)]),
        hermesRoots: unique([
            absolute(env.HERMES_HOME),
            platform === 'win32' ? paths.join(localAppData, 'hermes') : undefined,
            paths.join(home, '.hermes'), // Legacy Windows installs / macOS / Linux.
        ]),
        workBuddyRoots: unique([
            absolute(env.WORKBUDDY_CONFIG_DIR),
            paths.join(home, '.workbuddy'),
            paths.join(home, '.workbuddy-ai'),
        ]),
        qwenWorkRoot: paths.join(home, '.qwenwork', 'awareness', 'main'),
        qoderWorkRoot: paths.join(home, '.qoderwork', 'awareness', 'main'),
        zcodeProjectRoots: unique([absolute(env.ZCODE_DATA_BASE_DIR), absolute(env.HOME), home]).map(base => paths.join(base, '.zcode', 'cli', 'memories', 'projects')),
    };
}
//# sourceMappingURL=onboardingMemoryPaths.js.map