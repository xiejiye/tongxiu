"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isWebSearchUpdate = exports.isCitationSourceType = exports.CITATION_SOURCE_TYPES = void 0;
exports.citationSourceContent = citationSourceContent;
exports.citationSourceUrl = citationSourceUrl;
exports.normalizeCitationRefs = normalizeCitationRefs;
exports.citationUpdateSourceType = citationUpdateSourceType;
exports.extractCitationSourcePayload = extractCitationSourcePayload;
exports.readCitationSources = readCitationSources;
exports.upsertCitationSourceGroup = upsertCitationSourceGroup;
exports.CITATION_SOURCE_TYPES = ['web_search', 'kb_search', 'web_search_summary'];
const isCitationSourceType = (value) => exports.CITATION_SOURCE_TYPES.some(type => type === value);
exports.isCitationSourceType = isCitationSourceType;
const record = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : null;
const field = (value, keys) => {
    for (const key of keys) {
        const found = Object.keys(value).find(name => name.toLowerCase() === key.toLowerCase());
        if (found !== undefined)
            return value[found];
    }
};
const string = (value) => (typeof value === 'string' ? value.trim() : '');
function citationSourceContent(value) {
    if (typeof value !== 'string')
        return value;
    try {
        return JSON.parse(value);
    }
    catch {
        return null;
    }
}
const sourceTag = (value) => {
    if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
        return `ref_${value}`;
    const text = string(value);
    if (/^\d+$/.test(text))
        return `ref_${text}`;
    return /^ref_[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(text) ? text : undefined;
};
/** 来源只提供可打开的公开网页地址；保留原查询串，避免改坏签名链接。 */
function citationSourceUrl(value) {
    let url = string(value);
    if (url.startsWith('//'))
        url = `https:${url}`;
    if (/^(?:www\.|[a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::\d+)?(?:[/?#]|$)/i.test(url))
        url = `https://${url}`;
    try {
        const parsed = new URL(url);
        return ['http:', 'https:'].includes(parsed.protocol) &&
            parsed.hostname &&
            !parsed.username &&
            !parsed.password
            ? url
            : '';
    }
    catch {
        return '';
    }
}
const urlKeys = ['url', 'href', 'link', 'source_url', 'sourceUrl', 'article_url', 'articleUrl'];
const resultKeys = [
    'refs',
    'references',
    'results',
    'web_results',
    'webResults',
    'items',
    'value',
    'organic_results',
    'data',
];
function resultItems(value, depth = 0) {
    if (depth > 4)
        return [];
    if (Array.isArray(value))
        return value.flatMap(item => {
            const candidate = record(item);
            return candidate && field(candidate, urlKeys) ? [candidate] : [];
        });
    const candidate = record(value);
    if (!candidate)
        return [];
    if (field(candidate, urlKeys))
        return [candidate];
    for (const key of resultKeys) {
        const items = field(candidate, [key]);
        if (Array.isArray(items))
            return resultItems(items, depth + 1);
    }
    for (const nested of Object.values(candidate)) {
        const items = resultItems(nested, depth + 1);
        if (items.length)
            return items;
    }
    return [];
}
function normalizeCitationRefs(value, sourceType = 'web_search') {
    const content = citationSourceContent(value);
    const summaryRefs = record(content)?.references;
    return resultItems(sourceType === 'web_search_summary' && Array.isArray(summaryRefs) ? summaryRefs : content).flatMap(item => {
        const asset = record(item.asset_search_results);
        const doc = record(item.doc_search_results);
        // 临时知识库不产生可追溯来源；文件/文档 ID 也不能替代已提供的完整 URL。
        if (sourceType === 'kb_search' && string(asset?.document_path).includes('asset-temp'))
            return [];
        const rawUrl = field(item, urlKeys);
        if (sourceType === 'kb_search' && !/^https?:\/\//i.test(string(rawUrl)))
            return [];
        const url = citationSourceUrl(rawUrl);
        if (!url)
            return [];
        // SortId 是服务端编号；数组顺序可能已经重排，不能用下标补造引用映射。
        const tag = sourceTag(field(item, ['reference_tag', 'referenceTag'])) ??
            sourceTag(field(item, ['sort_id', 'sortId']));
        const sourceId = string(field(item, ['Id', 'result_id', 'resultId']));
        const aliases = Array.isArray(item.reference_aliases)
            ? item.reference_aliases.flatMap(value => (sourceTag(value) ? [sourceTag(value)] : []))
            : [];
        if (/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(sourceId))
            aliases.push(sourceId.startsWith('ref_') ? sourceId : `ref_${sourceId}`);
        const imagesValue = field(item, ['images', 'image_urls', 'imageUrls']);
        const images = Array.isArray(imagesValue)
            ? imagesValue.map(citationSourceUrl).filter(Boolean)
            : [];
        const image = citationSourceUrl(field(item, ['image_url', 'imageUrl', 'thumbnail', 'thumbnailUrl']));
        if (image)
            images.unshift(image);
        const score = field(item, ['score']);
        return [
            {
                title: string(field(item, ['title', 'name'])) ||
                    string(asset?.name) ||
                    string(doc?.title) ||
                    url,
                url,
                domain: string(field(item, ['display_url', 'displayUrl', 'domain'])) || new URL(url).hostname,
                passage: string(field(item, ['passage', 'snippet', 'summary', 'description', 'content'])),
                date: string(field(item, ['date', 'published_at', 'publishedAt'])),
                images,
                score: typeof score === 'number' && Number.isFinite(score) ? score : 0,
                type: string(item.type) || 'web',
                ...(tag ? { reference_tag: tag } : {}),
                ...(aliases.length ? { reference_aliases: [...new Set(aliases)] } : {}),
            },
        ];
    });
}
function candidates(value, acc, depth = 0) {
    if (value == null || depth > 5)
        return;
    acc.push(value);
    if (typeof value === 'string') {
        const snippets = [
            value.trim().replace(/^\[(?:OK|ERROR)\]\s*/i, ''),
            ...Array.from(value.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi), match => match[1].trim()),
        ];
        for (const snippet of new Set(snippets)) {
            if (!snippet.startsWith('{') && !snippet.startsWith('['))
                continue;
            try {
                candidates(JSON.parse(snippet), acc, depth + 1);
            }
            catch {
                /* 非 JSON 工具文本继续走兼容解析。 */
            }
        }
    }
    else if (Array.isArray(value))
        value.forEach(item => candidates(item, acc, depth + 1));
    else {
        const candidate = record(value);
        if (candidate)
            for (const key of [
                'content',
                'text',
                'result',
                'Result',
                'rawOutput',
                'raw_output',
                'data',
                'Data',
            ])
                if (key in candidate)
                    candidates(candidate[key], acc, depth + 1);
    }
}
function citationUpdateSourceType(update) {
    const name = (update.toolName || update.tool_name || update.name || update.kind || '').trim();
    if ((0, exports.isCitationSourceType)(name))
        return name;
    const titleType = update.title?.match(/\b(web_search_summary|kb_search|web_search|search_query)\b/)?.[1];
    if ((0, exports.isCitationSourceType)(titleType))
        return titleType;
    return name === 'web_search' ||
        name === 'search_query' ||
        /\b(?:web_search|search_query)\b/.test(update.title || '') ||
        (typeof update.rawInput?.Query === 'string' &&
            ['web', 'image'].includes(String(update.rawInput.SearchType)))
        ? 'web_search'
        : null;
}
const isWebSearchUpdate = (update) => citationUpdateSourceType(update) === 'web_search';
exports.isWebSearchUpdate = isWebSearchUpdate;
function extractCitationSourcePayload(update, knownSourceType = citationUpdateSourceType(update)) {
    const values = [];
    candidates(update.rawOutput, values);
    candidates(update.content, values);
    // 标准化事件优先于同一次更新附带的原始工具结果。
    const explicit = values.find(value => (0, exports.isCitationSourceType)(record(value)?.type) &&
        (Array.isArray(record(value)?.refs) || Array.isArray(record(value)?.references)));
    if (explicit !== undefined) {
        const value = record(explicit);
        const sourceType = value.type;
        return {
            type: sourceType,
            refs: normalizeCitationRefs(explicit, sourceType),
            toolCallId: update.toolCallId,
            ...(sourceType === 'web_search_summary' && typeof value.summary === 'string'
                ? { summary: value.summary }
                : {}),
        };
    }
    if (!knownSourceType)
        return null;
    for (const value of values) {
        const refs = normalizeCitationRefs(value, knownSourceType);
        if (refs.length)
            return { type: knownSourceType, refs, toolCallId: update.toolCallId };
    }
    const refs = values.flatMap(value => typeof value !== 'string'
        ? []
        : value.split(/\n+/).flatMap(line => {
            const match = line.match(/^\s*(\d+)[.)、]\s*(.+?)\s*\|\s*(https?:\/\/\S+)(?:\s*\|\s*(.*))?$/);
            return match
                ? normalizeCitationRefs([
                    {
                        reference_tag: `ref_${match[1]}`,
                        title: match[2],
                        url: match[3],
                        passage: match[4],
                    },
                ])
                : [];
        }));
    return refs.length ? { type: knownSourceType, refs, toolCallId: update.toolCallId } : null;
}
function readCitationSources(value) {
    if (!Array.isArray(value))
        return [];
    return value.flatMap(item => {
        const group = record(item);
        return group &&
            typeof group.toolCallId === 'string' &&
            group.toolCallId.trim() &&
            Array.isArray(group.refs)
            ? [
                {
                    toolCallId: group.toolCallId,
                    ...((0, exports.isCitationSourceType)(group.sourceType) ? { sourceType: group.sourceType } : {}),
                    ...(group.sourceType === 'web_search_summary' && typeof group.summary === 'string'
                        ? { summary: group.summary }
                        : {}),
                    refs: normalizeCitationRefs(group.refs, (0, exports.isCitationSourceType)(group.sourceType) ? group.sourceType : 'web_search'),
                },
            ]
            : [];
    });
}
function upsertCitationSourceGroup(groups, group) {
    const next = groups.slice();
    const index = next.findIndex(item => item.toolCallId === group.toolCallId);
    if (index < 0)
        next.push(group);
    else {
        const previous = new Map(next[index].refs.map(ref => [new URL(ref.url).href, ref]));
        // 旧运行时的标准化快照可能省略 Id 别名；只为同一调用、同一 URL 保留已观察到的别名。
        next[index] = {
            ...group,
            refs: group.refs.map(ref => {
                const aliases = [
                    ...new Set([
                        ...(previous.get(new URL(ref.url).href)?.reference_aliases || []),
                        ...(ref.reference_aliases || []),
                    ]),
                ];
                const retained = ref.reference_tag?.startsWith('ref_web_')
                    ? aliases.filter(alias => !/^ref_\d+$/.test(alias))
                    : aliases;
                return aliases.length ? { ...ref, reference_aliases: retained } : ref;
            }),
        };
    }
    return next;
}
//# sourceMappingURL=citations.js.map