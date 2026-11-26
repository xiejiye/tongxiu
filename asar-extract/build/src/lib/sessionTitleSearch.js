"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeSessionTitleSearchQuery = normalizeSessionTitleSearchQuery;
exports.splitSessionTitleSearchTerms = splitSessionTitleSearchTerms;
exports.matchesSessionTitleSearch = matchesSessionTitleSearch;
exports.buildSessionTitleSearchRegex = buildSessionTitleSearchRegex;
const SESSION_TITLE_SEPARATOR_PATTERN = /[\/_\-—–.,，。:：;；|｜()[\]{}<>《》【】「」『』“”‘’`~!！?？@#$%^&*+=、\\]+/g;
function toAsciiLowerCase(value) {
    return value.replace(/[A-Z]/g, character => character.toLowerCase());
}
function normalizeSessionTitleSearchQuery(value) {
    return toAsciiLowerCase(String(value || '').normalize('NFKC'))
        .replace(SESSION_TITLE_SEPARATOR_PATTERN, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
function splitSessionTitleSearchTerms(value) {
    const normalized = normalizeSessionTitleSearchQuery(value);
    return normalized ? normalized.split(' ') : [];
}
function matchesSessionTitleSearch(title, query) {
    const terms = splitSessionTitleSearchTerms(query);
    if (terms.length === 0)
        return true;
    // SQLite LIKE only folds ASCII case by default. Keep the candidate-side
    // behavior identical across renderer, NeDB and SQLite.
    const normalizedTitle = toAsciiLowerCase(String(title || ''));
    return terms.every(term => normalizedTitle.includes(term));
}
function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function escapeAsciiCaseInsensitiveRegExp(value) {
    return [...value]
        .map(character => /[a-z]/.test(character)
        ? `[${character}${character.toUpperCase()}]`
        : escapeRegExp(character))
        .join('');
}
function buildSessionTitleSearchRegex(query) {
    const terms = splitSessionTitleSearchTerms(query);
    if (terms.length === 0)
        return null;
    const lookaheads = terms
        .map(term => `(?=[\\s\\S]*${escapeAsciiCaseInsensitiveRegExp(term)})`)
        .join('');
    return new RegExp(`^${lookaheads}`);
}
//# sourceMappingURL=sessionTitleSearch.js.map