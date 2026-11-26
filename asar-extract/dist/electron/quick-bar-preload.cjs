"use strict";

// src/preload/quick-bar.ts
var import_electron = require("electron");

// src/preload/api/appshot-api.ts
function createAppshotAPI(ipc) {
  const invoke = (channel, payload) => ipc.invoke(channel, payload);
  return Object.freeze({
    getPermissionStatus: () => invoke("desktop-client:appshot:get-permission-status"),
    getSettings: () => invoke("desktop-client:appshot:get-settings"),
    saveSettings: (settings) => invoke("desktop-client:appshot:save-settings", settings),
    requestAccessibilityPermission: () => invoke("desktop-client:appshot:request-accessibility-permission"),
    requestScreenCapturePermission: () => invoke("desktop-client:appshot:request-screen-capture-permission"),
    openPermissionSettings: (params) => invoke("desktop-client:appshot:open-permission-settings", params).then(() => void 0),
    capture: () => invoke("desktop-client:appshot:capture"),
    startHotkeyHelper: () => invoke("desktop-client:appshot:start-hotkey-helper"),
    revealAppBundle: () => invoke("desktop-client:appshot:reveal-app-bundle"),
    startAppDrag: () => ipc.send?.("desktop-client:appshot:start-app-drag"),
    onCaptureResult(callback) {
      const listener = (_event, result) => callback(result);
      ipc.on("desktop-client:appshot:capture-result", listener);
      return () => ipc.removeListener("desktop-client:appshot:capture-result", listener);
    }
  });
}

// src/preload/api/experts.ts
function createExpertsAPI(ipc) {
  ipc.on?.("desktop-client:experts-response-debug", (_event, response) => {
    if (response.ok) console.info("[experts:response]", response);
    else console.warn("[experts:response]", response);
  });
  return Object.freeze({
    list: () => ipc.invoke("desktop-client:experts-list"),
    save: (params) => ipc.invoke("desktop-client:experts-save", params),
    duplicate: (params) => ipc.invoke("desktop-client:experts-duplicate", params),
    remove: (params) => ipc.invoke("desktop-client:experts-remove", params),
    prepare: (params) => ipc.invoke("desktop-client:experts-prepare", params),
    begin: (params) => ipc.invoke("desktop-client:experts-begin", params),
    dependencies: (params) => ipc.invoke("desktop-client:experts-dependencies", params),
    installDependencies: (params) => ipc.invoke("desktop-client:experts-installDependencies", params),
    onInstallProgress: (callback) => {
      if (!ipc.on || !ipc.removeListener) return () => {
      };
      const listener = (_event, progress) => callback(progress);
      ipc.on("desktop-client:experts-install-progress", listener);
      return () => ipc.removeListener?.("desktop-client:experts-install-progress", listener);
    },
    draft: (params) => ipc.invoke("desktop-client:experts-draft", params),
    exportShare: (params) => ipc.invoke("desktop-client:experts-exportShare", params),
    importShare: () => ipc.invoke("desktop-client:experts-importShare")
  });
}

// src/preload/api/skills-api.ts
function createSkillsAPI(ipc, filePath) {
  const invoke = (name, params) => ipc.invoke(`desktop-client:skills-${name}`, params);
  return Object.freeze({
    takeNavigation: () => invoke("takeNavigation"),
    onNavigation: (callback) => {
      const listener = () => callback();
      ipc.on?.("desktop-client:skill-navigation", listener);
      return () => {
        ipc.removeListener?.("desktop-client:skill-navigation", listener);
      };
    },
    list: (params) => invoke("list", params),
    detail: (params) => invoke("detail", params),
    update: (params) => invoke("update", params),
    setEnabled: (params) => invoke("setEnabled", params),
    uninstall: (params) => invoke("uninstall", params),
    getPathForFile: async (file) => {
      const path = filePath?.(file);
      if (!path) throw new Error("SKILL_FILE_PATH_UNAVAILABLE");
      return invoke("registerFile", { path });
    },
    selectDirectory: () => invoke("selectDirectory"),
    install: (params) => invoke("install", params),
    scanDirectory: (params) => invoke("scanDirectory", params),
    installDirectoryBatch: (params) => invoke("installDirectoryBatch", params),
    draftQuick: (params) => invoke("draftQuick", params),
    createQuick: (params) => invoke("createQuick", params),
    createFromBlueprint: (params) => invoke("createFromBlueprint", params),
    runQuick: (params) => invoke("runQuick", params),
    marketList: (params) => invoke("marketList", params),
    marketCatalog: (params) => invoke("marketCatalog", params),
    marketCategories: () => invoke("marketCategories"),
    marketDetail: (params) => invoke("marketDetail", params),
    installMarket: (params) => invoke("installMarket", params),
    preflightSubmission: (params) => invoke("preflightSubmission", params),
    submitToMarket: (params) => invoke("submitToMarket", params),
    marketMyList: (params) => invoke("marketMyList", params),
    marketMyDetail: (params) => invoke("marketMyDetail", params),
    marketMyVersions: (params) => invoke("marketMyVersions", params),
    marketMySuspend: (params) => invoke("marketMySuspend", params),
    marketMyActivate: (params) => invoke("marketMyActivate", params),
    packShare: (params) => invoke("packShare", params),
    requestShareUpload: (params) => invoke("requestShareUpload", params),
    uploadShare: (params) => invoke("uploadShare", params),
    createShare: (params) => invoke("createShare", params),
    resolveShare: (params) => invoke("resolveShare", params),
    installShared: (params) => invoke("installShared", params)
  });
}

// src/preload/api/capability-api.ts
function createCapabilityAPI(ipc, filePath) {
  return {
    listSkillMarket: (params) => ipc.invoke("desktop-client:list-skill-market", params),
    getMarketSkill: (params) => ipc.invoke("desktop-client:get-market-skill", params),
    installMarketSkill: (params) => ipc.invoke("desktop-client:install-market-skill", params),
    skills: createSkillsAPI(ipc, filePath),
    listCapabilities: () => ipc.invoke("desktop-client:list-capabilities"),
    getSkill: (params) => ipc.invoke("desktop-client:get-skill", params),
    createSkill: (params) => ipc.invoke("desktop-client:create-skill", params),
    updateSkill: (params) => ipc.invoke("desktop-client:update-skill", params),
    setSkillEnabled: (params) => ipc.invoke("desktop-client:set-skill-enabled", params),
    removeSkill: (params) => ipc.invoke("desktop-client:remove-skill", params),
    importSkill: (params) => ipc.invoke("desktop-client:import-skill", params),
    experts: createExpertsAPI(ipc)
  };
}

// src/preload/api/channel-api.ts
function createChannelAPI(ipc) {
  return {
    remoteLark: {
      status: () => ipc.invoke("remote-lark:status"),
      saveConfig: (params) => ipc.invoke("remote-lark:save-config", params),
      autoCreate: () => ipc.invoke("remote-lark:auto-create"),
      cancelAutoCreate: () => ipc.invoke("remote-lark:cancel-auto-create"),
      disconnect: () => ipc.invoke("remote-lark:disconnect")
    },
    remoteDingtalk: {
      status: () => ipc.invoke("remote-dingtalk:status"),
      saveConfig: (params) => ipc.invoke("remote-dingtalk:save-config", params),
      disconnect: () => ipc.invoke("remote-dingtalk:disconnect")
    },
    remoteWeixin: {
      status: () => ipc.invoke("remote-weixin:status"),
      startLogin: () => ipc.invoke("remote-weixin:start-login"),
      pollLogin: (sessionKey) => ipc.invoke("remote-weixin:poll-login", { sessionKey }),
      disconnect: (accountId) => ipc.invoke("remote-weixin:disconnect", { accountId })
    },
    remoteWecom: {
      status: () => ipc.invoke("remote-wecom:status"),
      startLogin: () => ipc.invoke("remote-wecom:start-login"),
      pollLogin: (sessionKey) => ipc.invoke("remote-wecom:poll-login", { sessionKey }),
      disconnect: () => ipc.invoke("remote-wecom:disconnect")
    },
    mobilePairing: {
      create: (target) => ipc.invoke("remote-mobile-pairing:create", ...target ? [{ target }] : []),
      getStatus: () => ipc.invoke("remote-mobile-pairing:status"),
      cancel: () => ipc.invoke("remote-mobile-pairing:cancel"),
      onChanged: (callback) => {
        const listener = (_event, state) => callback(state);
        ipc.on("remote-mobile-pairing:changed", listener);
        return () => ipc.removeListener("remote-mobile-pairing:changed", listener);
      }
    },
    mobileLink: {
      getStatus: () => ipc.invoke("remote-mobile-link:status"),
      unlink: () => ipc.invoke("remote-mobile-link:unlink")
    }
  };
}

