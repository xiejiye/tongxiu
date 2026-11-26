"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_AVATAR_COLOR = exports.LOCAL_PROFILE_ID = void 0;
exports.deriveAvatarInitials = deriveAvatarInitials;
exports.bucketIntensity = bucketIntensity;
exports.createEmptyLocalProfile = createEmptyLocalProfile;
exports.buildLocalProfileView = buildLocalProfileView;
exports.LOCAL_PROFILE_ID = 'local-profile';
exports.DEFAULT_AVATAR_COLOR = '#8E6BF2';
const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVITY_WINDOW_DAYS = 53 * 7;
const CJK_CHARACTER_PATTERN = /[\u3400-\u9fff]/u;
function deriveAvatarInitials(name) {
    const normalizedName = name.trim();
    const firstCharacter = Array.from(normalizedName).find(char => /\S/u.test(char)) || '';
    if (CJK_CHARACTER_PATTERN.test(firstCharacter)) {
        return firstCharacter;
    }
    const words = normalizedName.split(/\s+/).filter(Boolean);
    if (words.length === 0)
        return '';
    if (words.length === 1)
        return words[0].slice(0, 2).toUpperCase();
    return words
        .slice(0, 2)
        .map(word => word.charAt(0))
        .join('')
        .toUpperCase();
}
function bucketIntensity(count, maxCount = 10) {
    if (count <= 0)
        return 'bg-background-muted';
    const safeMaxCount = Math.max(maxCount, 1);
    const ratio = count / safeMaxCount;
    if (ratio <= 0.25)
        return 'bg-purple/20';
    if (ratio <= 0.5)
        return 'bg-purple/40';
    if (ratio <= 0.9)
        return 'bg-purple/70';
    return 'bg-purple';
}
function createEmptyLocalProfile(now = new Date()) {
    return {
        id: exports.LOCAL_PROFILE_ID,
        displayName: '',
        username: '',
        avatarColor: exports.DEFAULT_AVATAR_COLOR,
        planName: '',
        visibility: 'private',
        stats: [],
        activityDays: [],
        insights: [],
        topPlugins: [],
        topSkills: [],
        topTools: [],
        skillUsage: [],
        source: 'local',
        created_at: now,
        updated_at: now,
    };
}
function buildLocalProfileView({ storedProfile, sessions, messageDocuments, fileCount = 0, memoryCount = 0, now = new Date(), }) {
    const baseProfile = storedProfile || createEmptyLocalProfile(now);
    const availableSessions = sessions.filter(session => session.available !== false);
    const messageStats = getMessageStats(messageDocuments);
    const activityCounts = collectTokenActivityCounts(messageDocuments);
    const streaks = calculateStreaks(new Set(activityCounts.keys()), now);
    const capabilityUsage = buildCapabilityUsage(messageDocuments);
    const skillUsage = buildSkillUsage(messageDocuments);
    const tokenStats = getTokenStats(activityCounts);
    return {
        id: exports.LOCAL_PROFILE_ID,
        displayName: normalizeText(baseProfile.displayName),
        username: normalizeText(baseProfile.username),
        avatarColor: normalizeText(baseProfile.avatarColor) || exports.DEFAULT_AVATAR_COLOR,
        planName: normalizeText(baseProfile.planName),
        visibility: baseProfile.visibility === 'public' ? 'public' : 'private',
        stats: buildStats({
            totalTokens: tokenStats.total,
            sessionCount: availableSessions.length,
            messageCount: messageStats.totalMessages,
            skillUseCount: capabilityUsage.totalUses,
            currentStreak: streaks.current,
            longestStreak: streaks.longest,
        }),
        activityDays: buildActivityDays(activityCounts, now),
        insights: buildInsights({
            latestActiveDate: getLatestDateKey(activityCounts),
            userMessageCount: messageStats.userMessages,
            assistantMessageCount: messageStats.assistantMessages,
            uniqueSkillCount: capabilityUsage.uniqueCount,
            fileCount,
            memoryCount,
        }),
        topPlugins: capabilityUsage.topPlugins,
        topSkills: capabilityUsage.topSkills,
        topTools: capabilityUsage.topTools,
        skillUsage,
        source: 'local',
        created_at: baseProfile.created_at || now,
        updated_at: baseProfile.updated_at || now,
    };
}
function normalizeText(value) {
    return typeof value === 'string' ? value.trim() : '';
}
function parseDate(value) {
    if (!value)
        return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}
