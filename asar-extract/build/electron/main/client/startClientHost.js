"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startClientHost = startClientHost;
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const electron_log_1 = __importDefault(require("electron-log"));
const authAccess_1 = require("./account/authAccess");
const registerAccountHandlers_1 = require("./account/registerAccountHandlers");
const webLogin_1 = require("./account/webLogin");
const registerAgentBridge_1 = require("./agent/registerAgentBridge");
const registerMemoryHandlers_1 = require("./agent/registerMemoryHandlers");
const artifactPreview_1 = require("./artifacts/artifactPreview");
const officePreviewHost_1 = require("./artifacts/officePreviewHost");
const presentationHost_1 = require("./artifacts/presentationHost");
const registerArtifactHandlers_1 = require("./artifacts/registerArtifactHandlers");
const registerClientInfo_1 = require("./bootstrap/registerClientInfo");
const registerRuntimeHandlers_1 = require("./bootstrap/registerRuntimeHandlers");
const embeddedBrowser_1 = require("./browser/embeddedBrowser");
const capabilityService_1 = require("./capabilities/capabilityService");
const defaultSkills_1 = require("./capabilities/defaultSkills");
const ipc_1 = require("./capabilities/experts/ipc");
const registerCapabilities_1 = require("./capabilities/registerCapabilities");
const skillLibrary_1 = require("./capabilities/skillLibrary");
const registerChangeHandlers_1 = require("./changes/registerChangeHandlers");
const channelHost_1 = require("./channels/channelHost");
const registerBrowserGateway_1 = require("./connectors/registerBrowserGateway");
const decisionAlarms_1 = require("./conversation/decisionAlarms");
const inputState_1 = require("./conversation/inputState");
const registerConversationHandlers_1 = require("./conversation/registerConversationHandlers");
const registerConversationTracking_1 = require("./conversation/registerConversationTracking");
const sessionAccess_1 = require("./conversation/sessionAccess");
const registerConnectorExport_1 = require("./data-sources/registerConnectorExport");
const registerReferenceHandlers_1 = require("./data-sources/registerReferenceHandlers");
const clientIpc_1 = require("./ipc/clientIpc");
const modelPresets_1 = require("./models/modelPresets");
const modelSettings_1 = require("./models/modelSettings");
const registerModelHandlers_1 = require("./models/registerModelHandlers");
const registerNavigationHandlers_1 = require("./navigation/registerNavigationHandlers");
const questionnaireHost_1 = require("./onboarding/questionnaireHost");
const wizardHost_1 = require("./onboarding/wizardHost");
const registerProfileHandlers_1 = require("./profile/registerProfileHandlers");
const texRenderer_1 = require("./rendering/texRenderer");
const ipc_handlers_1 = require("./scenarios/ipc-handlers");
const registerScheduleResults_1 = require("./schedules/registerScheduleResults");
const scheduleAuth_1 = require("../schedules/scheduleAuth");
const registerSettingsHandlers_1 = require("./settings/registerSettingsHandlers");
const registerWorkspaceHandlers_1 = require("./workspace/registerWorkspaceHandlers");
const desktopAuthState_1 = require("../account/desktopAuthState");
const boxAgentConfig_1 = require("../agent/boxAgentConfig");
const boxAgentManager_1 = require("../agent/boxAgentManager");
const defaultSessionModelBindingStore_1 = require("../agent/defaultSessionModelBindingStore");
const llmSettings_1 = require("../agent/llmSettings");
const modelProfileRegistry_1 = require("../agent/modelProfileRegistry");
const hostedGateway_1 = require("../api/hostedGateway");
const changeHistoryManager_1 = require("../changes/changeHistoryManager");
const client_1 = require("../localChatStorage/client");
const relay_1 = require("../remote/connectors/mobile/relay");
const runtimeLocation_1 = require("../runtimes/runtimeLocation");
const runtimeProvisionController_1 = require("../runtimes/runtimeProvisionController");
const scheduleManager_1 = require("../schedules/scheduleManager");
const permissionPersistence_1 = require("../security/permissionPersistence");
const sessionPermissionStore_1 = require("../security/sessionPermissionStore");
const voiceInputIpc_1 = require("../voice/voiceInputIpc");
const voiceSummary_1 = require("../voice/voiceSummary");
const connectorHost_1 = require("./connectors/connectorHost");
const conversationModel_1 = require("./conversation/conversationModel");
const taskDefaults_1 = require("./conversation/taskDefaults");
const dataSourceHost_1 = require("./data-sources/dataSourceHost");
const hostedModels_1 = require("./models/hostedModels");
const cloudEntry_1 = require("./navigation/cloudEntry");
const localProfile_1 = require("./profile/localProfile");
const cache_service_1 = require("./scenarios/cache-service");
const preview_leases_1 = require("./scenarios/preview-leases");
const preview_scripts_1 = require("./scenarios/preview-scripts");
const scheduleConversation_1 = require("./schedules/scheduleConversation");
const scheduleHost_1 = require("./schedules/scheduleHost");
const builtinServiceSettings_1 = require("./settings/builtinServiceSettings");
const registerTeamHandlers_1 = require("./team/registerTeamHandlers");
const teamHtmlPreview_1 = require("./team/teamHtmlPreview");
const teamPptxPreview_1 = require("./team/teamPptxPreview");
const attachments_1 = require("./workspace/attachments");
const conversationWorkspace_1 = require("./workspace/conversationWorkspace");
const validateConversationWorkspace_1 = require("./workspace/validateConversationWorkspace");
const workspaceFiles_1 = require("./workspace/workspaceFiles");
const auto_refresh_1 = require("../scenarios/remote-catalog/auto-refresh");
async function startClientHost(options) {
    boxAgentManager_1.boxAgentManager.setRuntimeEnvironmentProvider(options.agentEnvironment);
    const { profile } = options;
    (0, defaultSessionModelBindingStore_1.configureDefaultSessionModelBindingStore)(profile.userData);
    const taskDefaults = (0, taskDefaults_1.createTaskDefaults)(profile.userData, profile.workspace);
    const localProfile = (0, localProfile_1.createClientLocalProfile)(profile.userData);
    const scenarioCache = (0, cache_service_1.createClientScenarioCache)(profile.userData, {
        fetch: options.scenarioFetch,
        onUpdated: snapshot => {
            if (!closed)
                options.onScenarioExamplesUpdated?.(snapshot);
        },
        config: options.scenarioConfig ||
            (() => ({
                baseUrl: process.env.TEAM_SERVICE_URL || `${(0, cloudEntry_1.resolveClientCloudEntry)(process.env)}/agentapi`,
                accessToken: (0, desktopAuthState_1.readDesktopAuthState)().accessToken,
            })),
    });
    const storage = new client_1.LocalChatStorageClient();
    await storage.open(node_path_1.default.join(profile.userData, 'local-chat.sqlite3'));
    const permissions = new sessionPermissionStore_1.LocalAgentSessionPermissionStore(node_path_1.default.join(profile.userData, 'local-agent-session-permissions.json'));
    let closed = false;
    let resourcesClosed = false;
    let closing;
    // Optional tools becoming ready must never restart ACP or gate a conversation.
    if (options.runtimeReady)
        void options.runtimeReady.then(async () => {
            if (closed)
                return;
            boxAgentManager_1.boxAgentManager.refreshRuntimeEnvironment('startup tools prepared', { restartAgent: false });
            const status = boxAgentManager_1.boxAgentManager.getStatus();
            if (status.initialized || status.childRunning) {
                const result = await boxAgentManager_1.boxAgentManager.reconcileMcpSource('system');
                if (!result.success)
                    throw new Error(result.error || 'System MCP refresh failed');
            }
        }).catch(error => electron_log_1.default.warn('[desktop-client] background tool refresh failed', error));
    let account;
    let disposeScenarioAuth;
    let messageChannels;
    let accountQr;
    function getAccountQr() {
        if (closed || !options.accountQrFactory)
            throw new Error('扫码登录暂不可用');
        return (accountQr ??= options.accountQrFactory((tokens, guard) => capabilities.runMutation(guard, () => getAccount().acceptQr(tokens, guard))));
    }
    function getAccount() {
        if (closed)
            throw new Error('账户功能暂不可用');
        if (!account) {
            account = options.account;
            if (!account)
                throw new Error('账户功能暂不可用');
            disposeScenarioAuth = account.subscribe?.(state => {
                if (!closed && state.status === 'signed-in')
                    (0, auto_refresh_1.refreshScenarioExamplesAfterAuthChange)(options.scenarioConfig
                        ? options.scenarioConfig().accessToken
                        : (0, desktopAuthState_1.readDesktopAuthState)().accessToken, () => scenarioCache.refresh());
            });
            messageChannels = (0, channelHost_1.createClientChannelHost)({
                assertSender,
                account,
                ownerId: options.artifactOwnerId ?? -1,
            });
        }
        return account;
    }
    const connectors = (0, connectorHost_1.createClientConnectorHost)({
        runtimeReady: options.runtimeReady,
        fetch: options.connectorFetch || fetch,
        openExternal: options.openConnectorExternal ||
            (async () => {
                throw new Error('外部授权入口不可用');
            }),
        oauthAvailable: options.connectorOAuthAvailable || (() => false),
        oauthRegistrationSupported: options.connectorOAuthRegistrationSupported || (() => false),
        registerOAuth: options.registerConnectorOAuth || (async () => false),
        emit: snapshot => {
            if (!closed)
                options.onConnectorsChanged?.(snapshot);
        },
    });
    // 接收客户 webLoginOptions 配置；点击登录后由 webLogin.ts 调用 oauthUrl 并打开系统浏览器。
    // renderResult 会继续传给 webLoginLoopback.ts，在返回浏览器结果页时执行。
    const webLogin = (0, webLogin_1.createWebLogin)({
        loginUrl: options.webLoginOptions?.loginUrl || 'https://xiaohuanxiong.com/login',
        preferLoopback: options.webLoginOptions?.preferLoopback,
        oauthUrl: options.webLoginOptions?.oauthUrl,
        renderResult: options.webLoginOptions?.renderResult,
        language: options.webLoginOptions?.language,
        ensureProtocol: options.webLoginOptions?.ensureProtocol ||
            (async () => {
                throw new Error('网页登录暂不可用');
            }),
        open: options.webLoginOptions?.open ||
            (async () => {
                throw new Error('网页登录暂不可用');
            }),
        // 本机回调收到授权码后，交给同一个账号服务完成换令牌和读取资料。
        authenticate: (code, guard) => capabilities.runMutation(guard, () => getAccount().loginWithCode(code, guard)),
        emit: options.onWebLoginChanged,
    });
    const attachments = (0, attachments_1.createClientAttachments)(profile.userData, storage);
    const teamPptxPreviews = (0, teamPptxPreview_1.createTeamPptxPreview)(profile.userData);
    const teamHtmlPreviews = (0, teamHtmlPreview_1.createTeamHtmlPreview)(options.artifactOwnerId ?? -1);
    const artifactPreviews = (0, artifactPreview_1.createArtifactPreview)(options.artifactOwnerId ?? -1);
    const scenarioPreviews = (0, preview_leases_1.createScenarioPreview)(options.artifactOwnerId ?? -1, scenarioCache, options.scenarioScriptsRoot
        ? name => (0, preview_scripts_1.readScenarioScript)(options.scenarioScriptsRoot, name)
        : undefined);
    const office = (0, officePreviewHost_1.createOfficePreviewHost)(profile.userData);
    const presentations = (0, presentationHost_1.createPresentationHost)({ userData: profile.userData });
    const sessionWorkspaces = new Map();
    const { ownedSession, workspaceFor, projectWorkspaceFor } = (0, sessionAccess_1.createSessionAccess)({
        storage,
        sessionWorkspaces,
        workspaceDir: profile.workspace,
        userData: profile.userData,
    });
    boxAgentManager_1.boxAgentManager.setPermissionPersistenceHandler(async (sessionId, request) => {
        if (request.scope === 'filesystem') {
            const directory = (0, permissionPersistence_1.deriveAllowedDirectoryFromPermissionPath)(request.path);
            if (directory)
                permissions.addGrantedDirectory(sessionId, directory);
            return;
        }
        const current = (0, llmSettings_1.normalizeStoredSystemSettings)((0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings);
        const patch = (0, permissionPersistence_1.buildPersistentPermissionGrantPatch)(request, current);
        if (!patch)
            return;
        (0, boxAgentConfig_1.syncBoxAgentConfig)((0, llmSettings_1.normalizeStoredSystemSettings)({ ...current, ...patch }), {
            userConfigured: true,
        });
        boxAgentManager_1.boxAgentManager.markConfigDirty('desktop-permission-grant');
    });
    const assertSender = (event) => {
        if (closed)
            throw new Error('客户端连接已关闭');
        options.assertSender(event);
    };
    const disposeVoiceInput = (0, voiceInputIpc_1.registerVoiceInputIpc)(electron_1.ipcMain, {
        assertSender: event => {
            assertSender(event);
            (0, authAccess_1.assertClientSignedIn)(getAccount().snapshot());
        },
        cleanupTranscript: params => boxAgentManager_1.boxAgentManager.runLightweightPrompt(params),
    });
    const getAccessToken = async (rejectedToken) => {
        if (closed)
            throw new Error('客户端连接已关闭');
        const account = getAccount();
        let token;
        let owner;
        try {
            token = await account.getAccessToken(() => {
                if (closed)
                    throw new Error('客户端连接已关闭');
            }, rejectedToken);
            owner = account.snapshot();
        }
        finally {
            // Suspension waits for active runs, which may be awaiting this token.
            if (!closed)
                void syncAccountWork().catch(() => { });
        }
        if (closed)
            throw new Error('客户端连接已关闭');
        const current = account.snapshot();
        if (current.status !== owner.status ||
            current.profile?.id !== owner.profile?.id ||
            current.profile?.officeIdentity !== owner.profile?.officeIdentity)
            throw new Error('账户请求已取消或超时');
        return token;
    };
    boxAgentManager_1.boxAgentManager.setModelAccessGuard(() => {
        if (closed)
            throw new Error('CLIENT_CLOSED');
        options.assertModelAccess?.(getAccount().snapshot());
    });
    const hostedModels = (0, hostedModels_1.createHostedModels)({
        getAccessToken,
        getAccountId: () => getAccount().snapshot().profile?.id,
        getOfficeIdentity: () => getAccount().snapshot().profile?.officeIdentity,
        catalogPath: options.modelCatalogPath,
    });
    const storedModelSettings = () => (0, builtinServiceSettings_1.withBuiltinServiceSettings)((0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings);
    const effectiveModelConfiguration = async () => {
        const current = storedModelSettings();
        if (current.remoteModelId && current.useDefaultRemotePreset !== true)
            return { settings: await hostedModels.settings(current), binding: undefined };
        const accountId = getAccount().snapshot().profile?.id;
        const available = await hostedModels.catalog();
        const latest = storedModelSettings();
        if (closed ||
            accountId !== getAccount().snapshot().profile?.id ||
            current.useDefaultRemotePreset !== latest.useDefaultRemotePreset ||
            (0, modelPresets_1.modelPresetRevision)(current) !== (0, modelPresets_1.modelPresetRevision)(latest))
            throw new Error('MODEL_CATALOG_REQUEST_RETIRED');
        const selected = (0, defaultSessionModelBindingStore_1.readDefaultSessionModelBinding)();
        // Runtime requests resolve a snapshot; only queued model selections/catalog sync persist defaults.
        const binding = selected.autoRouting || (selected.source === 'profile' && selected.routingMode === 'auto')
            ? (0, defaultSessionModelBindingStore_1.resolveBuiltinAutoModelBinding)(available)
            : { ...selected, source: 'builtin' };
        // An automatic selection follows the current catalog even when its old default was removed.
        const settings = binding.autoRouting && !available.models.some(item => item.name === current.remoteModelId)
            ? { ...current, remoteModelId: '' }
            : current;
        return { settings: await hostedModels.settings(settings, undefined, available), binding };
    };
    const effectiveModelSettings = async () => (await effectiveModelConfiguration()).settings;
    boxAgentManager_1.boxAgentManager.setDefaultModelBindingProvider(async () => {
        if (closed)
            throw new Error('客户端连接已关闭');
        const { settings, binding } = await effectiveModelConfiguration();
        if (closed)
            throw new Error('客户端连接已关闭');
        return (0, modelProfileRegistry_1.materializeSessionModelProfileBinding)(settings, binding);
    });
    const settingsForSave = (settings) => settings.remoteBaseUrl && settings.remoteModelId
        ? Promise.resolve(settings)
        : hostedModels.settings(settings);
    const syncPreparedModelSettings = (source, settings, reason, trigger) => {
        const changes = (0, modelSettings_1.describeModelSettingsUpdate)(source.settings, settings, profile.workspace);
        const synced = (0, boxAgentConfig_1.syncBoxAgentConfig)(settings, {
            userConfigured: source.userConfigured,
            rememberModelConfig: false,
        });
        const restartRequested = synced.synced && !changes.modelProfileOnly;
        electron_log_1.default.info('[local-agent] prepared settings sync decision', {
            trigger,
            reason,
            configWritten: synced.synced,
            userConfigured: source.userConfigured,
            ...changes,
            restartRequested,
            decision: !synced.synced
                ? 'config-unchanged'
                : changes.modelProfileOnly
                    ? 'profile-only-no-restart'
                    : 'process-settings-restart-requested',
        });
        if (restartRequested)
            boxAgentManager_1.boxAgentManager.markConfigDirty(reason);
    };
    const prepareSessionSettings = async (modelBinding, check) => {
        const source = (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)();
        const binding = modelBinding &&
            typeof modelBinding === 'object' &&
            'source' in modelBinding &&
            modelBinding.source === 'profile' &&
            'routingMode' in modelBinding &&
            (modelBinding.routingMode === 'manual' || modelBinding.routingMode === 'auto')
            ? (0, conversationModel_1.pendingConversationModel)(modelBinding)
            : undefined;
        if (binding && (0, modelProfileRegistry_1.isSessionModelProfileMissing)(binding)) {
            if (!(0, modelProfileRegistry_1.restoreMissingSessionModelProfile)(binding, source.settings)) {
                let current;
                try {
                    current = await effectiveModelConfiguration();
                }
                catch {
                    check?.();
                    electron_log_1.default.warn('[local-agent] could not resolve settings for missing session model profile');
                }
                check?.();
                if (current)
                    (0, modelProfileRegistry_1.restoreMissingSessionModelProfile)(binding, current.settings);
            }
        }
        const resolved = binding ? undefined : await effectiveModelConfiguration();
        const boundSettings = binding ? (0, modelProfileRegistry_1.sessionModelProfileSettings)(binding) : undefined;
        const settings = (0, llmSettings_1.normalizeStoredSystemSettings)({
            ...(binding
                ? source.userConfigured
                    ? (0, builtinServiceSettings_1.withBuiltinServiceSettings)(source.settings)
                    : (0, builtinServiceSettings_1.withBuiltinServiceSettings)({
                        ...source.settings,
                        ...boundSettings,
                    })
                : resolved.settings),
            localAgentWorkspaceDir: profile.workspace,
        });
        let sessionSettings = settings;
        if (binding?.routingMode === 'manual' &&
            boundSettings?.useDefaultRemotePreset === true &&
            settings.useDefaultRemotePreset === true &&
            String(boundSettings.remoteBaseUrl || '')
                .trim()
                .replace(/\/+$/, '') !==
                String(settings.remoteBaseUrl || '')
                    .trim()
                    .replace(/\/+$/, '')) {
            // Resolve the frozen model against the destination catalog before rebinding.
            // Keep the process-wide default intact when it differs from this session.
            const accountId = getAccount().snapshot().profile?.id;
            sessionSettings = await hostedModels.settings(settings, binding.model);
            const latest = (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)();
            if (closed ||
                accountId !== getAccount().snapshot().profile?.id ||
                source.userConfigured !== latest.userConfigured ||
                JSON.stringify(source.settings) !== JSON.stringify(latest.settings))
                throw new Error('MODEL_CATALOG_REQUEST_RETIRED');
        }
        // OfficeV3 syncBoxAgentWithSettings persists the effective preset before ACP startup.
        // A discovered model alone is not a config.yaml for an isolated Agent profile.
        // Keep explicit application defaults; frozen profiles only bootstrap fresh configuration.
        check?.();
        syncPreparedModelSettings(source, settings, 'desktop session settings synchronized', 'session-prepare');
        return {
            settings: sessionSettings,
            ...(resolved
                ? { modelBinding: (0, modelProfileRegistry_1.materializeSessionModelProfileBinding)(settings, resolved.binding) }
                : {}),
        };
    };
    const agent = (0, registerAgentBridge_1.registerAgentBridge)(electron_1.ipcMain, {
        manager: boxAgentManager_1.boxAgentManager,
        storage,
        authorizeSession: sessionAccess_1.authorizeClientSession,
        permissions,
        workspaceDir: profile.workspace,
        assertSender: event => {
            assertSender(event);
            (0, authAccess_1.assertClientSignedIn)(getAccount().snapshot());
        },
        prepareAuth: async () => {
            if (!(await getAccessToken()))
                throw new Error('登录态已过期，请重新登录');
        },
        prepareRuntime: () => connectors.initialize(),
        resolveConnectorSelection: selection => connectors.promptMeta(selection),
        resolveExpertSelection: selection => capabilities.resolveSelection(selection),
        assertConfigurationReady: () => capabilities.assertReadyForSession(),
        workspaceRootForSession: record => (0, conversationWorkspace_1.conversationWorkspaceRoot)(record, profile.workspace),
        resolveSessionWorkspace: (0, conversationWorkspace_1.createConversationWorkspaceResolver)({
            workspaceDir: profile.workspace,
            userData: profile.userData,
        }),
        validateWorkspace: validateConversationWorkspace_1.validateConversationWorkspace,
        validateImage: async (workspace, image) => {
            const entry = await (0, workspaceFiles_1.resolveWorkspaceEntry)(workspace, image);
            if (!entry.stat.isFile() || entry.stat.nlink !== 1)
                throw new Error('图片附件不可用');
        },
        onSessionCreated: (sessionId, result) => {
            sessionWorkspaces.set(sessionId, result.workspaceDir);
        },
        getPlanApprovalPolicy: () => (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings.autoSkipLocalAgentPlanApproval !== false,
        getSettings: prepareSessionSettings,
    });
    const clientIpc = (0, clientIpc_1.createClientIpc)({ ipcMain: electron_1.ipcMain, assertSender, getAccount });
    const { handle } = clientIpc;
    const runtimeHandle = (channel, operation) => handle(channel, async (payload, check, event) => {
        await options.runtimeReady;
        check();
        return operation(payload, check, event);
    });
    const texRenderer = (0, texRenderer_1.createTexRenderer)();
    handle('desktop-client:render-tex', payload => texRenderer.render(payload));
    const browser = (0, embeddedBrowser_1.registerEmbeddedBrowser)({
        handle,
        ownerId: options.artifactOwnerId,
        userData: profile.userData,
        getAccount,
        workspaceFor,
        ownedSession,
    });
    handle('desktop-client:summarize-voice', async (payload, check) => {
        if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 100_000)
            throw new Error('VOICE_SUMMARY_INVALID_TEXT');
        const accountId = getAccount().snapshot().profile?.id;
        const source = (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)();
        const settings = (0, llmSettings_1.normalizeStoredSystemSettings)({
            ...(await effectiveModelSettings()),
            localAgentWorkspaceDir: profile.workspace,
        });
        check();
        if (closed || accountId !== getAccount().snapshot().profile?.id)
            throw new Error('VOICE_SUMMARY_REQUEST_RETIRED');
        syncPreparedModelSettings(source, settings, 'desktop voice summary settings synchronized', 'voice-summary');
        return (0, voiceSummary_1.summarizeVoiceSummaryWithModel)({ text: payload.text, timeoutMs: payload.timeoutMs, language: payload.language }, params => boxAgentManager_1.boxAgentManager.runLightweightPrompt(params));
    });
    const capabilities = (0, capabilityService_1.createClientCapabilities)({
        agentHome: profile.agentHome,
        runtimeRoot: (0, runtimeLocation_1.getAcpRuntimeDir)(),
        expert: {
            ownerId: options.artifactOwnerId,
            language: () => (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings.language || 'zh',
            runner: {
                async runLightweightPrompt(params) {
                    // 一句话创建也可能是首次模型请求；先接 Lab 模型配置，再复用原轻量 runner。
                    const account = getAccount().snapshot().profile?.id;
                    const source = (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)();
                    const settings = (0, llmSettings_1.normalizeStoredSystemSettings)({
                        ...(await effectiveModelSettings()),
                        localAgentWorkspaceDir: profile.workspace,
                    });
                    if (closed || account !== getAccount().snapshot().profile?.id)
                        throw new Error('EXPERT_REQUEST_RETIRED');
                    (0, authAccess_1.assertClientSignedIn)(getAccount().snapshot());
                    syncPreparedModelSettings(source, settings, 'desktop expert draft settings synchronized', 'expert-draft');
                    return boxAgentManager_1.boxAgentManager.runLightweightPrompt(params);
                },
            },
        },
        chooseSkillSource: options.chooseSkillSource ||
            (async () => {
                throw new Error('文件选择器不可用');
            }),
        releaseExpert: (kind, id) => {
            if (kind === 'expert')
                boxAgentManager_1.boxAgentManager.releaseExpertSessions(id);
        },
        assertCanMutate: sessionId => {
            if (agent.hasPending() ||
                (sessionId ? [sessionId] : boxAgentManager_1.boxAgentManager.getActiveSessionIds()).some(id => boxAgentManager_1.boxAgentManager.getConversationState(id).busy))
                throw new Error('当前任务执行中，请稍后修改能力配置');
        },
    });
    let defaultSkillsReady = false;
    let defaultSkillsInstalling;
    async function prepareDefaultSkills() {
        const skillIds = options.defaultSkills;
        if (!skillIds?.length || defaultSkillsReady)
            return;
        const state = getAccount().snapshot();
        if (state.status !== 'signed-in')
            return;
        if (!defaultSkillsInstalling) {
            const owner = state.profile?.id;
            const check = () => {
                const current = getAccount().snapshot();
                if (closed || current.status !== 'signed-in' || current.profile?.id !== owner)
                    throw new Error('ACCOUNT_CHANGED');
            };
            defaultSkillsInstalling = capabilities
                .runConfigurationMutation(check, () => (0, defaultSkills_1.installDefaultSkills)(skillIds, check))
                .then(() => {
                defaultSkillsReady = true;
            })
                .finally(() => {
                defaultSkillsInstalling = undefined;
            });
        }
        await defaultSkillsInstalling;
    }
    // 首次读取等待安装；失败后下次打开技能页即可重试，不影响已有技能的读取。
    const prepareSkills = () => prepareDefaultSkills().catch(() => console.warn('[default-skills] market installation unavailable; retry when opening skills'));
    (0, registerCapabilities_1.registerClientCapabilities)(handle, capabilities, prepareSkills);
    (0, ipc_1.registerExperts)(handle, capabilities.experts, () => getAccount().snapshot().profile?.id || '', () => (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings.language || 'zh');
    const skillLibrary = (0, skillLibrary_1.createClientSkillLibrary)({
        capabilities,
        userData: profile.userData,
        chooseDirectory: () => {
            const language = (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings.language;
            return options.chooseSkillDirectory
                ? options.chooseSkillDirectory(language === 'en' || language === 'ja' ? language : 'zh')
                : options.chooseSkillSource?.('directory') || Promise.resolve(null);
        },
        prepareSkills,
        takeNavigation: options.takeSkillNavigation,
        accountKey: () => getAccount().snapshot().profile?.id || '',
    });
    skillLibrary.register(handle);
    connectors.register(runtimeHandle);
    const dataSources = (0, dataSourceHost_1.createClientDataSourceHost)({
        applyVaultRuntime: () => boxAgentManager_1.boxAgentManager.applyRuntimeEnvironment('obsidian source configuration changed'),
        reconcileDatabases: async () => {
            let result = await boxAgentManager_1.boxAgentManager.reconcileMcpSource('system');
            if (!result.success) {
                await boxAgentManager_1.boxAgentManager.applyRuntimeEnvironment('database source reconciliation fallback');
                result = await boxAgentManager_1.boxAgentManager.reconcileMcpSource('system');
            }
            if (!result.success)
                throw new Error('EXTERNAL_DATABASE_SYNC_FAILED');
        },
        chooseDirectory: async () => {
            if (!options.chooseLocalDataSourceDirectory)
                throw new Error('EXTERNAL_UNAVAILABLE');
            const language = (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)().settings.language;
            return options.chooseLocalDataSourceDirectory(language === 'en' || language === 'ja' ? language : 'zh');
        },
    });
    dataSources.register(runtimeHandle);
    (0, registerConnectorExport_1.registerConnectorExport)(runtimeHandle);
    scheduleManager_1.scheduleManager.setConnectorStatusProvider(connectors.scheduleStatuses);
    const schedules = (0, scheduleHost_1.createClientScheduleHost)({
        isAuthenticated: () => !closed && getAccount().snapshot().status === 'signed-in',
        userData: profile.userData,
        prepareRuntime: async () => {
            const source = (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)();
            const settings = (0, llmSettings_1.normalizeStoredSystemSettings)({
                ...(await effectiveModelSettings()),
                localAgentWorkspaceDir: profile.workspace,
            });
            syncPreparedModelSettings(source, settings, 'desktop schedule settings synchronized', 'schedule-prepare');
            await connectors.initialize();
        },
        chooseWorkspace: options.chooseScheduleWorkspace ||
            (async () => {
                throw new Error('工作区选择器不可用');
            }),
        skillNames: async () => (await capabilities.list()).skills.map(skill => skill.name),
        validateLocalBindings: (value, existing) => dataSources.validateBindings(value, existing),
        resolveSourceReferenceIds: value => dataSources.resolveScheduleReferences(value),
        emit: value => {
            if (!closed)
                options.onScheduleTasksChanged?.(value);
        },
    });
    schedules.register(handle);
    let backgroundReady = false;
    let backgroundSuspension = Promise.resolve();
    function syncAccountWork() {
        const state = getAccount().snapshot();
        if (state.status === 'signed-in' && !backgroundReady) {
            backgroundReady = true;
            void prepareSkills();
            void connectors.initializeSaved().catch(() => { });
            void schedules.start().catch(() => { });
        }
        else if (state.status !== 'signed-in' && backgroundReady) {
            skillLibrary.close();
            backgroundReady = false;
            backgroundSuspension = schedules.suspend();
        }
        const login = webLogin.snapshot();
        options.onWebLoginChanged?.({ ...login, account: state });
        return backgroundSuspension;
    }
    const resultConversations = (0, scheduleConversation_1.createScheduleConversationService)({
        storage,
        scheduler: scheduleManager_1.scheduleManager,
    });
    const inputState = (0, inputState_1.createClientInputState)({
        userData: profile.userData,
        storage,
        attachments,
        ownedSession,
    });
    inputState.register(handle);
    (0, registerBrowserGateway_1.registerBrowserGateway)({ handle: runtimeHandle, options });
    (0, registerScheduleResults_1.registerScheduleResults)({ handle, resultConversations });
    (0, registerClientInfo_1.registerClientInfo)({ handle, profile });
    (0, registerConversationTracking_1.registerConversationTracking)({
        handle,
        ownedSession,
        identity: () => {
            const profile = getAccount().snapshot().profile;
            return { accountId: profile?.id || '', officeIdentity: profile?.officeIdentity || '' };
        },
        deliver: options.onConversationTracking,
    });
    (0, registerProfileHandlers_1.registerProfileHandlers)({ handle, localProfile, options, storage });
    // 完整用户资料：Office AccountAPI → CloudHost 注册的 preload IPC → options.getUserInfo。
    // 公共装配刷新账号并返回资料缓存；企业可通过 onUserInfo 在缓存前过滤私有字段。
    handle('desktop-client:get-user-info', (_payload, check) => {
        if (!options.getUserInfo)
            throw new Error('USER_INFO_UNAVAILABLE');
        return options.getUserInfo(check);
    });
    (0, registerAccountHandlers_1.registerAccountHandlers)({
        peekAccountQr: () => accountQr,
        capabilities,
        getAccount,
        getAccountQr,
        handle,
        profile,
        syncAccountWork,
        webLogin,
    });
    handle('desktop-client:team-open-pptx-preview', (payload, check) => teamPptxPreviews.open(payload.name, payload.bytes, check));
    handle('desktop-client:team-open-html-preview', (payload, check) => {
        check();
        return teamHtmlPreviews.open(payload.name, payload.bytes);
    });
    handle('desktop-client:team-close-html-preview', payload => teamHtmlPreviews.revoke(payload.id));
    const teamHandlers = (0, registerTeamHandlers_1.registerTeamHandlers)({
        documentRunner: async (params) => {
            // 团队文档使用的隐藏内置 Skill：只记名称和阶段，不记录用户正文。
            electron_log_1.default.info('team-document writing stage', {
                stage: params._meta.stage,
                skill: params._meta.writing_skill ?? null,
            });
            const settings = await effectiveModelSettings();
            return boxAgentManager_1.boxAgentManager.runOneShotPrompt({
                prompt: `${params.systemPrompt}\n\nInput JSON:\n${params.prompt}`,
                workspaceLabel: params.workspaceLabel,
                workspaceDir: node_path_1.default.join(profile.userData, 'team-document-generation'),
                timeoutMs: params.timeoutMs,
                cancellationKey: params.requestId,
                onUpdate: params.onUpdate,
                signal: params.signal,
                _meta: {
                    ...params._meta,
                    utility: true,
                    deep_think: true,
                    permission_mode: 'default',
                    llm_binding: (0, conversationModel_1.prepareConversationModel)(settings, null),
                },
            });
        },
        handle,
        profile,
        chooseDirectory: options.chooseTaskWorkspace,
        account: () => getAccount().snapshot(),
        onAccountChange: listener => getAccount().subscribe(listener),
    });
    (0, registerReferenceHandlers_1.registerReferenceHandlers)({ dataSources, handle, ownedSession, sessionWorkspaces });
    (0, registerModelHandlers_1.registerModelHandlers)({
        capabilities,
        effectiveModelSettings,
        handle,
        hostedModels,
        ownedSession,
        profile,
        settingsForSave,
        storage,
        storedModelSettings,
    });
    const decisionAlarms = (0, decisionAlarms_1.createDecisionAlarms)();
    (0, registerConversationHandlers_1.registerConversationHandlers)({
        getArchiveAccount: () => getAccount().snapshot(),
        onDeleted: id => browser.closeScope(`local:${id}`),
        decisionAlarms,
        agent,
        capabilities,
        handle,
        ownedSession,
        profile,
        sessionWorkspaces,
        storage,
        taskDefaults,
        teamWorkspaces: teamHandlers.workspaces,
    });
    (0, registerWorkspaceHandlers_1.registerWorkspaceHandlers)({
        projectWorkspaceFor,
        attachments,
        handle,
        options,
        ownedSession,
        sessionWorkspaces,
        storage,
        taskDefaults,
        workspaceFor,
    });
    (0, registerChangeHandlers_1.registerChangeHandlers)({ handle, ownedSession, profile, workspaceFor });
    (0, registerArtifactHandlers_1.registerArtifactHandlers)({
        artifactPreviews,
        handle,
        options,
        ownedSession,
        presentations,
        office,
        workspaceFor,
    });
    (0, registerNavigationHandlers_1.registerNavigationHandlers)({ handle });
    (0, ipc_handlers_1.registerScenarioHandlers)({ handle, scenarioCache, scenarioPreviews, capabilities });
    (0, registerRuntimeHandlers_1.registerRuntimeHandlers)({ handle: runtimeHandle });
    (0, registerSettingsHandlers_1.registerSettingsHandlers)({ capabilities, handle, options });
    (0, registerMemoryHandlers_1.registerMemoryHandlers)({ handle, options });
    (0, questionnaireHost_1.registerMemoryQuestionnaireHandlers)({
        handle,
        getAccountId: () => getAccount().snapshot().profile?.id,
    });
    (0, wizardHost_1.registerOnboardingWizardHandlers)({ handle, userData: profile.userData });
    const runAutomaticCheckpointCleanup = async () => {
        try {
            if (!(await (0, changeHistoryManager_1.getCheckpointCleanupSettings)()).enabled || closed)
                return;
            await (0, changeHistoryManager_1.cleanupCheckpoints)({ keepActiveSessions: true }, boxAgentManager_1.boxAgentManager.getActiveSessionIds());
        }
        catch (error) {
            console.warn('[storage] automatic checkpoint cleanup failed', {
                error: error instanceof Error ? error.message : String(error),
            });
        }
    };
    void runAutomaticCheckpointCleanup();
    const checkpointCleanupTimer = setInterval(() => void runAutomaticCheckpointCleanup(), 6 * 60 * 60 * 1000);
    checkpointCleanupTimer.unref?.();
    const disposeDesktopAccessTokenProvider = (0, scheduleAuth_1.registerDesktopAccessTokenProvider)(getAccessToken);
    const disposeMobileRuntimePreparation = relay_1.desktopMobileRelay.registerRuntimePreparation(async (sessionId) => {
        if (closed)
            throw new Error('MOBILE_RUNTIME_PREPARATION_RETIRED');
        const owner = getAccount().snapshot().profile?.id;
        const check = () => {
            if (closed || owner !== getAccount().snapshot().profile?.id)
                throw new Error('MOBILE_RUNTIME_PREPARATION_RETIRED');
            (0, authAccess_1.assertClientSignedIn)(getAccount().snapshot());
        };
        check();
        if (!(await getAccessToken()))
            throw new Error('登录态已过期，请重新登录');
        check();
        const source = (0, boxAgentConfig_1.readBoxAgentLlmSettingsSource)();
        const builtin = !source.userConfigured || source.settings.useDefaultRemotePreset === true;
        const existingModel = boxAgentManager_1.boxAgentManager.getSessionModelBinding(sessionId);
        const binding = builtin ? existingModel || (0, defaultSessionModelBindingStore_1.readDefaultSessionModelBinding)() : undefined;
        // Relay resolves its own automatic model pool. Synchronize service configuration
        // without making an existing session depend on another model-catalog request.
        const settings = (0, llmSettings_1.normalizeStoredSystemSettings)((0, builtinServiceSettings_1.withBuiltinServiceSettings)({
            ...source.settings,
            ...(builtin
                ? {
                    remoteProvider: 'openai',
                    remoteBaseUrl: `${(0, hostedGateway_1.getDesktopHostedGatewayOrigin)() || 'https://xiaohuanxiong.com'}/api/web/llm/v2`,
                    remoteApiKey: '',
                    remoteModelId: source.settings.remoteModelId || binding.model,
                    useDefaultRemotePreset: true,
                }
                : {}),
            localAgentWorkspaceDir: profile.workspace,
        }));
        check();
        syncPreparedModelSettings(source, settings, 'desktop session settings synchronized', 'mobile-session');
        return existingModel;
    });
    return {
        refreshAgentEnvironment: () => boxAgentManager_1.boxAgentManager.refreshRuntimeEnvironment('account-environment'),
        refreshScenarioExamples: () => closed ? Promise.resolve() : scenarioCache.refresh().then(() => undefined),
        artifactRequest: (request) => closed || getAccount().snapshot().status !== 'signed-in'
            ? Promise.resolve(new Response('Unauthorized', { status: 401 }))
            : scenarioPreviews.allows(request.url, options.artifactOwnerId ?? -1)
                ? scenarioPreviews.respond(request)
                : teamHtmlPreviews.allows(request.url, options.artifactOwnerId ?? -1)
                    ? teamHtmlPreviews.respond(request)
                    : artifactPreviews.respond(request),
        invalidateArtifactPreviews: () => {
            teamHtmlPreviews.invalidate();
            artifactPreviews.invalidate();
            scenarioPreviews.invalidate();
            presentations.close();
        },
        invalidateRendererAuthorizations: () => dataSources.invalidateRendererAuthorizations(),
        allowsArtifactRequest: (url, requesterId) => !closed &&
            getAccount().snapshot().status === 'signed-in' &&
            (artifactPreviews.allows(url, requesterId) ||
                scenarioPreviews.allows(url, requesterId) ||
                teamHtmlPreviews.allows(url, requesterId)),
        handleOAuthCallback: (url) => {
            (0, authAccess_1.assertClientSignedIn)(getAccount().snapshot());
            return connectors.handleCallback(url);
        },
        handleLoginCallback: async (url) => {
            const result = await webLogin.handle(url);
            if (result && !closed)
                await syncAccountWork();
            return result;
        },
        resumeSchedules: () => getAccount().snapshot().status === 'signed-in' ? schedules.resume() : Promise.resolve(),
        hasRunningTasks: () => agent.hasPendingTasks() ||
            boxAgentManager_1.boxAgentManager
                .getActiveSessionIds()
                .some(id => boxAgentManager_1.boxAgentManager.getConversationState(id).busy),
        close() {
            return (closing ??= (async () => {
                if (!resourcesClosed) {
                    browser.dispose({ clearTabs: true });
                    closed = true;
                    disposeMobileRuntimePreparation();
                    disposeScenarioAuth?.();
                    boxAgentManager_1.boxAgentManager.setDefaultModelBindingProvider(null);
                    skillLibrary.close();
                    if (checkpointCleanupTimer)
                        clearInterval(checkpointCleanupTimer);
                    messageChannels?.retire();
                    webLogin.retire();
                    account?.retire();
                    accountQr?.retire();
                    boxAgentManager_1.boxAgentManager.setModelAccessGuard(() => {
                        throw new Error('CLIENT_CLOSED');
                    });
                    boxAgentManager_1.boxAgentManager.setRuntimeEnvironmentProvider(undefined);
                    scenarioCache.retire();
                    teamPptxPreviews.retire();
                    teamHtmlPreviews.retire();
                    artifactPreviews.retire();
                    scenarioPreviews.retire();
                    presentations.retire();
                    office.retire();
                    decisionAlarms.retire();
                    (0, runtimeProvisionController_1.cancelProvision)();
                    connectors.retire();
                    schedules.retire();
                    dataSources.retire();
                    agent.retire();
                    disposeVoiceInput();
                    teamHandlers.dispose();
                    clientIpc.removeHandlers();
                    // Stop active ACP waits before awaiting outstanding IPC, then close the SQLite worker.
                    await boxAgentManager_1.boxAgentManager.disposeAndWait();
                    await texRenderer.close();
                    await clientIpc.settled();
                    await agent.settled();
                    await connectors.settled();
                    await messageChannels?.settled();
                    await schedules.settled();
                    await resultConversations.settled();
                    await dataSources.settled();
                    await inputState.close();
                    await artifactPreviews.settled();
                    await scenarioPreviews.settled();
                    await boxAgentManager_1.boxAgentManager.disposeAndWait();
                    await storage.close();
                    await scenarioCache.settled();
                    await webLogin.settled();
                    disposeDesktopAccessTokenProvider();
                    resourcesClosed = true;
                }
                // A completed teardown is not proof that ACP and its tools exited. Keep
                // this check retryable, without reopening retired services or storage.
                if (process.platform === 'win32')
                    await boxAgentManager_1.boxAgentManager.disposeAndWait({ requireConfirmedExit: true });
            })().catch(error => {
                closing = undefined;
                throw error;
            }));
        },
    };
}
//# sourceMappingURL=startClientHost.js.map