// src/preload/api/connector-api.ts
function createConnectorAPI(ipc) {
  return {
    getConnectors: () => ipc.invoke("desktop-client:get-connectors"),
    connectConnector: (params) => ipc.invoke("desktop-client:connect-connector", params),
    disconnectConnector: (params) => ipc.invoke("desktop-client:disconnect-connector", params),
    setConnectorEnabled: (params) => ipc.invoke("desktop-client:set-connector-enabled", params),
    cancelConnectorAuthorization: (params) => ipc.invoke("desktop-client:cancel-connector-authorization", params),
    openConnectorConsole: (params) => ipc.invoke("desktop-client:open-connector-console", params),
    registerConnectorOAuth: () => ipc.invoke("desktop-client:register-connector-oauth"),
    onConnectorsChanged: (callback) => {
      const listener = (_event, value) => callback(value);
      ipc.on("desktop-client:connectors-changed", listener);
      return () => ipc.removeListener("desktop-client:connectors-changed", listener);
    }
  };
}

// src/preload/api/data-source-api.ts
function createDataSourceAPI(ipc) {
  return {
    listVaultSources: () => ipc.invoke("desktop-client:list-vault-sources"),
    addVaultSource: () => ipc.invoke("desktop-client:add-vault-source"),
    rescanVaultSource: (params) => ipc.invoke("desktop-client:rescan-vault-source", params),
    removeVaultSource: (params) => ipc.invoke("desktop-client:remove-vault-source", params),
    searchVaultSource: (params) => ipc.invoke("desktop-client:search-vault-source", params),
    listDatabaseSources: () => ipc.invoke("desktop-client:list-database-sources"),
    testDatabaseSource: (params) => ipc.invoke("desktop-client:test-database-source", params),
    listDatabaseTables: (params) => ipc.invoke("desktop-client:list-database-tables", params),
    saveDatabaseSource: (params) => ipc.invoke("desktop-client:save-database-source", params),
    removeDatabaseSource: (params) => ipc.invoke("desktop-client:remove-database-source", params),
    searchLocalReferences: (params) => ipc.invoke("desktop-client:search-local-references", params),
    materializeReferences: (params) => ipc.invoke("desktop-client:materialize-references", params),
    listLocalSources: () => ipc.invoke("desktop-client:list-local-sources"),
    addLocalSource: () => ipc.invoke("desktop-client:add-local-source"),
    rescanLocalSource: (params) => ipc.invoke("desktop-client:rescan-local-source", params),
    removeLocalSource: (params) => ipc.invoke("desktop-client:remove-local-source", params),
    listLocalSourceFiles: (params) => ipc.invoke("desktop-client:list-local-source-files", params),
    listDirectorySource: (params) => ipc.invoke("desktop-client:list-directory-source", params),
    browseDingtalkSource: (params) => ipc.invoke("desktop-client:browse-dingtalk-source", params),
    getThirdPartySourceStatuses: () => ipc.invoke("desktop-client:third-party-source-statuses"),
    probeThirdPartySource: (params) => ipc.invoke("desktop-client:probe-third-party-source", params),
    generateWecomQr: (requestId) => ipc.invoke("desktop-client:wecom-qr-generate", { requestId }),
    pollWecomQr: (sessionId) => ipc.invoke("desktop-client:wecom-qr-poll", { sessionId }),
    cancelWecomQr: (requestId, sessionId) => ipc.invoke("desktop-client:wecom-qr-cancel", { requestId, sessionId }),
    reopenLarkAuthorization: () => ipc.invoke("desktop-client:reopen-lark-authorization"),
    cancelLarkAuthorization: () => ipc.invoke("desktop-client:cancel-lark-authorization"),
    connectThirdPartySource: (params) => ipc.invoke("desktop-client:connect-third-party-source", params),
    disconnectThirdPartySource: (params) => ipc.invoke("desktop-client:disconnect-third-party-source", params),
    searchThirdPartySource: (params) => ipc.invoke("desktop-client:search-third-party-source", params)
  };
}

// src/preload/api/desktop-pet-api.ts
function createDesktopPetAPI(ipc) {
  const invoke = (channel, payload) => ipc.invoke(channel, payload);
  const api = {
    getLanguage: async () => {
      const settings = await invoke("desktop-client:get-general-settings");
      return settings.language;
    },
    list: () => invoke("desktop-pet:list"),
    getState: () => invoke("desktop-pet:get-state"),
    getSettings: () => invoke("desktop-pet:get-settings"),
    saveSettings: (settings) => invoke("desktop-pet:save-settings", settings),
    readAsset: (assetId) => invoke("desktop-pet:read-asset", { assetId }),
    setPosition: (position) => invoke("desktop-pet:set-position", position),
    resetPosition: () => invoke("desktop-pet:reset-position"),
    setMouseEventsIgnored: (ignored) => invoke("desktop-pet:set-mouse-events-ignored", ignored),
    openQuickBar: () => invoke("desktop-pet:open-quick-bar"),
    openCustomDir: () => invoke("desktop-pet:open-custom-dir"),
    showContextMenu: () => invoke("desktop-pet:context-menu"),
    refresh: () => invoke("desktop-pet:refresh"),
    show: () => invoke("desktop-pet:show"),
    hide: () => invoke("desktop-pet:hide"),
    toggle: () => invoke("desktop-pet:toggle"),
    onSettingsUpdated: (callback) => {
      const listener = (_event, value) => callback(value);
      ipc.on("desktop-pet:settings-updated", listener);
      return () => ipc.removeListener("desktop-pet:settings-updated", listener);
    },
    onLanguageUpdated: (callback) => {
      const listener = (_event, language) => callback(language);
      ipc.on("desktop-client:language-updated", listener);
      return () => ipc.removeListener("desktop-client:language-updated", listener);
    }
  };
  return Object.freeze(api);
}

// src/preload/api/scenario-api.ts
function createScenarioAPI(ipc) {
  return Object.freeze({
    onScenarioExamplesUpdated: (callback) => {
      const listener = (_event, snapshot) => callback(snapshot);
      ipc.on("desktop-client:scenario-examples-updated", listener);
      return () => ipc.removeListener("desktop-client:scenario-examples-updated", listener);
    },
    prepareScenarioCapabilities: (params) => ipc.invoke("desktop-client:prepare-scenario-capabilities", params),
    onScenarioInstallProgress: (callback) => {
      const listener = (_event, progress) => callback(progress);
      ipc.on("desktop-client:scenario-install-progress", listener);
      return () => ipc.removeListener("desktop-client:scenario-install-progress", listener);
    },
    downloadScenarioArtifact: (params) => ipc.invoke("desktop-client:download-scenario-artifact", params),
    getScenarioExamples: () => ipc.invoke("desktop-client:get-scenario-examples"),
    refreshScenarioExamples: () => ipc.invoke("desktop-client:refresh-scenario-examples"),
    readScenarioAsset: (params) => ipc.invoke("desktop-client:read-scenario-asset", params),
    openScenarioPreview: (params) => ipc.invoke("desktop-client:open-scenario-preview", params),
    closeScenarioPreview: (params) => ipc.invoke("desktop-client:close-scenario-preview", params)
  });
}

// src/preload/api/schedule-api.ts
function createScheduleAPI(ipc) {
  return {
    getScheduleTasks: () => ipc.invoke("desktop-client:get-schedule-tasks"),
    saveScheduleTask: (params) => ipc.invoke("desktop-client:save-schedule-task", params),
    setScheduleTaskConnectors: (params) => ipc.invoke("desktop-client:set-schedule-task-connectors", params),
    setScheduleTaskEnabled: (params) => ipc.invoke("desktop-client:set-schedule-task-enabled", params),
    deleteScheduleTasks: (params) => ipc.invoke("desktop-client:delete-schedule-tasks", params),
    runScheduleTask: (params) => ipc.invoke("desktop-client:run-schedule-task", params),
    cancelScheduleTask: (params) => ipc.invoke("desktop-client:cancel-schedule-task", params),
    chooseScheduleWorkspace: () => ipc.invoke("desktop-client:choose-schedule-workspace"),
    uploadScheduleAttachment: (params) => ipc.invoke("desktop-client:upload-schedule-attachment", params),
    removeScheduleAttachment: (params) => ipc.invoke("desktop-client:remove-schedule-attachment", params),
    onScheduleTasksChanged: (callback) => {
      const listener = (_event, value) => callback(value);
      ipc.on("desktop-client:schedule-tasks-changed", listener);
      return () => ipc.removeListener("desktop-client:schedule-tasks-changed", listener);
    }
  };
}