function toUtcDayStart(date) {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
function toDateKey(date) {
    return toUtcDayStart(date).toISOString().slice(0, 10);
}
function addDays(date, offset) {
    return new Date(toUtcDayStart(date).getTime() + offset * DAY_MS);
}
function dateKeyToOrdinal(dateKey) {
    const timestamp = Date.parse(`${dateKey}T00:00:00.000Z`);
    if (Number.isNaN(timestamp))
        return null;
    return Math.floor(timestamp / DAY_MS);
}
function getMessageStats(messageDocuments) {
    return messageDocuments.reduce((stats, document) => {
        const messages = Array.isArray(document.messages) ? document.messages : [];
        stats.totalMessages += messages.length;
        for (const message of messages) {
            if (message.role === 'user') {
                stats.userMessages += 1;
            }
            if (message.role === 'assistant') {
                stats.assistantMessages += 1;
            }
        }
        return stats;
    }, {
        totalMessages: 0,
        userMessages: 0,
        assistantMessages: 0,
    });
}
function collectTokenActivityCounts(messageDocuments) {
    const tokenByTurn = new Map();
    messageDocuments.forEach((document, documentIndex) => {
        const messages = Array.isArray(document.messages) ? document.messages : [];
        const activityDate = parseDate(document.updated_at) || parseDate(document.created_at);
        if (!activityDate)
            return;
        const dateKey = toDateKey(activityDate);
        messages.forEach((message, messageIndex) => {
            const tokens = extractUsageMetadataTokenCount(message.usage_metadata);
            if (tokens <= 0)
                return;
            const turnKey = message.turn_id
                ? `${document.session_id || documentIndex}:${message.turn_id}`
                : `${document.session_id || documentIndex}:${messageIndex}`;
            const existing = tokenByTurn.get(turnKey);
            if (!existing || tokens > existing.tokens) {
                tokenByTurn.set(turnKey, { dateKey, tokens });
            }
        });
    });
    const counts = new Map();
    for (const { dateKey, tokens } of tokenByTurn.values()) {
        counts.set(dateKey, (counts.get(dateKey) || 0) + tokens);
    }
    return counts;
}
function calculateStreaks(activeDates, now) {
    const ordinals = Array.from(activeDates)
        .map(dateKeyToOrdinal)
        .filter((ordinal) => ordinal !== null)
        .sort((a, b) => a - b);
    if (ordinals.length === 0) {
        return { current: 0, longest: 0 };
    }
    let longest = 1;
    let currentRun = 1;
    for (let index = 1; index < ordinals.length; index += 1) {
        if (ordinals[index] === ordinals[index - 1] + 1) {
            currentRun += 1;
        }
        else if (ordinals[index] !== ordinals[index - 1]) {
            currentRun = 1;
        }
        longest = Math.max(longest, currentRun);
    }
    const ordinalSet = new Set(ordinals);
    const todayOrdinal = dateKeyToOrdinal(toDateKey(now));
    let current = 0;
    if (todayOrdinal !== null) {
        while (ordinalSet.has(todayOrdinal - current)) {
            current += 1;
        }
    }
    return { current, longest };
}
function buildActivityDays(activityCounts, now) {
    if (activityCounts.size === 0)
        return [];
    const end = toUtcDayStart(now);
    const start = addDays(end, -(ACTIVITY_WINDOW_DAYS - 1));
    return Array.from({ length: ACTIVITY_WINDOW_DAYS }, (_, index) => {
        const date = addDays(start, index);
        const dateKey = toDateKey(date);
        return {
            date: dateKey,
            count: activityCounts.get(dateKey) || 0,
        };
    });
}
function buildCapabilityUsage(messageDocuments) {
    const countsByTurn = new Map();
    messageDocuments.forEach((document, documentIndex) => {
        const messages = Array.isArray(document.messages) ? document.messages : [];
        messages.forEach((message, messageIndex) => {
            const turnKey = message.turn_id
                ? `${document.session_id || documentIndex}:${message.turn_id}`
                : `${document.session_id || documentIndex}:${messageIndex}`;
            const turnCounts = countsByTurn.get(turnKey) || new Map();
            for (const item of extractCapabilityUsage(message)) {
                const key = `${item.type}:${item.name}`;
                const existing = turnCounts.get(key);
                turnCounts.set(key, {
                    ...item,
                    count: Math.max(existing?.count || 0, item.count),
                });
            }
            if (turnCounts.size > 0) {
                countsByTurn.set(turnKey, turnCounts);
            }
        });
    });
    const counts = new Map();
    for (const turnCounts of countsByTurn.values()) {
        for (const item of turnCounts.values()) {
            const key = `${item.type}:${item.name}`;
            const existing = counts.get(key);
            counts.set(key, {
                ...item,
                count: (existing?.count || 0) + item.count,
            });
        }
    }
    const sortedCapabilities = Array.from(counts.values()).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
    return {
        topPlugins: sortedCapabilities.slice(0, 5),
        topSkills: sortedCapabilities.filter(item => item.type === 'skill').slice(0, 5),
        topTools: sortedCapabilities.filter(item => item.type !== 'skill').slice(0, 5),
        totalUses: Array.from(counts.values()).reduce((total, item) => total + item.count, 0),
        uniqueCount: counts.size,
    };
}
function getUsageTimestamp(message, document) {
    const metadata = message.usage_metadata;
    for (const value of [metadata?.completed_at, metadata?.updated_at, metadata?.started_at]) {
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
            return value;
        }
    }
    const documentDate = parseDate(document.updated_at) || parseDate(document.created_at);
    return documentDate?.getTime();
}
function buildSkillUsage(messageDocuments) {
    const facts = new Map();
    messageDocuments.forEach((document, documentIndex) => {
        const messages = Array.isArray(document.messages) ? document.messages : [];
        messages.forEach((message, messageIndex) => {
            const metadata = message.usage_metadata;
            if (!metadata)
                return;
            const usedAt = getUsageTimestamp(message, document);
            const rawInvocations = Array.isArray(metadata.skill_invocations)
                ? metadata.skill_invocations
                : [];
            let validInvocationCount = 0;
            rawInvocations.forEach(rawInvocation => {
                if (!rawInvocation || typeof rawInvocation !== 'object')
                    return;
                const invocationId = normalizeText(rawInvocation.invocation_id);
                const name = normalizeText(rawInvocation.skill_code);
                if (!invocationId || !name || rawInvocation.status !== 'succeeded')
                    return;
                validInvocationCount += 1;
                const usageRole = rawInvocation.usage_role === 'primary' || rawInvocation.usage_role === 'dependency'
                    ? rawInvocation.usage_role
                    : undefined;
                const dependencyOf = usageRole === 'dependency' ? normalizeText(rawInvocation.dependency_of) : '';
                const source = normalizeText(rawInvocation.skill_source);
                const existing = facts.get(invocationId);
                facts.set(invocationId, {
                    id: invocationId,
                    name,
                    usageRole: usageRole || existing?.usageRole,
                    dependencyOf: dependencyOf || existing?.dependencyOf,
                    source: source || existing?.source,
                    usedAt: Math.max(existing?.usedAt || 0, usedAt || 0) || undefined,
                });
            });
            if (validInvocationCount > 0)
                return;
            const turnKey = metadata.turn_id || message.turn_id || String(messageIndex);
            normalizeTextList(metadata.used_skill_codes).forEach(name => {
                const factId = `legacy:${document.session_id || documentIndex}:${turnKey}:${name}`;
                const existing = facts.get(factId);
                facts.set(factId, {
                    id: factId,
                    name,
                    usedAt: Math.max(existing?.usedAt || 0, usedAt || 0) || undefined,
                });
            });
        });
    });
    const records = new Map();
    facts.forEach(fact => {
        const existing = records.get(fact.name) || {
            name: fact.name,
            totalCount: 0,
            primaryCount: 0,
            dependencyCount: 0,
            unclassifiedCount: 0,
            dependencyOf: [],
            sources: [],
            dependencySet: new Set(),
            sourceSet: new Set(),
        };
        existing.totalCount += 1;
        if (fact.usageRole === 'primary') {
            existing.primaryCount += 1;
        }
        else if (fact.usageRole === 'dependency') {
            existing.dependencyCount += 1;
        }
        else {
            existing.unclassifiedCount += 1;
        }
        if (fact.dependencyOf)
            existing.dependencySet.add(fact.dependencyOf);
        if (fact.source)
            existing.sourceSet.add(fact.source);
        existing.lastUsedAt = Math.max(existing.lastUsedAt || 0, fact.usedAt || 0) || undefined;
        records.set(fact.name, existing);
    });
    return Array.from(records.values())
        .map(({ dependencySet, sourceSet, ...record }) => ({
        ...record,
        dependencyOf: Array.from(dependencySet).sort(),
        sources: Array.from(sourceSet).sort(),
    }))
        .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0) ||
        b.totalCount - a.totalCount ||
        a.name.localeCompare(b.name));
}
function extractCapabilityUsage(message) {
    const usageItems = [];
    const metadata = message.usage_metadata;
    const usedSkillCodes = normalizeTextList(metadata?.used_skill_codes);
    usedSkillCodes.forEach(name => {
        usageItems.push({ name, count: 1, type: 'skill' });
    });
    normalizeCapabilityItems(metadata?.tools, 'tool').forEach(item => {
        usageItems.push(item);
    });
    normalizeCapabilityItems(metadata?.mcp, 'mcp').forEach(item => {
        usageItems.push(item);
    });
    return usageItems;
}
function normalizeCapabilityItems(value, type) {
    if (!Array.isArray(value))
        return [];
    return value.flatMap(item => {
        if (typeof item === 'string') {
            const name = normalizeText(item);
            return name ? [{ name, count: 1, type }] : [];
        }
        if (!item || typeof item !== 'object' || Array.isArray(item))
            return [];
        const candidate = item;
        const server = normalizeText(candidate.server);
        const tool = normalizeText(candidate.tool);
        const name = normalizeText(candidate.name) || (server && tool ? `${server}.${tool}` : '');
        if (!name)
            return [];
        return [
            {
                name,
                count: getPositiveNumber(candidate.count) || 1,
                type,
            },
        ];
    });
}
function buildStats({ totalTokens, sessionCount, messageCount, skillUseCount, currentStreak, longestStreak, }) {
    const stats = [];
    if (totalTokens > 0) {
        stats.push({ key: 'totalTokens', label: 'Token 总消耗', value: formatCount(totalTokens) });
    }
    if (sessionCount > 0) {
        stats.push({ key: 'sessionCount', label: '会话总数', value: formatCount(sessionCount) });
    }
    if (messageCount > 0) {
        stats.push({ key: 'messageCount', label: '消息总数', value: formatCount(messageCount) });
    }
    if (skillUseCount > 0) {
        stats.push({
            key: 'skillUseCount',
            label: '技能和工具使用次数',
            value: formatCount(skillUseCount),
        });
    }
    if (currentStreak > 0) {
        stats.push({ key: 'currentStreak', label: '当前连续天数', value: `${currentStreak} 天` });
    }
    if (longestStreak > 0) {
        stats.push({ key: 'longestStreak', label: '最长连续天数', value: `${longestStreak} 天` });
    }
    return stats;
}
function buildInsights({ latestActiveDate, userMessageCount, assistantMessageCount, uniqueSkillCount, fileCount, memoryCount, }) {
    const insights = [];
    if (latestActiveDate) {
        insights.push({ key: 'latestActive', label: '最近活跃', value: latestActiveDate });
    }
    if (userMessageCount > 0) {
        insights.push({ key: 'userMessages', label: '用户消息', value: formatCount(userMessageCount) });
    }
    if (assistantMessageCount > 0) {
        insights.push({
            key: 'assistantMessages',
            label: '助手回复',
            value: formatCount(assistantMessageCount),
        });
    }
    if (uniqueSkillCount > 0) {
        insights.push({
            key: 'uniqueSkillCount',
            label: '已使用的技能和工具种类',
            value: formatCount(uniqueSkillCount),
        });
    }
    if (fileCount > 0) {
        insights.push({ key: 'fileCount', label: '文件记录', value: formatCount(fileCount) });
    }
    if (memoryCount > 0) {
        insights.push({ key: 'memoryCount', label: '记忆条目', value: formatCount(memoryCount) });
    }
    return insights;
}
function getLatestDateKey(activityCounts) {
    if (activityCounts.size === 0)
        return null;
    const dateKeys = Array.from(activityCounts.keys()).sort();
    return dateKeys[dateKeys.length - 1] || null;
}
function getTokenStats(activityCounts) {
    const values = Array.from(activityCounts.values());
    return {
        total: values.reduce((sum, value) => sum + value, 0),
    };
}
function extractUsageMetadataTokenCount(metadata) {
    if (!metadata)
        return 0;
    return extractTokenCountFromRecord(metadata.token_usage);
}
function normalizeTextList(value) {
    if (!Array.isArray(value))
        return [];
    return value.map(item => normalizeText(item)).filter(Boolean);
}
function extractTokenCountFromRecord(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return 0;
    const record = value;
    const totalTokens = getPositiveNumber(record.totalTokens) || getPositiveNumber(record.total_tokens);
    if (totalTokens > 0)
        return totalTokens;
    const promptTokens = getPositiveNumber(record.promptTokens) || getPositiveNumber(record.prompt_tokens);
    const completionTokens = getPositiveNumber(record.completionTokens) || getPositiveNumber(record.completion_tokens);
    return promptTokens + completionTokens;
}
function getPositiveNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}
function formatCount(value) {
    return new Intl.NumberFormat('zh-CN').format(value);
}
//# sourceMappingURL=localProfileStatisticsRules.js.map