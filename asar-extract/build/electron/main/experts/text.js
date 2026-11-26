"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cleanLine = cleanLine;
exports.cleanPrompt = cleanPrompt;
exports.unique = unique;
exports.cleanStringList = cleanStringList;
exports.shortReason = shortReason;
exports.asRecord = asRecord;
exports.parseJsonObject = parseJsonObject;
exports.isModelErrorText = isModelErrorText;
function cleanLine(value, maxLen = 120) {
    if (typeof value !== 'string')
        return '';
    return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}
function cleanPrompt(value) {
    return cleanLine(value, 800);
}
function unique(items) {
    const seen = new Set();
    const result = [];
    for (const item of items) {
        const value = cleanLine(item, 80);
        if (!value || seen.has(value))
            continue;
        result.push(value);
        seen.add(value);
    }
    return result;
}
function cleanStringList(value, maxItems = 6, maxLen = 160) {
    const values = Array.isArray(value)
        ? value
        : typeof value === 'string'
            ? value.split(/\n|[；;]/)
            : [];
    return unique(values.map(item => cleanLine(item, maxLen))).slice(0, maxItems);
}
function shortReason(error) {
    const message = error instanceof Error ? error.message : String(error);
    return cleanLine(message || '未知错误', 140);
}
function asRecord(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return null;
    }
    return value;
}
function parseJsonObject(text) {
    const attempts = [text.trim()];
    const fencePattern = /```(?:json)?\s*([\s\S]*?)```/gi;
    let match;
    while ((match = fencePattern.exec(text))) {
        attempts.push(match[1].trim());
    }
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
        attempts.push(text.slice(firstBrace, lastBrace + 1));
    }
    for (const attempt of attempts) {
        if (!attempt)
            continue;
        try {
            const parsed = JSON.parse(attempt);
            const record = asRecord(parsed);
            if (record)
                return record;
        }
        catch {
            // Try the next likely JSON slice.
        }
    }
    throw new Error('模型没有返回可解析的 JSON');
}
function isModelErrorText(text) {
    return text.includes('LLM call failed') || /^Error:\s+\S+ call failed/i.test(text);
}
//# sourceMappingURL=text.js.map