// runtime/shared/client/raccoon.ts
var raccoon = {
  enterpriseId: "raccoon",
  brand: {
    name: { zh: "\u5546\u6C64\u5C0F\u6D63\u718A", en: "Raccoon Work", ja: "Raccoon Work" },
    primaryColor: "#8E6BF2"
  },
  // 首页形象复用 Office 素材，由资源准备脚本复制到 cloud-assets。
  assets: {
    web: {},
    desktop: {
      logo: "/local-agent/tray-icon.png",
      loginHero: "/login/login-raccoon.webp",
      hero: "/cloud-assets/images/illustrations/hero-raccoon.png",
      welcome: "/local-agent/home/raccoon-heart.png",
      teamHero: "/team-pilot/raccoon-team-collaboration.webp"
    }
  }
};

// runtime/shared/client/enterprise.ts
var serializedEnterprise = '{"enterpriseId":"zhihu","brand":{"name":{"zh":"\u770B\u5C71\u5DE5\u4F5C\u53F0","en":"\u770B\u5C71\u5DE5\u4F5C\u53F0","ja":"\u770B\u5C71\u5DE5\u4F5C\u53F0"},"primaryColor":"#1772F6","messages":{"description":{"zh":"\u770B\u5C71\u5DE5\u4F5C\u53F0\uFF0C\u7ED3\u5408\u77E5\u4E4E\u5E73\u53F0\u80FD\u529B\u4E0E\u672C\u5730 Agent\uFF0C\u5E2E\u52A9\u4F60\u68C0\u7D22\u77E5\u8BC6\u3001\u5904\u7406\u6587\u4EF6\u5E76\u5B8C\u6210\u5DE5\u4F5C\u4EFB\u52A1\u3002","en":"\u770B\u5C71\u5DE5\u4F5C\u53F0\uFF0C\u7ED3\u5408\u77E5\u4E4E\u5E73\u53F0\u80FD\u529B\u4E0E\u672C\u5730 Agent\uFF0C\u5E2E\u52A9\u4F60\u68C0\u7D22\u77E5\u8BC6\u3001\u5904\u7406\u6587\u4EF6\u5E76\u5B8C\u6210\u5DE5\u4F5C\u4EFB\u52A1\u3002","ja":"\u770B\u5C71\u5DE5\u4F5C\u53F0\uFF0C\u7ED3\u5408\u77E5\u4E4E\u5E73\u53F0\u80FD\u529B\u4E0E\u672C\u5730 Agent\uFF0C\u5E2E\u52A9\u4F60\u68C0\u7D22\u77E5\u8BC6\u3001\u5904\u7406\u6587\u4EF6\u5E76\u5B8C\u6210\u5DE5\u4F5C\u4EFB\u52A1\u3002"},"aiGenerated":{"zh":"\u5185\u5BB9\u7531AI\u751F\u6210\uFF0C\u8BF7\u6838\u5B9E\u91CD\u8981\u4FE1\u606F","en":"\u5185\u5BB9\u7531AI\u751F\u6210\uFF0C\u8BF7\u6838\u5B9E\u91CD\u8981\u4FE1\u606F","ja":"\u5185\u5BB9\u7531AI\u751F\u6210\uFF0C\u8BF7\u6838\u5B9E\u91CD\u8981\u4FE1\u606F"},"aboutTagline":{"zh":"\u5728\u771F\u5B9E\u7684\u5DE5\u4F5C\u573A\u666F\u4E2D\uFF0C\u8BA9 AI \u6210\u4E3A\u4F60\u7684\u5F97\u529B\u52A9\u624B","en":"\u5728\u771F\u5B9E\u7684\u5DE5\u4F5C\u573A\u666F\u4E2D\uFF0C\u8BA9 AI \u6210\u4E3A\u4F60\u7684\u5F97\u529B\u52A9\u624B","ja":"\u5728\u771F\u5B9E\u7684\u5DE5\u4F5C\u573A\u666F\u4E2D\uFF0C\u8BA9 AI \u6210\u4E3A\u4F60\u7684\u5F97\u529B\u52A9\u624B"},"aboutDescription":{"zh":"\u770B\u5C71\u5DE5\u4F5C\u53F0\u662F\u4E00\u6B3E AI \u684C\u9762\u5DE5\u4F5C\u5E73\u53F0\u3002\u5B83\u8BA9 AI \u4ECE\u5BF9\u8BDD\u7A97\u53E3\u8FDB\u5165\u771F\u5B9E\u5DE5\u4F5C\u73AF\u5883\uFF0C\u80FD\u591F\u5728\u7528\u6237\u6388\u6743\u8303\u56F4\u5185\u5904\u7406\u672C\u5730\u6587\u4EF6\u3001\u8F85\u52A9\u64CD\u4F5C\u6D4F\u89C8\u5668\u3001\u8FDE\u63A5\u4F01\u4E1A\u534F\u4F5C\u5DE5\u5177\uFF0C\u5E76\u6267\u884C\u5468\u671F\u6027\u4EFB\u52A1\uFF1B\u4E5F\u53EF\u4EE5\u5728\u7528\u6237\u6307\u5B9A\u7684\u9879\u76EE\u76EE\u5F55\u4E2D\uFF0C\u534F\u52A9\u5B8C\u6210\u4EE3\u7801\u9605\u8BFB\u3001\u4FEE\u6539\u548C\u6D4B\u8BD5\u7B49\u65E5\u5E38\u5F00\u53D1\u4EFB\u52A1\u3002","en":"\u770B\u5C71\u5DE5\u4F5C\u53F0\u662F\u4E00\u6B3E AI \u684C\u9762\u5DE5\u4F5C\u5E73\u53F0\u3002\u5B83\u8BA9 AI \u4ECE\u5BF9\u8BDD\u7A97\u53E3\u8FDB\u5165\u771F\u5B9E\u5DE5\u4F5C\u73AF\u5883\uFF0C\u80FD\u591F\u5728\u7528\u6237\u6388\u6743\u8303\u56F4\u5185\u5904\u7406\u672C\u5730\u6587\u4EF6\u3001\u8F85\u52A9\u64CD\u4F5C\u6D4F\u89C8\u5668\u3001\u8FDE\u63A5\u4F01\u4E1A\u534F\u4F5C\u5DE5\u5177\uFF0C\u5E76\u6267\u884C\u5468\u671F\u6027\u4EFB\u52A1\uFF1B\u4E5F\u53EF\u4EE5\u5728\u7528\u6237\u6307\u5B9A\u7684\u9879\u76EE\u76EE\u5F55\u4E2D\uFF0C\u534F\u52A9\u5B8C\u6210\u4EE3\u7801\u9605\u8BFB\u3001\u4FEE\u6539\u548C\u6D4B\u8BD5\u7B49\u65E5\u5E38\u5F00\u53D1\u4EFB\u52A1\u3002","ja":"\u770B\u5C71\u5DE5\u4F5C\u53F0\u662F\u4E00\u6B3E AI \u684C\u9762\u5DE5\u4F5C\u5E73\u53F0\u3002\u5B83\u8BA9 AI \u4ECE\u5BF9\u8BDD\u7A97\u53E3\u8FDB\u5165\u771F\u5B9E\u5DE5\u4F5C\u73AF\u5883\uFF0C\u80FD\u591F\u5728\u7528\u6237\u6388\u6743\u8303\u56F4\u5185\u5904\u7406\u672C\u5730\u6587\u4EF6\u3001\u8F85\u52A9\u64CD\u4F5C\u6D4F\u89C8\u5668\u3001\u8FDE\u63A5\u4F01\u4E1A\u534F\u4F5C\u5DE5\u5177\uFF0C\u5E76\u6267\u884C\u5468\u671F\u6027\u4EFB\u52A1\uFF1B\u4E5F\u53EF\u4EE5\u5728\u7528\u6237\u6307\u5B9A\u7684\u9879\u76EE\u76EE\u5F55\u4E2D\uFF0C\u534F\u52A9\u5B8C\u6210\u4EE3\u7801\u9605\u8BFB\u3001\u4FEE\u6539\u548C\u6D4B\u8BD5\u7B49\u65E5\u5E38\u5F00\u53D1\u4EFB\u52A1\u3002"},"aboutFooter":{"zh":"\u5546\u6C64\u6280\u672F\u652F\u6301","en":"\u5546\u6C64\u6280\u672F\u652F\u6301","ja":"\u5546\u6C64\u6280\u672F\u652F\u6301"}},"enableEditionSwitcher":false},"assets":{"web":{"emptyState":"/_enterprise/zhihu/brand-ip/empty-state.png"},"desktop":{"logo":"/_enterprise/zhihu/desktop/app-icon.png","defaultModel":"/_enterprise/zhihu/desktop/platform/default-model.svg","loginHero":"/_enterprise/zhihu/desktop/kanshan.png","hero":"/_enterprise/zhihu/desktop/home_kanshan.png","welcome":"/_enterprise/zhihu/desktop/kanshan.png","teamHero":"/_enterprise/zhihu/desktop/kanshan.png","integrationSearch":"/_enterprise/zhihu/desktop/platform/search.svg","integrationHotList":"/_enterprise/zhihu/desktop/platform/hot-list.svg","integrationAnswer":"/_enterprise/zhihu/desktop/platform/zhida.svg","integrationProfile":"/_enterprise/zhihu/desktop/platform/profile.svg","integrationLogo":"/_enterprise/zhihu/desktop/platform/logo.svg"}},"desktop":{"externalDataSources":["zhihu","lark","wecom","dingtalk","obsidian","local","database"],"login":{"oauthPath":"/api/web/auth/v1/sso_login/oauth2/zhihu"},"navigation":{"items":["home","skills","experts","teams","connectors","documents","externalData","schedules"],"default":"home"},"defaultMode":"local","capabilities":{"cloudAgent":false,"cloudKnowledge":false,"accountSettings":false,"upgrade":false,"resourceUsage":false,"pointsBalance":true,"community":false,"changeLog":false,"notifications":false},"links":{"guide":"https://www.zhihu.com/parker/campaign/2078900697026905490?zh_hide_nav_bar=true","terms":"https://www.zhihu.com/parker/campaign/2078530315686102110?zh_hide_nav_bar=true","privacy":"https://www.zhihu.com/parker/campaign/2078534813397660759?zh_hide_nav_bar=true"},"defaultSkills":["23fb9bc0-fcae-451b-8314-d51a6b3e4bf0"],"modelCatalogPath":"/api/web/llm/v2/zhihu_model_catalog","runtime":{"devPort":44220,"browserConnectorPort":47617},"storage":{"agentHomeDirName":".box-agent-kanshan","userDataDirName":"kanshan-workbench"}},"themeVariables":{"--brand-hue":"215.5157","--brand-saturation":"92.5311%","--brand-lightness":"52.7451%","--brand-rgb":"23, 114, 246"}}';
var enterprise = serializedEnterprise ? JSON.parse(serializedEnterprise) : raccoon;

