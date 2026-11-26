"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractActionHints = extractActionHints;
exports.stripPartialActionHint = stripPartialActionHint;
exports.hasPartialActionHint = hasPartialActionHint;
const TAB_ALIASES = {
    onboarding: 'onboarding',
    'browser-tools': 'browser-tools',
    'data-source-connections': 'data-source-connections',
    'data-source': 'data-source-connections',
    'data-sources': 'data-source-connections',
    data_source: 'data-source-connections',
    data_sources: 'data-source-connections',
    data_source_connections: 'data-source-connections',
};
const ACTION_HINT_RE = /[“"']?```action_hint[ \t]*(?:\r?\n)?([\s\S]*?)[ \t\r\n]*```[”"']?/g;
const XML_ACTION_HINT_RE = /<action_hint>\s*([\s\S]*?)\s*<\/action_hint>/g;
const PARTIAL_HINT_RE = /(?:[“"']?```action_hint(?:[\s{]|$)|<action_hint>)[\s\S]*$/;
const RAW_ACTION_HINT_RE = /(^|\n)\s*(\{\s*"action"\s*:\s*"open_settings"[\s\S]*?\})\s*$/;
function normalizeActionHint(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return null;
    }
    const obj = value;
    const params = obj.params;
    const tab = typeof params?.tab === 'string' ? TAB_ALIASES[params.tab] : undefined;
    if (obj.action === 'open_settings' &&
        tab &&
        typeof obj.display_text === 'string' &&
        obj.display_text.trim()) {
        return {
            action: obj.action,
            params: { tab },
            display_text: obj.display_text,
        };
    }
    return null;
}
function extractActionHints(text) {
    const hints = [];
    let cleaned = text.replace(ACTION_HINT_RE, (_, jsonStr) => {
        try {
            const hint = normalizeActionHint(JSON.parse(jsonStr.trim()));
            if (hint && hints.length === 0) {
                hints.push(hint);
            }
        }
        catch { }
        return '';
    });
    if (hints.length === 0) {
        cleaned = cleaned.replace(XML_ACTION_HINT_RE, (_, jsonStr) => {
            try {
                const hint = normalizeActionHint(JSON.parse(jsonStr));
                if (hint && hints.length === 0) {
                    hints.push(hint);
                }
            }
            catch { }
            return '';
        });
    }
    if (hints.length === 0) {
        cleaned = cleaned.replace(RAW_ACTION_HINT_RE, (match, prefix, jsonStr) => {
            try {
                const hint = normalizeActionHint(JSON.parse(jsonStr));
                if (hint) {
                    hints.push(hint);
                    return prefix || '';
                }
            }
            catch { }
            return match;
        });
    }
    return { cleaned, hints };
}
function stripPartialActionHint(text) {
    return text.replace(PARTIAL_HINT_RE, '');
}
function hasPartialActionHint(text) {
    return PARTIAL_HINT_RE.test(text);
}
//# sourceMappingURL=actionHint.js.map