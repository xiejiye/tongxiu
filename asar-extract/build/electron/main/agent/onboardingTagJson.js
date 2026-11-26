"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseOnboardingTagObject = parseOnboardingTagObject;
/** Extract complete JSON objects, without joining separate objects or executing model output. */
function parseOnboardingTagObject(raw) {
    const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').slice(0, 32_000);
    const candidates = [];
    let start = -1;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (start < 0) {
            if (char === '{') {
                start = i;
                depth = 1;
                quoted = false;
                escaped = false;
            }
            continue;
        }
        if (quoted) {
            if (escaped)
                escaped = false;
            else if (char === '\\')
                escaped = true;
            else if (char === '"')
                quoted = false;
        }
        else if (char === '"')
            quoted = true;
        else if (char === '{')
            depth++;
        else if (char === '}' && --depth === 0) {
            candidates.push(text.slice(start, i + 1));
            start = -1;
        }
    }
    const keys = [
        'profession',
        'industries',
        'tasks',
        'docStyle',
        'preferredName',
        'mbti',
        'jargon',
        'tools',
        'additionalContext',
        'language',
        'timezone',
        'responseStyle',
        'personalPreferences',
        'industryInsights',
    ];
    for (const candidate of candidates.reverse()) {
        try {
            const value = JSON.parse(candidate);
            if (value &&
                !Array.isArray(value) &&
                keys.some(key => Object.prototype.hasOwnProperty.call(value, key)))
                return value;
        }
        catch {
            /* Try another complete object; malformed output gets one model repair attempt. */
        }
    }
    return null;
}
//# sourceMappingURL=onboardingTagJson.js.map