// runtime/shared/client/requestHeaders.ts
function normalizeClientPage(value) {
  if (typeof value !== "string") return "background";
  if (/^[a-z][a-z0-9.-]{0,99}$/.test(value)) return value;
  try {
    const url = new URL(value, "http://desktop.invalid");
    const page = url.pathname.split("/").find(Boolean) || "home";
    return /^[a-z][a-z-]{0,63}$/.test(page) ? page : "other";
  } catch {
    return "other";
  }
}
function currentClientPage() {
  if (typeof window === "undefined") return "background";
  try {
    const container = document.querySelector('[role="dialog"][data-client-page]') || document.querySelector("[data-client-page]");
    const section = container?.getAttribute("data-client-page");
    return normalizeClientPage(section || window.location.href);
  } catch {
    return "other";
  }
}

// src/preload/api/client-api.ts
function createClientAPIs(transport, filePath) {
  const ipc = {
    invoke: (channel, ...args) => {
      const payload = args[0];
      const hasPage = typeof window !== "undefined" && channel.startsWith("desktop-client:") && args.length <= 1 && (payload === void 0 || payload && typeof payload === "object" && !Array.isArray(payload));
      if (!hasPage) return transport.invoke(channel, ...args);
      return transport.invoke(channel, {
        ...payload,
        _clientPage: currentClientPage()
      });
    },
    // 保留 transport 的 this，订阅、取消订阅和 send 行为保持不变。
    on: transport.on.bind(transport),
    removeListener: transport.removeListener.bind(transport),
    send: transport.send?.bind(transport)
  };
  function subscribe(channel, callback) {
    const listener = (_event, payload) => callback(payload);
    ipc.on(channel, listener);
    return () => {
      ipc.removeListener(channel, listener);
    };
  }
  const agent2 = Object.freeze({
    getSessionPermission: (params) => ipc.invoke("local-agent:get-session-permission", params),
    setSessionPermissionMode: (params) => ipc.invoke("local-agent:set-session-permission-mode", params),
    createSession: (params) => ipc.invoke("local-agent:create-session", params),
    status: () => ipc.invoke("local-agent:status"),
    getPromptOutcome: (params) => ipc.invoke("local-agent:prompt-outcome", params),
    getWorkspaceDirectory: () => ipc.invoke("local-agent:get-workspace-directory"),
    send: (params) => ipc.invoke("local-agent:send", params),
    cancel: (params) => ipc.invoke("local-agent:cancel", params),
    inject: (params) => ipc.invoke("local-agent:inject", params),
    cancelInject: (params) => ipc.invoke("local-agent:cancel-inject", params),
    goal: (params) => ipc.invoke("local-agent:goal", params),
    respondPermission: (params) => ipc.invoke("local-agent:permission-respond", params),
    onEvent: (callback) => subscribe("local-agent:event", callback),
    onPermissionRequest: (callback) => subscribe("local-agent:permission-request", callback),
    onPermissionDismiss: (callback) => subscribe("local-agent:permission-dismiss", callback)
  });
  const client2 = Object.freeze({
    trackConversation: (params) => ipc.invoke("desktop-client:track-conversation", params),
    onConversationTracking: (callback) => subscribe("desktop-client:conversation-tracking", callback),
    // 只转发资料请求；过滤客户密钥由主进程完成，不在页面或预加载层重复处理。
    getUserInfo: () => ipc.invoke("desktop-client:get-user-info"),
    browser: Object.freeze({
      list: () => ipc.invoke("desktop-client:browser-list"),
      open: (input) => ipc.invoke("desktop-client:browser-open", input),
      mount: (input) => ipc.invoke("desktop-client:browser-mount", input),
      cancelMount: (input) => ipc.invoke("desktop-client:browser-cancel-mount", input),
      command: (input) => ipc.invoke("desktop-client:browser-command", input),
      close: (input) => ipc.invoke("desktop-client:browser-close", input),
      download: (input) => ipc.invoke("desktop-client:browser-download", input),
      closeScope: (input) => ipc.invoke("desktop-client:browser-close-scope", input),
      clearData: (input) => ipc.invoke("desktop-client:browser-clear-data", input),
      viewport: (input) => ipc.invoke("desktop-client:browser-viewport", input),
      onReveal: (callback) => subscribe("desktop-client:browser-reveal", callback),
      onPageFocus: (callback) => subscribe("desktop-client:browser-page-focus", callback),
      onChanged: (callback) => subscribe("desktop-client:browser-changed", callback),
      onOpen: (callback) => subscribe("desktop-client:browser-popup", callback)
    }),
    teamFiles: Object.freeze({
      suggestDocument: (input) => ipc.invoke("desktop-client:team-suggest-document", input),
      onDocumentGeneration: (callback) => subscribe("desktop-client:team-document-generation", callback),
      cancelDocumentGeneration: (requestId) => ipc.invoke("desktop-client:team-cancel-document-generation", { requestId }),
      selectProjectDirectory: () => ipc.invoke("desktop-client:team-select-project-directory"),
      prepareWorkspace: (input) => ipc.invoke("desktop-client:team-prepare-workspace", input),
      materialize: (input) => ipc.invoke("desktop-client:team-materialize", input),
      cancel: (requestId) => ipc.invoke("desktop-client:team-cancel", { requestId }),
      describeArtifacts: (input) => ipc.invoke("desktop-client:team-describe-artifacts", input),
      bundleArtifacts: (input) => ipc.invoke("desktop-client:team-bundle-artifacts", input),
      readArtifact: (input) => ipc.invoke("desktop-client:team-read-artifact", input)
    }),
    onFindVisibilityChanged: (callback) => {
      const open = subscribe("find:open", () => callback(true));
      const close = subscribe("find:closed", () => callback(false));
      return () => {
        open();
        close();
      };
    },
    appshot: createAppshotAPI(ipc),
    voiceInput: Object.freeze({
      checkAvailability: () => ipc.invoke("voice-input:check-availability"),
      requestPermission: () => ipc.invoke("voice-input:request-permission"),
      start: (params) => ipc.invoke("voice-input:start", params || {}),
      sendAudio: (params) => ipc.invoke("voice-input:send-audio", params),
      finish: (params) => ipc.invoke("voice-input:finish", params),
      stop: (params) => ipc.invoke("voice-input:stop", params),
      cleanupTranscript: (params) => ipc.invoke("voice-input:cleanup-transcript", params),
      onEvent: (callback) => subscribe("voice-input:event", callback)
    }),
    summarizeVoice: (params) => ipc.invoke("desktop-client:summarize-voice", params),
    getMcpConfig: () => ipc.invoke("desktop-client:get-mcp-config"),
    mutateMcpConfig: (params) => ipc.invoke("desktop-client:mutate-mcp-config", params),
    ...createCapabilityAPI(ipc, filePath),
    channels: createChannelAPI(ipc),
    ...createConnectorAPI(ipc),
    ...createScheduleAPI(ipc),
    ...createScenarioAPI(ipc),
    ...createDataSourceAPI(ipc),
    listConnectorExportTargets: (params) => ipc.invoke("desktop-client:list-connector-export-targets", params),
    writeConnectorExport: (params) => ipc.invoke("desktop-client:write-connector-export", params),
    resolveLarkExportLink: (params) => ipc.invoke("desktop-client:resolve-lark-export-link", params),
    authorizeLarkExport: (params) => ipc.invoke("desktop-client:authorize-lark-export", params),
    desktopPet: createDesktopPetAPI(ipc),
    appUpdate: Object.freeze({
      openPolicyDownload: () => ipc.invoke("app-update:open-policy-download"),
      getStatus: () => ipc.invoke("app-update:get-status"),
      checkNow: (source) => ipc.invoke("app-update:check-now", source),
      downloadUpdate: () => ipc.invoke("app-update:download"),
      restartAndInstall: () => ipc.invoke("app-update:restart-and-install"),
      onStatus: (callback) => subscribe("app-update:status", callback)
    }),
    feedback: Object.freeze({
      info: () => ipc.invoke("desktop-client:feedback-info"),
      submit: (payload) => ipc.invoke("desktop-client:feedback-submit", payload),
      // 本地日志导出使用严格参数校验，不附加网络请求的页面来源字段。
      exportLogs: (options) => transport.invoke("desktop-client:feedback-export-logs", options)
    }),
    getBrowserGatewayStatus: () => ipc.invoke("desktop-client:get-browser-gateway-status"),
    setBrowserGatewayEnabled: (enabled) => ipc.invoke("desktop-client:set-browser-gateway-enabled", { enabled }),
    listWorkspaceOpeners: (params) => params ? ipc.invoke("desktop-client:list-workspace-openers", params) : ipc.invoke("desktop-client:list-workspace-openers"),
    openWorkspaceTarget: (params) => ipc.invoke("desktop-client:open-workspace-target", params),
    copyWorkspacePath: (params) => ipc.invoke("desktop-client:copy-workspace-path", params),
    openTeamPptxPreview: (params) => ipc.invoke("desktop-client:team-open-pptx-preview", params),
    openTeamHtmlPreview: (params) => ipc.invoke("desktop-client:team-open-html-preview", params),
    closeTeamHtmlPreview: (params) => ipc.invoke("desktop-client:team-close-html-preview", params),
    openArtifactPreview: (params) => ipc.invoke("desktop-client:open-artifact-preview", params),
    closeArtifactPreview: (params) => ipc.invoke("desktop-client:close-artifact-preview", params),
    readArtifact: (params) => ipc.invoke("desktop-client:read-artifact", params),
    readOfficeSheet: (params) => ipc.invoke("desktop-client:read-office-sheet", params),
    closeOfficePreview: (params) => ipc.invoke("desktop-client:close-office-preview", params),
    readPresentationAsset: (params) => ipc.invoke("desktop-client:read-presentation-asset", params),
    closePresentationPreview: (params) => ipc.invoke("desktop-client:close-presentation-preview", params),
    openPresentationDownload: () => ipc.invoke("desktop-client:open-presentation-download"),
    exportControlledDeck: (params) => ipc.invoke("desktop-client:export-controlled-deck", params),
    saveArtifactCopy: (params) => ipc.invoke("desktop-client:save-artifact-copy", params),
    getInputState: (params) => ipc.invoke("desktop-client:get-input-state", params),
    restoreInputAttachments: (params) => ipc.invoke("desktop-client:restore-input-attachments", params),
    saveInputDraft: (params) => ipc.invoke("desktop-client:save-input-draft", params),
    recordInputSent: (params) => ipc.invoke("desktop-client:record-input-sent", params),
    onArchivesChanged: (callback) => subscribe("desktop-client:archives-changed", callback),
    listArchivedConversations: () => ipc.invoke("desktop-client:list-archives"),
    archiveConversation: (params) => ipc.invoke("desktop-client:archive-conversation", params),
    restoreConversation: (params) => ipc.invoke("desktop-client:restore-conversation", params),
    deleteConversation: (params) => ipc.invoke("desktop-client:delete-conversation", params),
    renameConversation: (params) => ipc.invoke("desktop-client:rename-conversation", params),
    openScheduleConversation: (params) => ipc.invoke("desktop-client:open-schedule-conversation", params),
    setConversationExpert: (params) => ipc.invoke("desktop-client:set-conversation-expert", params),
    listWorkspace: (params) => ipc.invoke("desktop-client:list-workspace", params),
    listChangeOperations: (params) => ipc.invoke("desktop-client:list-change-operations", params),
    getChangeFiles: (params) => ipc.invoke("desktop-client:get-change-files", params),
    getChangeDiff: (params) => ipc.invoke("desktop-client:get-change-diff", params),
    restoreChangeFile: (params) => ipc.invoke("desktop-client:restore-change-file", params),
    listWorkspaceGitChanges: (params) => ipc.invoke("desktop-client:list-workspace-git-changes", params),
    getWorkspaceGitFileDiff: (params) => ipc.invoke("desktop-client:get-workspace-git-file-diff", params),
    readWorkspaceFile: (params) => ipc.invoke("desktop-client:read-workspace-file", params),
    revealWorkspaceFile: (params) => ipc.invoke("desktop-client:reveal-workspace-file", params),
    copyText: (params) => ipc.invoke("desktop-client:copy-text", params),
    renderTeX: (params) => ipc.invoke("desktop-client:render-tex", params),
    openExternalLink: (params) => ipc.invoke("desktop-client:open-external-link", params),
    uploadAttachment: (params) => ipc.invoke("desktop-client:upload-attachment", params),
    removeAttachment: (params) => ipc.invoke("desktop-client:remove-attachment", params),
    supportsLoopbackLogin: process.platform === "linux" || process.platform === "win32" || enterprise.enterpriseId !== "raccoon",
    startWebLogin: (params) => params ? ipc.invoke("desktop-client:start-web-login", params) : ipc.invoke("desktop-client:start-web-login"),
    getWebLoginStatus: () => ipc.invoke("desktop-client:get-web-login-status"),
    onWebLoginChanged: (callback) => subscribe("desktop-client:web-login-changed", callback),
    resolveAttachmentPreview: (params) => ipc.invoke("desktop-client:resolve-attachment-preview", params),
    materializeAttachments: (params) => ipc.invoke("desktop-client:materialize-attachments", params),
    detectRuntime: (params) => ipc.invoke("runtime:detect", params || {}),
    provisionRuntime: (params) => ipc.invoke("runtime:provision", params || {}),
    cancelProvision: () => ipc.invoke("runtime:cancel"),
    isRuntimeProvisioning: () => ipc.invoke("runtime:is-provisioning"),
    getRuntimeProvisionState: (options) => ipc.invoke("runtime:get-provision-state", options ?? {}),
    openRuntimeLog: () => ipc.invoke("runtime:open-log"),
    openRuntimeDirectory: () => ipc.invoke("runtime:open-runtime-dir"),
    onRuntimeProgress: (callback) => subscribe("runtime:progress", callback),
    getBrowserToolsStatus: (params) => ipc.invoke("browser-tools:get-status", params || {}),
    getChromiumRuntimeState: () => ipc.invoke("chromium-runtime:get-state"),
    installChromiumRuntime: () => ipc.invoke("chromium-runtime:install"),
    cancelChromiumRuntimeInstall: () => ipc.invoke("chromium-runtime:cancel"),
    onChromiumRuntimeProgress: (callback) => subscribe("chromium-runtime:progress", callback),
    getComputerUseStatus: () => ipc.invoke("computer-use:get-status"),
    recheckComputerUse: () => ipc.invoke("computer-use:recheck"),
    setComputerUseEnabled: (enabled) => ipc.invoke("computer-use:set-enabled", { enabled }),
    installComputerUse: () => ipc.invoke("computer-use:install"),
    cancelComputerUseInstall: () => ipc.invoke("computer-use:cancel-install"),
    requestComputerUsePermission: (target) => ipc.invoke("computer-use:permission", { target }),
    onComputerUseInstallProgress: (callback) => subscribe("computer-use:install-progress", callback),
    installBrowserTools: () => ipc.invoke("browser-tools:install"),
    cancelBrowserToolsInstall: () => ipc.invoke("browser-tools:cancel-install"),
    setBrowserToolsEnabled: (enabled) => ipc.invoke("browser-tools:set-enabled", { enabled }),
    onBrowserToolsInstallProgress: (callback) => subscribe("browser-tools:install-progress", callback),
    getHyperFramesRuntimeStatus: () => ipc.invoke("hyperframes-runtime:get-status"),
    installHyperFramesRuntime: () => ipc.invoke("hyperframes-runtime:install"),
    cancelHyperFramesRuntimeInstall: () => ipc.invoke("hyperframes-runtime:cancel-install"),
    isHyperFramesRuntimeInstalling: () => ipc.invoke("hyperframes-runtime:is-installing"),
    onHyperFramesInstallProgress: (callback) => subscribe("hyperframes-runtime:install-progress", callback),
    installRenderRuntime: () => ipc.invoke("render-runtime:install"),
    cancelRenderRuntimeInstall: () => ipc.invoke("render-runtime:cancel-install"),
    getRenderRuntimeInstallState: () => ipc.invoke("render-runtime:install-state"),
    onRenderRuntimeInstallProgress: (callback) => subscribe("render-runtime:install-progress", callback),
    getRenderRuntimeStatus: () => ipc.invoke("render-runtime:get-status"),
    getRenderRuntimeStatusSnapshot: () => ipc.invoke("render-runtime:get-status-snapshot"),
    openRenderRuntimeDownload: (target) => ipc.invoke("render-runtime:open-download-page", target ? { target } : {}),
    openRenderRuntimeDirectory: () => ipc.invoke("render-runtime:open-runtime-directory"),
    getModelSettings: () => ipc.invoke("desktop-client:get-model-settings"),
    setThemeMode: (mode) => ipc.invoke("desktop-theme:set-mode", mode),
    setBrandColor: (color) => ipc.invoke("desktop-theme:set-brand-color", color),
    popupWindowsMenu: (params) => ipc.invoke("desktop-client:windows-menu", params),
    getGeneralSettings: () => ipc.invoke("desktop-client:get-general-settings"),
    updateGeneralSettings: (params) => ipc.invoke("desktop-client:update-general-settings", params),
    getCheckpointStats: () => ipc.invoke("desktop-client:get-checkpoint-stats"),
    cleanupCheckpoints: (params) => ipc.invoke("desktop-client:cleanup-checkpoints", params),
    getCheckpointCleanupSettings: () => ipc.invoke("desktop-client:get-checkpoint-cleanup-settings"),
    updateCheckpointCleanupSettings: (params) => ipc.invoke("desktop-client:update-checkpoint-cleanup-settings", params),
    getMemoryEntries: () => ipc.invoke("desktop-client:get-memory-entries"),
    getMemoryQuestionnaire: () => ipc.invoke("desktop-client:get-memory-questionnaire"),
    getOnboardingStatus: () => ipc.invoke("desktop-client:get-onboarding-status"),
    completeOnboarding: () => ipc.invoke("desktop-client:complete-onboarding"),
    detectMemoryQuestionnaire: (params) => ipc.invoke("desktop-client:detect-memory-questionnaire", params),
    saveMemoryQuestionnaire: (params) => ipc.invoke("desktop-client:save-memory-questionnaire", params),
    saveMemoryEntries: (params) => ipc.invoke("desktop-client:save-memory-entries", params),
    listMemoryProposals: (params) => ipc.invoke("desktop-client:list-memory-proposals", params || {}),
    applyMemoryProposals: (params) => ipc.invoke("desktop-client:apply-memory-proposals", params),
    listPendingMemoryPlans: () => ipc.invoke("desktop-client:list-pending-memory-plans"),
    decidePendingMemoryPlan: (params) => ipc.invoke("desktop-client:decide-pending-memory-plan", params),
    onPendingMemoryPlansChanged: (callback) => subscribe("memory:pending-plans-changed", callback),
    onLanguageUpdated: (callback) => subscribe("desktop-client:language-updated", callback),
    getTaskDefaults: () => ipc.invoke("desktop-client:get-task-defaults"),
    chooseTaskWorkspace: () => ipc.invoke("desktop-client:choose-task-workspace"),
    setTaskDefaults: (params) => ipc.invoke("desktop-client:set-task-defaults", params),
    openTaskWorkspace: (params) => ipc.invoke("desktop-client:open-task-workspace", params),
    getHostedModels: () => ipc.invoke("desktop-client:get-hosted-models"),
    selectHostedModel: (params) => ipc.invoke("desktop-client:select-hosted-model", params),
    getConversationModel: (params) => ipc.invoke("desktop-client:get-conversation-model", params),
    setConversationModel: (params) => ipc.invoke("desktop-client:set-conversation-model", params),
    getModelPresets: () => ipc.invoke("desktop-client:get-model-presets"),
    getImagePresets: () => ipc.invoke("desktop-client:get-image-presets"),
    saveImagePresets: (params) => ipc.invoke("desktop-client:save-image-presets", params),
    createImagePreset: (params) => ipc.invoke("desktop-client:create-image-preset", params),
    selectImagePreset: (params) => ipc.invoke("desktop-client:select-image-preset", params),
    renameImagePreset: (params) => ipc.invoke("desktop-client:rename-image-preset", params),
    removeImagePreset: (params) => ipc.invoke("desktop-client:remove-image-preset", params),
    createModelPreset: (params) => ipc.invoke("desktop-client:create-model-preset", params),
    saveModelPresets: (params) => ipc.invoke("desktop-client:save-model-presets", params),
    selectModelPreset: (params) => ipc.invoke("desktop-client:select-model-preset", params),
    renameModelPreset: (params) => ipc.invoke("desktop-client:rename-model-preset", params),
    removeModelPreset: (params) => ipc.invoke("desktop-client:remove-model-preset", params),
    saveModelSettings: (params) => ipc.invoke("desktop-client:save-model-settings", params),
    info: () => ipc.invoke("desktop-client:info"),
    getLocalProfile: () => ipc.invoke("desktop-client:get-local-profile"),
    getAccountState: () => ipc.invoke("desktop-client:get-account-state"),
    getWebAuth: (params) => params === void 0 ? ipc.invoke("desktop-client:get-web-auth") : ipc.invoke("desktop-client:get-web-auth", params),
    startAccountQr: () => ipc.invoke("desktop-client:start-account-qr"),
    pollAccountQr: (params) => ipc.invoke("desktop-client:poll-account-qr", params),
    cancelAccountQr: (params) => ipc.invoke("desktop-client:cancel-account-qr", params),
    refreshAccount: () => ipc.invoke("desktop-client:refresh-account"),
    loginAccountWithPassword: (params) => ipc.invoke("desktop-client:login-account-password", params),
    logoutAccount: () => ipc.invoke("desktop-client:logout-account"),
    getProfileStatistics: () => ipc.invoke("desktop-client:get-profile-statistics"),
    updateLocalProfile: (params) => ipc.invoke("desktop-client:update-local-profile", params),
    getSessionPoints: (params) => ipc.invoke("desktop-client:session-points", params),
    listSessions: (params) => ipc.invoke("desktop-client:list-sessions", params),
    listSidebarSessions: () => ipc.invoke("desktop-client:list-sidebar-sessions"),
    createConversation: (params) => ipc.invoke("desktop-client:create-conversation", params),
    waitDecisionDeadline: (params) => ipc.invoke("desktop-client:wait-decision-deadline", params),
    cancelDecisionDeadline: (params) => ipc.invoke("desktop-client:cancel-decision-deadline", params),
    onExternalHistoryChanged: (callback) => subscribe("remote-history:changed", callback),
    listExternalSessions: (params) => ipc.invoke("desktop-client:list-external-sessions", params),
    getMessages: (params) => ipc.invoke("desktop-client:get-messages", params),
    appendMessages: (params) => ipc.invoke("desktop-client:append-messages", params),
    ensureConversationTitle: (params) => ipc.invoke("desktop-client:ensure-conversation-title", params),
    updateAssistant: (params) => ipc.invoke("desktop-client:update-assistant", params),
    getQuickBarShortcutSettings: () => ipc.invoke("quick-bar:get-shortcut-settings"),
    updateQuickBarShortcutSettings: (patch) => ipc.invoke("quick-bar:update-shortcut-settings", patch),
    onSessionCatalogInvalidated: (callback) => subscribe("desktop-client:session-catalog-invalidated", callback),
    openCloud: () => ipc.invoke("desktop-client:open-cloud")
  });
  return { client: client2, agent: agent2 };
}

