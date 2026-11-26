"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeLocalAgentRoutingCatalog = normalizeLocalAgentRoutingCatalog;
exports.toSessionModelBinding = toSessionModelBinding;
exports.isTemporaryAutoRoutingModel = isTemporaryAutoRoutingModel;
exports.resolveAutoModelRequirements = resolveAutoModelRequirements;
exports.resolveAutoTaskComplexity = resolveAutoTaskComplexity;
exports.resolveAutoTaskAbilityLevel = resolveAutoTaskAbilityLevel;
exports.resolveAutoCatalogModel = resolveAutoCatalogModel;
exports.resolveBoundSessionModelBinding = resolveBoundSessionModelBinding;
function asRecord(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : null;
}
function asPositiveInteger(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}
function normalizeModelTags(value) {
    if (!Array.isArray(value))
        return [];
    const tags = new Set();
    for (const item of value) {
        if (typeof item !== 'string')
            continue;
        const tag = item.trim().toLowerCase();
        if (!tag || tag.length > 64 || /[\u0000-\u001f\u007f]/.test(tag))
            continue;
        tags.add(tag === 'image' || tag === 'image-understanding' ? 'vision' : tag);
        if (tags.size >= 32)
            break;
    }
    return [...tags];
}
function normalizeLocalAgentRoutingCatalog(payload) {
    const response = asRecord(payload);
    if (!response || response.code !== 0)
        return null;
    const data = asRecord(response.data);
    const categories = Array.isArray(data?.categories) ? data.categories : [];
    const chatCategory = categories.map(asRecord).find(category => category?.type === 'chat');
    if (!chatCategory)
        return null;
    const seen = new Set();
    const models = [];
    for (const item of Array.isArray(chatCategory.models) ? chatCategory.models : []) {
        const model = asRecord(item);
        if (!model)
            continue;
        const name = typeof model.name === 'string' ? model.name.trim() : '';
        if (!name || seen.has(name))
            continue;
        const params = asRecord(model.params);
        seen.add(name);
        models.push({
            name,
            description: typeof model.description === 'string' ? model.description.trim() : '',
            tags: normalizeModelTags(model.tags),
            abilityLevel: asPositiveInteger(model.ability_level) ?? 1,
            contextWindow: asPositiveInteger(params?.context_window ?? model.context_window),
            maxTokens: asPositiveInteger(params?.max_tokens),
        });
    }
    if (models.length === 0)
        return null;
    const declaredDefault = typeof chatCategory.default_model === 'string' ? chatCategory.default_model.trim() : '';
    return {
        defaultModel: models.some(model => model.name === declaredDefault)
            ? declaredDefault
            : models[0].name,
        models,
    };
}
function toSessionModelBinding(model, autoRoutingModels) {
    return {
        source: 'builtin',
        model: model.name,
        ...(model.contextWindow ? { contextWindow: model.contextWindow } : {}),
        ...(model.maxTokens ? { maxTokens: model.maxTokens } : {}),
        ...(autoRoutingModels
            ? {
                autoRouting: {
                    models: autoRoutingModels.map(candidate => ({
                        model: candidate.name,
                        tags: candidate.tags,
                        abilityLevel: candidate.abilityLevel,
                        ...(candidate.contextWindow ? { contextWindow: candidate.contextWindow } : {}),
                        ...(candidate.maxTokens ? { maxTokens: candidate.maxTokens } : {}),
                    })),
                },
            }
            : {}),
    };
}
function isTemporaryAutoRoutingModel(model) {
    const identifiers = [model.name, model.description].map(value => value.trim().toLowerCase());
    return identifiers.some(identifier => identifier.startsWith('raccoon-') || identifier.includes('deepseek'));
}
const ADVANCED_TASK_RE = /(?:分析|比较|评估|研究|调研|搜索|联网|数据|表格|图表|可视化|代码|编程|开发|项目|网站|网页|应用|调试|排查|修复|报错|错误|重构|测试|数据库|架构|推理|论证|逻辑|证明|工作流|多步骤|analysis|compare|evaluate|research|search|data|chart|code|develop|debug|fix|error|refactor|test|database|architecture|reasoning|proof|workflow|multi-step)/i;
const STANDARD_TASK_RE = /(?:办公|邮件|纪要|公文|报告|文档|文件|合同|PDF|Word|PPT|PPTX|演示文稿|幻灯片|方案|生成图片|生图|海报|office|email|minutes|report|document|file|presentation|slides?)/i;
const NORMAL_MODEL_PROMPT_LENGTH = 600;
const TASK_TAG_PATTERNS = [
    [
        'vision',
        /(?:inspect_images|看图|识图|分析.{0,6}(?:图片|图像|照片)|(?:读取|查看|检查|提取|统计).{0,80}(?:图片|图像|截图|照片|[^\s]+\.(?:avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp))|(?:图片|图像|截图|照片).{0,12}(?:内容|文字|文本|第一行|气泡|识别|分析)|视觉识别|vision|image recognition|analy[sz]e.{0,8}image|screenshot|photo)/i,
    ],
    ['html', /(?:HTML|网页|网站|webpage|website)/i],
    ['frontend', /(?:前端|页面|组件|样式|CSS|React|Vue|frontend)/i],
    ['visualization', /(?:可视化|图表|dashboard|chart|visualization)/i],
    ['code', /(?:代码|编程|开发|程序|脚本|code|coding|develop|program|script)/i],
    ['debug', /(?:调试|排查|修复|报错|错误|bug|debug|fix|error)/i],
    ['data-analysis', /(?:数据分析|数据|表格|统计|CSV|Excel|SQL|data|spreadsheet)/i],
    ['analysis', /(?:分析|比较|评估|综合判断|analysis|compare|evaluate)/i],
    ['reasoning', /(?:推理|论证|逻辑|证明|reasoning|reason|proof)/i],
    ['office', /(?:办公|邮件|纪要|公文|office|email|minutes)/i],
    ['presentation', /(?:PPT|PPTX|演示文稿|幻灯片|presentation|slides?)/i],
    ['research', /(?:研究|调研|搜索|联网|资料|research|search|investigate)/i],
    ['summary', /(?:总结|摘要|概括|提炼|summary|summarize)/i],
    ['rewrite', /(?:改写|润色|校对|翻译|rewrite|polish|proofread|translate)/i],
    ['document', /(?:文档|文件|报告|合同|PDF|Word|document|report|file)/i],
];
const TASK_TAG_ALIASES = {
    frontend: ['html'],
    visualization: ['analysis'],
    'data-analysis': ['analysis'],
    presentation: ['office'],
    research: ['analysis'],
    document: ['office'],
};
const ADVANCED_ABILITY_TAGS = new Set([
    'analysis',
    'code',
    'data-analysis',
    'debug',
    'frontend',
    'reasoning',
    'research',
    'vision',
    'visualization',
]);
function resolveAutoModelRequirements(signals) {
    const tags = new Set();
    const content = signals.content.trim();
    for (const [tag, pattern] of TASK_TAG_PATTERNS) {
        if (pattern.test(content))
            tags.add(tag);
    }
    if (signals.sessionMode === 'code_agent' || signals.workspaceModeHint === 'code_project') {
        tags.add('code');
    }
    if (signals.sessionMode === 'data_analysis')
        tags.add('data-analysis');
    if (signals.hasImages)
        tags.add('vision');
    if (signals.hasFiles || signals.hasDocumentContext)
        tags.add('document');
    if (signals.hasPresentationConfig)
        tags.add('presentation');
    if (signals.enableThink || signals.hasExpertContext || signals.hasTeamDelivery) {
        tags.add('analysis');
    }
    if (signals.enableThink)
        tags.add('reasoning');
    for (const tag of [...tags]) {
        for (const alias of TASK_TAG_ALIASES[tag] ?? [])
            tags.add(alias);
    }
    if (tags.size === 0) {
        tags.add('general');
        tags.add('chat');
    }
    const requiredAbilityLevel = resolveAutoTaskAbilityLevel(signals);
    const estimatedInputTokens = Math.max(1, signals.estimatedInputTokens ??
        Math.ceil(content.length / 2) +
            (signals.hasFiles ? 16_000 : 0) +
            (signals.hasDocumentContext ? 24_000 : 0) +
            (signals.hasExpertContext ? 8_000 : 0) +
            (signals.hasTeamDelivery ? 8_000 : 0) +
            (signals.hasPresentationConfig ? 16_000 : 0));
    return {
        taskTags: [...tags],
        requiredAbilityLevel,
        estimatedInputTokens,
    };
}
function resolveAutoTaskComplexity(signals) {
    return resolveAutoTaskAbilityLevel(signals) === 1 ? 'simple' : 'complex';
}
function resolveAutoTaskAbilityLevel(signals) {
    const content = signals.content.trim();
    const hasAdvancedTaskTag = TASK_TAG_PATTERNS.some(([tag, pattern]) => ADVANCED_ABILITY_TAGS.has(tag) && pattern.test(content));
    if (signals.enableThink ||
        signals.sessionMode === 'code_agent' ||
        signals.sessionMode === 'data_analysis' ||
        signals.workspaceModeHint === 'code_project' ||
        signals.hasImages ||
        signals.hasExpertContext ||
        signals.hasTeamDelivery ||
        hasAdvancedTaskTag ||
        ADVANCED_TASK_RE.test(content)) {
        return 3;
    }
    if (signals.workspaceModeHint === 'session_output' ||
        signals.hasFiles ||
        signals.hasDocumentContext ||
        signals.hasPresentationConfig ||
        content.length > NORMAL_MODEL_PROMPT_LENGTH ||
        STANDARD_TASK_RE.test(content)) {
        return 2;
    }
    return 1;
}
function findModel(catalog, model) {
    return model ? catalog.models.find(item => item.name === model) : undefined;
}
function resolveAutoCatalogModel({ catalog, selection, requirements, }) {
    const requiredAbilityLevel = requirements.requiredAbilityLevel;
    const configuredPool = catalog.models;
    const previous = findModel(catalog, selection.resolvedModel);
    const contextEligible = configuredPool.filter(model => !model.contextWindow || requirements.estimatedInputTokens <= model.contextWindow * 0.8);
    const knownContextModels = configuredPool.filter(model => model.contextWindow);
    const largestContextWindow = Math.max(0, ...knownContextModels.map(model => model.contextWindow ?? 0));
    const contextPool = contextEligible.length > 0
        ? contextEligible
        : largestContextWindow > 0
            ? knownContextModels.filter(model => model.contextWindow === largestContextWindow)
            : configuredPool;
    const minimumAbilityLevel = Math.max(requiredAbilityLevel, previous?.abilityLevel ?? 0);
    const candidates = contextPool.filter(model => model.abilityLevel >= minimumAbilityLevel);
    if (candidates.length === 0) {
        throw new Error(`自动选模没有满足 ability ${minimumAbilityLevel} 的模型`);
    }
    const taskTags = new Set(requirements.taskTags);
    const routedCandidates = taskTags.has('vision')
        ? candidates.filter(model => model.tags.includes('vision'))
        : candidates;
    if (routedCandidates.length === 0) {
        throw new Error('自动选模没有支持 vision 的模型');
    }
    if (previous && routedCandidates.includes(previous)) {
        return previous;
    }
    const declaredDefault = findModel(catalog, catalog.defaultModel);
    const score = (model) => {
        const matchedTags = model.tags.filter(tag => taskTags.has(tag)).length;
        let value = matchedTags * 100;
        if (requiredAbilityLevel > 1) {
            value += model.abilityLevel * 20;
        }
        else {
            value -= model.abilityLevel * 5;
            if (model.tags.includes('fast'))
                value += 25;
        }
        if (model === declaredDefault)
            value += 2;
        return value;
    };
    return routedCandidates.reduce((best, model) => (score(model) > score(best) ? model : best));
}
function isAutoModelBinding(binding) {
    const hasCandidates = (binding.autoRouting?.models.length ?? 0) > 0;
    if (!hasCandidates)
        return false;
    return binding.source === 'profile' ? binding.routingMode === 'auto' : true;
}
function resolveBoundSessionModelBinding(binding, signals) {
    if (!isAutoModelBinding(binding))
        return binding;
    const models = binding.autoRouting.models.map(candidate => ({
        name: candidate.model,
        tags: candidate.tags,
        abilityLevel: candidate.abilityLevel,
        contextWindow: candidate.contextWindow,
        maxTokens: candidate.maxTokens,
    }));
    const resolved = resolveAutoCatalogModel({
        catalog: { defaultModel: binding.model, models },
        selection: { mode: 'auto', resolvedModel: binding.model },
        requirements: resolveAutoModelRequirements(signals),
    });
    if (resolved.name === binding.model)
        return binding;
    return {
        ...binding,
        model: resolved.name,
        ...(resolved.contextWindow ? { contextWindow: resolved.contextWindow } : {}),
        ...(resolved.maxTokens ? { maxTokens: resolved.maxTokens } : {}),
    };
}
//# sourceMappingURL=localAgentModelRoutingCore.js.map