"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OAuthProviderRegistry = void 0;
const oauthConnectorManager_1 = require("./oauthConnectorManager");
const oauthCredentialStore_1 = require("./oauthCredentialStore");
class OAuthProviderRegistry {
    adapters = {};
    managers = new Map();
    constructor(providers, dependencies, createStore = oauthCredentialStore_1.createOAuthCredentialStore) {
        const callbacks = new Set();
        for (const provider of providers) {
            const callback = new URL(provider.redirectUri);
            const callbackKey = callback.protocol + '//' + callback.host + callback.pathname.replace(/\/+$/, '');
            if (this.managers.has(provider.id) || callbacks.has(callbackKey)) {
                throw new Error('OAuth provider id 或回调重复：' + provider.id);
            }
            callbacks.add(callbackKey);
            const manager = new oauthConnectorManager_1.OAuthConnectorManager(provider, {
                ...createStore(provider.id, provider.oauthLabel, provider.validateStoredResources),
                ...dependencies,
            });
            this.managers.set(provider.id, manager);
            this.adapters[provider.id + '-oauth'] = manager;
        }
    }
    get(id) {
        const manager = this.managers.get(id);
        if (!manager)
            throw new Error('OAuth provider 未注册：' + id);
        return manager;
    }
    findCallbackManager(url) {
        return ([...this.managers.values()].find(manager => (0, oauthConnectorManager_1.isOAuthConnectorCallbackUrl)(manager.provider, url)) ?? null);
    }
    findCallbackUrl(commandLine) {
        return commandLine.find(url => this.findCallbackManager(url)) ?? null;
    }
    onStatusChanged(callback) {
        for (const [id, manager] of this.managers) {
            manager.onStatusChanged(status => callback(id, status));
        }
    }
    dispose() {
        for (const manager of this.managers.values())
            manager.dispose();
    }
}
exports.OAuthProviderRegistry = OAuthProviderRegistry;
//# sourceMappingURL=oauthProviderRegistry.js.map