// runtime/shared/client/theme.ts
var DEFAULT_THEME_ID = "default";
var DEFAULT_BRAND_COLOR = "#8E6BF2";
var THEME_HEX_PATTERN = /^#[0-9A-Fa-f]{6}$/;
var THEME_MAX_BYTES = 16 * 1024;
var defaultPrimaryColor = (enterprise.brand.primaryColor || DEFAULT_BRAND_COLOR).toUpperCase();
var DEFAULT_THEME_DEFINITION = {
  version: 1,
  id: DEFAULT_THEME_ID,
  name: { zh: "\u9ED8\u8BA4\u4E3B\u9898", en: "Default theme", ja: "\u30C7\u30D5\u30A9\u30EB\u30C8\u30C6\u30FC\u30DE" },
  light: {
    background: {
      app: "#FFFFFF",
      surface: "#FFFFFF",
      subtle: "#F7F7F7",
      muted: "#F2F2F2",
      soft: "#E6E6E6"
    },
    text: {
      primary: "#080807",
      secondary: "#35352C",
      tertiary: "#575547",
      muted: "#8B8B84",
      subtle: "#9E9E9E"
    },
    border: { default: "#E6E6E6", medium: "#D9D9D9", strong: "#CCCCCC" },
    sidebar: {
      background: "#F8F8F8",
      foreground: "#4A4A4A",
      selectedBackground: "#F4F4F5",
      selectedForeground: "#18181B",
      border: "#E5E7EB"
    },
    primary: { base: defaultPrimaryColor, foreground: chooseBrandForeground(defaultPrimaryColor) },
    link: { base: "#6A8CFB", foreground: "#063CEF" },
    status: { success: "#57DBB4", warning: "#F2984A", error: "#EB4C4F" }
  },
  dark: {
    background: {
      app: "#121212",
      surface: "#121212",
      subtle: "#121212",
      muted: "#222225",
      soft: "#2C2C30"
    },
    text: {
      primary: "#F5F5F5",
      secondary: "#DBDBDB",
      tertiary: "#B8B8B8",
      muted: "#949494",
      subtle: "#737373"
    },
    border: { default: "#3A3A40", medium: "#44444B", strong: "#4E4E56" },
    sidebar: {
      background: "#202020",
      foreground: "#F4F4F5",
      selectedBackground: "#3B3B3A",
      selectedForeground: "#F0F0F0",
      border: "#27272A"
    },
    primary: { base: defaultPrimaryColor, foreground: chooseBrandForeground(defaultPrimaryColor) },
    link: { base: "#7E9BFC", foreground: "#A5BAFD" },
    status: { success: "#47D7AC", warning: "#F8B059", error: "#F26969" }
  }
};
for (const palette of [DEFAULT_THEME_DEFINITION.light, DEFAULT_THEME_DEFINITION.dark]) {
  for (const group of Object.values(palette)) Object.freeze(group);
  Object.freeze(palette);
}
Object.freeze(DEFAULT_THEME_DEFINITION.name);
Object.freeze(DEFAULT_THEME_DEFINITION);
var PALETTE_KEYS = {
  background: ["app", "surface", "subtle", "muted", "soft"],
  text: ["primary", "secondary", "tertiary", "muted", "subtle"],
  border: ["default", "medium", "strong"],
  sidebar: ["background", "foreground", "selectedBackground", "selectedForeground", "border"],
  primary: ["base", "foreground"],
  link: ["base", "foreground"],
  status: ["success", "warning", "error"]
};
function colorLuminance(hex) {
  const channels = [1, 3, 5].map((index) => {
    const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function themeContrastRatio(first, second) {
  if (!THEME_HEX_PATTERN.test(first) || !THEME_HEX_PATTERN.test(second))
    throw new Error("contrast: expected #RRGGBB");
  const a = colorLuminance(first);
  const b = colorLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function chooseBrandForeground(color) {
  if (!THEME_HEX_PATTERN.test(color)) throw new Error("brandColor: expected #RRGGBB");
  const preferred = color.toUpperCase() === DEFAULT_BRAND_COLOR || colorLuminance(color) < 0.4 ? "#FFFFFF" : "#191919";
  if (themeContrastRatio(color, preferred) >= 2.5) return preferred;
  return preferred === "#FFFFFF" ? "#191919" : "#FFFFFF";
}
function hslFromHex(hex) {
  const values = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
  const [red, green, blue] = values.map((channel) => channel / 255);
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const difference = maximum - minimum;
  const lightness = (maximum + minimum) / 2;
  const saturation = difference === 0 ? 0 : difference / (1 - Math.abs(2 * lightness - 1));
  const hue = difference === 0 ? 0 : ((maximum === red ? (green - blue) / difference : maximum === green ? (blue - red) / difference + 2 : (red - green) / difference + 4) * 60 + 360) % 360;
  return { h: hue, s: saturation * 100, l: lightness * 100, rgb: values.join(",") };
}
function hslTriplet(color) {
  const { h, s, l } = hslFromHex(color);
  const precise = (value) => Math.round(value * 1e3) / 1e3;
  return `${precise(h)} ${precise(s)}% ${precise(l)}%`;
}
function primaryVariation(color, delta) {
  const { h, s, l } = hslFromHex(color);
  const precise = (value) => Math.round(value * 1e3) / 1e3;
  return `${precise(h)} ${precise(s)}% ${precise(Math.max(0, Math.min(100, l + delta)))}%`;
}
function themePaletteToCssVars(palette) {
  for (const [group, keys] of Object.entries(PALETTE_KEYS)) {
    for (const key of keys) {
      const color = palette[group]?.[key];
      if (typeof color !== "string" || !THEME_HEX_PATTERN.test(color))
        throw new Error(`theme.${group}.${key}: expected #RRGGBB`);
    }
  }
  const { background, text, border, sidebar, primary, link, status } = palette;
  const accent = hslTriplet(primary.base);
  return {
    "--theme-background": hslTriplet(background.app),
    "--background": hslTriplet(background.app),
    "--foreground": hslTriplet(text.primary),
    "--paper-background": hslTriplet(background.surface),
    "--paper-foreground": hslTriplet(text.primary),
    "--paper-border": hslTriplet(border.default),
    "--bg-app-card": hslTriplet(background.muted),
    "--border-app-card": hslTriplet(border.medium),
    "--bg-subtle": hslTriplet(background.subtle),
    "--bg-muted": hslTriplet(background.muted),
    "--bg-soft": hslTriplet(background.soft),
    "--bg-gray": `${hslTriplet(text.primary)} / 0.04`,
    "--text-primary": hslTriplet(text.primary),
    "--text-secondary": hslTriplet(text.secondary),
    "--text-tertiary": hslTriplet(text.tertiary),
    "--text-muted": hslTriplet(text.muted),
    "--text-subtle": hslTriplet(text.subtle),
    "--text-dark": hslTriplet(text.primary),
    "--text-gray": hslTriplet(text.muted),
    "--text-black": hslTriplet(text.primary),
    "--border-default": hslTriplet(border.default),
    "--border-medium": hslTriplet(border.medium),
    "--border-strong": hslTriplet(border.strong),
    "--input": hslTriplet(border.default),
    "--sidebar-background": hslTriplet(sidebar.background),
    "--sidebar-foreground": hslTriplet(sidebar.foreground),
    "--sidebar-accent": hslTriplet(sidebar.selectedBackground),
    "--sidebar-accent-foreground": hslTriplet(sidebar.selectedForeground),
    "--sidebar-border": hslTriplet(sidebar.border),
    "--sidebar-primary": accent,
    "--sidebar-primary-foreground": hslTriplet(primary.foreground),
    "--sidebar-ring": accent,
    "--purple": accent,
    "--purple-light": primaryVariation(primary.base, 10),
    "--purple-dark": primaryVariation(primary.base, -10),
    "--purple-foreground": hslTriplet(primary.foreground),
    "--purple-30": `${accent} / 0.3`,
    "--purple-bg": `${accent} / 0.04`,
    "--purple-active": `${accent} / 0.1`,
    "--ring": accent,
    "--brand-hsl": accent,
    "--brand-color": primary.base,
    "--brand-rgb": hslFromHex(primary.base).rgb,
    "--brand-foreground": primary.foreground,
    "--brand-hover": "hsl(var(--purple-dark))",
    "--brand-border": `hsl(${accent} / 0.3)`,
    "--brand-tint": `color-mix(in srgb, ${primary.base} 10%, transparent)`,
    "--brand-secondary": `hsl(${accent} / 0.1)`,
    "--brand-secondary-hover": `hsl(${accent} / 0.2)`,
    "--brand-tab-bg": `hsl(${accent} / 0.1)`,
    "--brand-tab-bg-dark": `hsl(${accent} / 0.1)`,
    "--gradient-primary": `linear-gradient(304deg, #ffd1a8 3.56%, ${primary.base} 86.25%)`,
    "--link": hslTriplet(link.base),
    "--link-foreground": hslTriplet(link.foreground),
    "--destructive": hslTriplet(status.error),
    "--destructive-bg": `${hslTriplet(status.error)} / 0.1`,
    "--warning": hslTriplet(status.warning),
    "--success": hslTriplet(status.success)
  };
}
function brandColorTokens(color, foreground) {
  if (!/^#[\da-f]{6}$/i.test(color)) throw new Error("\u8BF7\u8F93\u5165\u516D\u4F4D\u5341\u516D\u8FDB\u5236\u989C\u8272\uFF0C\u4F8B\u5982 #8E6BF2");
  const selectedForeground = foreground ?? chooseBrandForeground(color);
  if (!THEME_HEX_PATTERN.test(selectedForeground) || themeContrastRatio(color, selectedForeground) < 2.5)
    throw new Error("brandColor.foreground: contrast below 2.5:1");
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  const l = (max + min) / 2;
  const s = delta ? delta / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !delta ? 0 : ((max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4) * 60 + 360) % 360;
  const value = (sat, light) => `${Math.round(h)} ${Math.round(sat)}% ${Math.round(light)}%`;
  const primary = value(s * 100, l * 100);
  const linear = [r, g, b].map(
    (channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  );
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  const isDefault = color.toUpperCase() === DEFAULT_BRAND_COLOR;
  return {
    "--purple": primary,
    "--purple-foreground": hslTriplet(selectedForeground),
    "--brand-hsl": primary,
    "--brand-color": color,
    "--brand-membership-label": isDefault ? "var(--brand-membership-default-label)" : color,
    "--brand-membership-border-start": isDefault ? "var(--brand-membership-default-border-start)" : color,
    "--brand-membership-bg-start": isDefault ? "var(--brand-membership-default-bg-start)" : `hsl(${primary} / 0.1)`,
    "--brand-membership-bg-end": isDefault ? "var(--brand-membership-default-bg-end)" : `hsl(${primary} / 0.1)`,
    "--brand-tab-bg": `hsl(${primary} / 0.1)`,
    "--brand-tab-bg-dark": `hsl(${primary} / 0.1)`,
    "--brand-tab-label": `hsl(${luminance > 0.4 ? value(s * 100, 30) : primary})`,
    "--brand-tab-label-dark": `hsl(${value(s * 100, Math.max(l * 100, 72))})`,
    "--brand-hover": "hsl(var(--purple-dark))",
    "--brand-border-light": value(s * 100, 92),
    "--brand-border-dark": value(s * 100, 30),
    "--brand-border": `hsl(${primary} / 0.3)`,
    "--brand-rgb": [r, g, b].map((channel) => Math.round(channel * 255)).join(","),
    "--brand-foreground": selectedForeground,
    "--brand-ink-dark": value(s * 100, Math.max(l * 100, 72)),
    "--brand-ink": luminance > 0.4 ? value(s * 100, 30) : primary,
    "--brand-tint": `color-mix(in srgb, ${color} 10%, transparent)`,
    "--brand-secondary": `hsl(${primary} / 0.1)`,
    "--brand-secondary-hover": `hsl(${primary} / 0.2)`,
    "--purple-bg": `${primary} / 0.04`,
    "--purple-active": `${primary} / 0.1`,
    "--ring": primary,
    "--sidebar-primary": primary,
    "--sidebar-primary-foreground": hslTriplet(selectedForeground),
    "--sidebar-ring": primary,
    "--gradient-primary": `linear-gradient(304deg, #ffd1a8 3.56%, ${color} 86.25%)`,
    "--purple-light": value(s * 100, Math.min(l * 100 + 10, 98)),
    "--purple-dark": color.toUpperCase() === DEFAULT_BRAND_COLOR ? "255 68% 62%" : value(Math.max(s * 100 - 16, 0), Math.max(l * 100 - 6, 0)),
    "--purple-30": `${primary} / 0.3`
  };
}

// src/preload/api/theme-api.ts
var THEME_STORAGE_KEY = "raccoon-lab-desktop-theme";
var BRAND_STORAGE_KEY = "raccoon-lab-desktop-brand-color";
function legacyPreference() {
  try {
    const mode = window.localStorage.getItem(THEME_STORAGE_KEY);
    const brandColor = window.localStorage.getItem(BRAND_STORAGE_KEY);
    const validMode = mode === "system" || mode === "light" || mode === "dark" ? mode : void 0;
    const validBrand = brandColor && /^#[\da-f]{6}$/i.test(brandColor) ? brandColor : void 0;
    return validMode || validBrand ? {
      ...validMode ? { mode: validMode } : {},
      ...validBrand ? { brandColor: validBrand } : {}
    } : void 0;
  } catch {
    return void 0;
  }
}
function applyPrepaintTheme(snapshot) {
  const apply = () => {
    const root = document.documentElement;
    if (!root) return;
    const dark = snapshot.selection.mode === "dark" || snapshot.selection.mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches;
    root.classList.toggle("dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
    const palette = snapshot.theme[dark ? "dark" : "light"];
    const semanticTokens = themePaletteToCssVars(palette);
    for (const name of Object.keys(semanticTokens)) root.style.removeProperty(name);
    const tokens = snapshot.theme.id === DEFAULT_THEME_DEFINITION.id ? brandColorTokens(palette.primary.base, palette.primary.foreground) : {
      ...brandColorTokens(palette.primary.base, palette.primary.foreground),
      ...semanticTokens
    };
    for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
  };
  if (document.documentElement) apply();
  else {
    const observer = new window.MutationObserver(() => {
      if (!document.documentElement) return;
      observer.disconnect();
      apply();
    });
    observer.observe(document, { childList: true });
  }
}
function createDesktopThemeAPI(ipc, options = {}) {
  const initialSnapshot = ipc.sendSync(
    "desktop-theme:bootstrap",
    options.migrateLegacy ? legacyPreference() : void 0
  );
  if (initialSnapshot) applyPrepaintTheme(initialSnapshot);
  return Object.freeze({
    initialSnapshot,
    getSnapshot: () => ipc.invoke("desktop-theme:get-snapshot"),
    onChanged: (callback) => {
      const listener = (_event, snapshot) => {
        applyPrepaintTheme(snapshot);
        callback(snapshot);
      };
      ipc.on("desktop-theme:changed", listener);
      return () => ipc.removeListener("desktop-theme:changed", listener);
    }
  });
}

// src/preload/quick-bar.ts
var { client, agent } = createClientAPIs(import_electron.ipcRenderer);
var quickBarClient = {
  info: client.info,
  trackConversation: client.trackConversation,
  listSessions: client.listSessions,
  createConversation: client.createConversation,
  getMessages: client.getMessages,
  appendMessages: client.appendMessages,
  updateAssistant: client.updateAssistant,
  searchLocalReferences: client.searchLocalReferences,
  getInputState: client.getInputState,
  saveInputDraft: client.saveInputDraft,
  recordInputSent: client.recordInputSent,
  restoreInputAttachments: client.restoreInputAttachments,
  uploadAttachment: client.uploadAttachment,
  removeAttachment: client.removeAttachment,
  materializeAttachments: client.materializeAttachments,
  materializeReferences: client.materializeReferences,
  copyText: client.copyText,
  getGeneralSettings: client.getGeneralSettings,
  onLanguageUpdated: client.onLanguageUpdated,
  onSessionCatalogInvalidated: client.onSessionCatalogInvalidated
};
var quickBarAgent = {
  setSessionPermissionMode: agent.setSessionPermissionMode,
  createSession: agent.createSession,
  status: agent.status,
  send: agent.send,
  cancel: agent.cancel,
  inject: agent.inject,
  cancelInject: agent.cancelInject,
  respondPermission: agent.respondPermission,
  onEvent: agent.onEvent,
  onPermissionRequest: agent.onPermissionRequest,
  onPermissionDismiss: agent.onPermissionDismiss
};
var quickBar = Object.freeze({
  getContext: () => import_electron.ipcRenderer.invoke("quick-bar:get-context"),
  captureSelection: (options) => import_electron.ipcRenderer.invoke("quick-bar:capture-selection", { automatic: options?.automatic === true }),
  readClipboardText: () => import_electron.ipcRenderer.invoke("quick-bar:read-clipboard-text"),
  hide: () => import_electron.ipcRenderer.send("quick-bar:hide"),
  show: () => import_electron.ipcRenderer.invoke("quick-bar:show").then(() => void 0),
  setHeight: (height) => import_electron.ipcRenderer.send("quick-bar:set-height", height),
  navigate: (path) => import_electron.ipcRenderer.invoke("quick-bar:navigate", { path }),
  checkPermission: () => import_electron.ipcRenderer.invoke("quick-bar:check-permission"),
  openPermissionSettings: () => import_electron.ipcRenderer.invoke("quick-bar:open-permission-settings"),
  onRefresh: (callback) => {
    const listener = () => callback();
    import_electron.ipcRenderer.on("quick-bar:refresh", listener);
    return () => import_electron.ipcRenderer.removeListener("quick-bar:refresh", listener);
  }
});
import_electron.contextBridge.exposeInMainWorld("desktopClient", Object.freeze(quickBarClient));
import_electron.contextBridge.exposeInMainWorld("localClientAgent", Object.freeze(quickBarAgent));
import_electron.contextBridge.exposeInMainWorld("quickBar", quickBar);
import_electron.contextBridge.exposeInMainWorld("desktopTheme", createDesktopThemeAPI(import_electron.ipcRenderer));
