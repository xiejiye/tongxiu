"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerModelHandlers = registerModelHandlers;
const imagePresetDrafts_1 = require("./imagePresetDrafts");
const imagePresets_1 = require("./imagePresets");
const imagePresetState_1 = require("./imagePresetState");
const modelPresetDrafts_1 = require("./modelPresetDrafts");
const modelPresets_1 = require("./modelPresets");
const modelSettings_1 = require("./modelSettings");
const savedImageSettings_1 = require("./savedImageSettings");
const savedModelSettings_1 = require("./savedModelSettings");
const boxAgentConfig_1 = require("../../agent/boxAgentConfig");
const boxAgentManager_1 = require("../../agent/boxAgentManager");
const defaultSessionModelBindingStore_1 = require("../../agent/defaultSessionModelBindingStore");
const modelProfileRegistry_1 = require("../../agent/modelProfileRegistry");
const hostedGateway_1 = require("../../api/hostedGateway");
const conversationModel_1 = require("../conversation/conversationModel");
const conversationWorkspace_1 = require("../workspace/conversationWorkspace");
function registerModelHandlers(dependencies) {
    const { capabilities, effectiveModelSettings, handle, hostedModels, ownedSession, profile, settingsForSave, storage, storedModelSettings, } = dependencies;
    async function preparePresetSave(current, next) {
        const removed = (current.savedModelConfigs || []).filter(preset => !next.savedModelConfigs?.some(item => item.id === preset.id));
        if (!removed.length)
            return { settings: await settingsForSave(next) };
        const catalog = await hostedModels.catalog();
        const fallbackSettings = await hostedModels.settings(next, catalog.defaultModel, catalog);
        // Older clients detached activeSavedModelId while retaining the removed provider's settings.
        const defaultRemoved = removed.some(preset => {
            if (current.activeSavedModelId === preset.id)
                return true;
            const identity = (0, modelProfileRegistry_1.sessionModelProfileIdentity)({
                ...(0, savedModelSettings_1.applySavedModelConfig)(current, preset),
                activeSavedModelId: '',
            });
            return (0, modelProfileRegistry_1.matchesSessionModelProfile)({ ...current, activeSavedModelId: '' }, {
                ...identity,
                source: 'profile',
                version: 2,
                routingMode: 'manual',
                model: preset.remoteModelId,
            });
        });
        const prepared = await settingsForSave(defaultRemoved && !next.activeSavedModelId ? fallbackSettings : next);
        const deleted = removed.flatMap(preset => {
            const settings = (0, savedModelSettings_1.applySavedModelConfig)(current, preset);
            return [settings, { ...settings, activeSavedModelId: '' }].map(value => ({
                presetId: preset.id,
                ...(0, modelProfileRegistry_1.sessionModelProfileIdentity)(value),
            }));
        });
        const fallback = (0, conversationModel_1.prepareConversationModel)(fallbackSettings, null);
        return {
            settings: prepared,
            reset: { deleted, fallback },
            defaultBinding: defaultRemoved && !next.activeSavedModelId ? fallback : undefined,
        };
    }
    async function commitPresetSave(current, prepared, check, reason) {
        check();
        const restoreDefault = prepared.defaultBinding
            ? (0, defaultSessionModelBindingStore_1.checkpointDefaultSessionModelBinding)()
            : undefined;
        // Do not rebind any task until its configuration has been written. The
        // shared configuration queue prevents another writer during compensation.
        (0, boxAgentConfig_1.syncBoxAgentConfig)(prepared.settings, { userConfigured: true });
        try {
            if (prepared.defaultBinding)
                (0, defaultSessionModelBindingStore_1.writeDefaultSessionModelBinding)(prepared.defaultBinding);
            if (prepared.reset)
                await storage.resetModelPresetBindings(prepared.reset);
        }
        catch (error) {
            (0, boxAgentConfig_1.syncBoxAgentConfig)(current, { userConfigured: true });
            restoreDefault?.();
            boxAgentManager_1.boxAgentManager.markConfigDirty(`${reason}-rollback`);
            throw error;
        }
        if (!(0, modelSettings_1.isModelProfileOnlySettingsUpdate)(current, prepared.settings, profile.workspace))
            boxAgentManager_1.boxAgentManager.markConfigDirty(reason);
    }
    function hasOrphanedDefault(settings) {
        if (settings.useDefaultRemotePreset === true ||
            !settings.remoteModelId ||
            !settings.remoteBaseUrl ||
            (0, hostedGateway_1.isOfficialHostedGatewayUrl)(settings.remoteBaseUrl) ||
            !Array.isArray(settings.savedModelConfigs))
            return false;
        if (settings.activeSavedModelId)
            return !settings.savedModelConfigs.some(preset => preset.id === settings.activeSavedModelId);
        // Older deletions cleared the selected ID but left the provider fields behind.
        // With a persisted preset list, an unlisted custom default is no longer selectable.
        // Preserve a listed configuration even if an older writer omitted its selected ID.
        const identity = (0, modelProfileRegistry_1.sessionModelProfileIdentity)(settings);
        return !settings.savedModelConfigs.some(preset => (0, modelProfileRegistry_1.matchesSessionModelProfile)({ ...(0, savedModelSettings_1.applySavedModelConfig)(settings, preset), activeSavedModelId: '' }, {
            ...identity,
            source: 'profile',
            version: 2,
            routingMode: 'manual',
            model: settings.remoteModelId,
        }));
    }
    async function repairOrphanedDefault(check) {
        if (!hasOrphanedDefault(storedModelSettings()))
            return;
        await capabilities.runConfigurationMutation(check, async () => {
            const current = storedModelSettings();
            if (!hasOrphanedDefault(current))
                return;
            // Older versions already removed the preset but kept its active model fields.
            // Reconstruct only its identity, then reuse the same persistent deletion repair.
            const id = current.activeSavedModelId || (0, modelProfileRegistry_1.sessionModelProfileIdentity)(current).profileId;
            const removed = (0, savedModelSettings_1.snapshotSavedModelConfig)({ ...current, activeSavedModelId: id });
            const next = await preparePresetSave({
                ...current,
                activeSavedModelId: id,
                savedModelConfigs: [...(current.savedModelConfigs || []), removed],
            }, { ...current, activeSavedModelId: '' });
            await commitPresetSave(current, next, check, 'desktop-deleted-model-recovery');
        });
    }
    function mutateSelection(check, operation) {
        return capabilities.runConfigurationMutation(check, operation);
    }
    async function persistSelection(settings, check, id, pendingUpdate, defaultBinding) {
        const previousSession = id ? await storage.getSession(id) : undefined;
        check();
        if (id && !previousSession)
            throw new Error('模型选择未保存');
        const restoreConfig = settings ? (0, boxAgentConfig_1.checkpointBoxAgentConfig)() : undefined;
        const restoreDefault = defaultBinding ? (0, defaultSessionModelBindingStore_1.checkpointDefaultSessionModelBinding)() : undefined;
        const modelProfileOnlyChange = settings &&
            (0, modelSettings_1.isModelProfileOnlySettingsUpdate)(storedModelSettings(), settings, profile.workspace);
        let sessionAttempted = false, defaultAttempted = false, configAttempted = false, selectionCommitted = false;
        try {
            if (id && pendingUpdate) {
                sessionAttempted = true;
                if (!(await storage.updateSession(id, pendingUpdate)))
                    throw new Error('模型选择未保存');
            }
            check();
            if (defaultBinding) {
                defaultAttempted = true;
                (0, defaultSessionModelBindingStore_1.writeDefaultSessionModelBinding)(defaultBinding);
            }
            if (settings) {
                configAttempted = true;
                (0, boxAgentConfig_1.syncBoxAgentConfig)(settings, { userConfigured: true });
            }
            check();
            selectionCommitted = true;
        }
        catch (error) {
            const failures = [];
            // Restore global files synchronously before awaiting the storage worker.
            for (const restore of [
                configAttempted && restoreConfig,
                defaultAttempted && restoreDefault,
            ]) {
                if (typeof restore === 'function')
                    try {
                        restore();
                    }
                    catch (failure) {
                        failures.push(failure);
                    }
            }
            if (sessionAttempted && id && previousSession) {
                try {
                    if (!(await storage.updateSession(id, {
                        pendingModelBinding: previousSession.pendingModelBinding,
                        modelPresetChoice: previousSession.modelPresetChoice,
                    })))
                        throw new Error('模型选择回滚失败');
                }
                catch (failure) {
                    failures.push(failure);
                }
            }
            if (failures.length)
                throw new AggregateError([error, ...failures], 'MODEL_SELECTION_ROLLBACK_FAILED');
            throw error;
        }
        finally {
            // Profile bindings isolate active tasks; only process settings or failed writes need a reload.
            if (configAttempted && (!modelProfileOnlyChange || !selectionCommitted))
                boxAgentManager_1.boxAgentManager.markConfigDirty('desktop-model-selection');
        }
    }
    handle('desktop-client:session-points', async (payload, check) => {
        const id = await ownedSession(payload, check);
        const points = await hostedModels.sessionPoints(id);
        check();
        return points;
    });
    handle('desktop-client:get-model-settings', async (_payload, check) => {
        await repairOrphanedDefault(check);
        return (0, modelSettings_1.publicModelSettings)(await effectiveModelSettings());
    });
    handle('desktop-client:get-conversation-model', async (payload, check) => {
        const id = await ownedSession(payload, check);
        await repairOrphanedDefault(check);
        const record = await storage.getSession(id);
        check();
        const pendingModel = (0, conversationModel_1.pendingConversationModel)(record?.pendingModelBinding);
        const settings = storedModelSettings();
        if (pendingModel)
            return {
                modelName: pendingModel.model,
                bound: false,
                pending: true,
                ...(pendingModel.routingMode === 'auto' ? { automatic: true } : {}),
                ...(0, conversationModel_1.publicModelPresetChoice)(settings, pendingModel, record?.modelPresetChoice),
            };
        const binding = boxAgentManager_1.boxAgentManager.getSessionModelBinding(id) || (0, conversationWorkspace_1.conversationBinding)(record)?.modelBinding;
        const model = binding && typeof binding === 'object' && 'model' in binding ? binding.model : undefined;
        return typeof model === 'string' && model.trim()
            ? {
                modelName: model,
                bound: true,
                ...(binding && 'autoRouting' in binding && binding.autoRouting
                    ? { automatic: true }
                    : {}),
                ...(0, conversationModel_1.publicModelPresetChoice)(settings, binding, record?.modelPresetChoice),
            }
            : {
                modelName: (0, modelSettings_1.publicModelSettings)(await effectiveModelSettings()).model,
                bound: false,
            };
    });
    handle('desktop-client:set-conversation-model', async (payload, check) => {
        const id = payload.sessionId === undefined ? undefined : await ownedSession(payload, check);
        return mutateSelection(check, async () => {
            if (payload.presetId !== null &&
                (typeof payload.presetId !== 'string' ||
                    !payload.presetId ||
                    payload.presetId.length > 200))
                throw new Error('模型方案无效');
            if (!id && payload.presetId === null)
                throw new Error('模型方案无效');
            const current = storedModelSettings();
            const settings = payload.presetId === null
                ? await effectiveModelSettings()
                : (0, modelPresets_1.modelPresetForMenu)(current, payload.presetId);
            const binding = (0, conversationModel_1.prepareConversationModel)(settings, null);
            const choice = (0, conversationModel_1.modelPresetChoice)(binding, payload.presetId);
            check();
            if (payload.presetId !== null) {
                await persistSelection(settings, check, id, id ? { pendingModelBinding: binding, modelPresetChoice: choice } : undefined);
            }
            else {
                if (!id ||
                    !(await storage.updateSession(id, {
                        pendingModelBinding: binding,
                        modelPresetChoice: choice,
                    })))
                    throw new Error('模型选择未保存');
                check();
            }
            return {
                modelName: binding.model,
                bound: false,
                pending: !!id,
                ...(0, conversationModel_1.modelPresetDisplay)(settings, choice.presetId),
            };
        });
    });
    handle('desktop-client:get-model-presets', async (_payload, check) => {
        await repairOrphanedDefault(check);
        return (0, modelPresets_1.modelPresetState)(storedModelSettings());
    });
    handle('desktop-client:save-model-presets', (payload, check) => capabilities.runConfigurationMutation(check, async () => {
        const current = storedModelSettings();
        const next = await preparePresetSave(current, (0, modelPresetDrafts_1.modelPresetDraftPatch)(current, payload, profile.workspace));
        await commitPresetSave(current, next, check, 'desktop-model-presets-save');
        return (0, modelPresets_1.modelPresetState)(storedModelSettings());
    }));
    handle('desktop-client:get-hosted-models', async (_payload, check) => {
        const available = await hostedModels.catalog();
        check();
        return capabilities.runConfigurationMutation(check, async () => {
            const current = storedModelSettings();
            if (current.useDefaultRemotePreset === true || !current.remoteModelId) {
                try {
                    (0, defaultSessionModelBindingStore_1.refreshDefaultSessionModelBinding)(available);
                }
                catch (error) {
                    // Office keeps the catalog usable for manual recovery if default synchronization fails.
                    console.warn('[model-routing] default binding sync failed', error);
                }
            }
            return available;
        });
    });
    handle('desktop-client:select-hosted-model', async (payload, check) => {
        const id = payload.sessionId === undefined ? undefined : await ownedSession(payload, check);
        return mutateSelection(check, async () => {
            if (typeof payload.model !== 'string' || !payload.model.trim())
                throw new Error('请选择有效的内置模型');
            if (payload.sessionOnly !== undefined && typeof payload.sessionOnly !== 'boolean')
                throw new Error('模型选择未保存');
            if (payload.sessionOnly === true) {
                if (!id)
                    throw new Error('模型选择未保存');
                const settings = await hostedModels.settings(storedModelSettings(), payload.model);
                const binding = (0, conversationModel_1.prepareConversationModel)(settings, null);
                check();
                await persistSelection(undefined, check, id, {
                    pendingModelBinding: binding,
                    modelPresetChoice: null,
                });
                return { modelName: binding.model, bound: false, pending: true };
            }
            const { settings, binding } = await hostedModels.selection(storedModelSettings(), payload.model);
            check();
            await persistSelection(settings, check, id, id
                ? {
                    pendingModelBinding: (0, modelProfileRegistry_1.materializeSessionModelProfileBinding)(settings, binding),
                    modelPresetChoice: null,
                }
                : undefined, binding);
            return {
                modelName: settings.remoteModelId,
                bound: false,
                pending: !!id,
                ...(binding.autoRouting ? { automatic: true } : {}),
            };
        });
    });
    handle('desktop-client:get-image-presets', () => (0, imagePresetState_1.imagePresetState)(storedModelSettings()));
    handle('desktop-client:save-image-presets', (payload, check) => capabilities.runConfigurationMutation(check, async () => {
        // Image settings do not require resolving or configuring a chat model.
        const next = (0, imagePresetDrafts_1.imagePresetDraftPatch)(storedModelSettings(), payload);
        check();
        (0, boxAgentConfig_1.syncBoxAgentConfig)(next, { userConfigured: true });
        boxAgentManager_1.boxAgentManager.markConfigDirty('desktop-image-presets-save');
        return (0, imagePresetState_1.imagePresetState)(storedModelSettings());
    }));
    for (const action of ['create', 'select', 'rename', 'remove']) {
        handle(`desktop-client:${action}-image-preset`, (payload, check) => capabilities.runConfigurationMutation(check, async () => {
            const next = await settingsForSave((0, imagePresets_1.imagePresetPatch)(storedModelSettings(), action, payload));
            check();
            (0, boxAgentConfig_1.syncBoxAgentConfig)(next, { userConfigured: true });
            boxAgentManager_1.boxAgentManager.markConfigDirty(`desktop-image-preset-${action}`);
            return (0, imagePresetState_1.imagePresetState)(storedModelSettings());
        }));
    }
    for (const action of ['create', 'select', 'rename', 'remove']) {
        handle(`desktop-client:${action}-model-preset`, (payload, check) => capabilities.runConfigurationMutation(check, async () => {
            const current = storedModelSettings();
            if (action === 'remove' &&
                payload.revision !== undefined &&
                payload.revision !== (0, modelPresets_1.modelPresetRevision)(current))
                throw new Error('MODEL_PRESETS_STALE');
            const next = await preparePresetSave(current, (0, modelPresets_1.modelPresetPatch)(current, action, payload));
            await commitPresetSave(current, next, check, `desktop-model-preset-${action}`);
            return (0, modelPresets_1.modelPresetState)(storedModelSettings());
        }));
    }
    handle('desktop-client:save-model-settings', (payload, check) => capabilities.runConfigurationMutation(check, async () => {
        const current = storedModelSettings();
        const next = (0, modelPresets_1.updateActiveModelPreset)((0, savedImageSettings_1.prepareSettingsWithActiveImageGenerationForSave)((0, modelSettings_1.modelSettingsPatch)(current, payload, profile.workspace)));
        (0, boxAgentConfig_1.syncBoxAgentConfig)(next, { userConfigured: true, rememberModelConfig: true });
        if (!(0, modelSettings_1.isModelProfileOnlySettingsUpdate)(current, next, profile.workspace))
            boxAgentManager_1.boxAgentManager.markConfigDirty('desktop-model-settings');
        return (0, modelSettings_1.publicModelSettings)(storedModelSettings());
    }));
}
//# sourceMappingURL=registerModelHandlers.js.map