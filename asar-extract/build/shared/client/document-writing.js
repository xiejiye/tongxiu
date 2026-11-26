"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isDocumentWritingBrief = isDocumentWritingBrief;
exports.isDocumentWritingQuestions = isDocumentWritingQuestions;
exports.isDocumentWritingContext = isDocumentWritingContext;
const text = (value, limit) => typeof value === 'string' && value.length <= limit;
const textList = (value, count, limit) => Array.isArray(value) && value.length <= count && value.every(item => text(item, limit));
function isDocumentWritingBrief(value) {
    if (!value || typeof value !== 'object')
        return false;
    const brief = value;
    return ([brief.purpose, brief.audience, brief.documentType, brief.length].every(item => text(item, 500)) &&
        textList(brief.outline, 12, 240) &&
        textList(brief.assumptions, 6, 500));
}
function isDocumentWritingQuestions(value) {
    return (Array.isArray(value) &&
        value.length <= 5 &&
        value.every(question => question &&
            text(question.id, 60) &&
            /^[a-z][a-z0-9_-]*$/.test(question.id) &&
            text(question.question, 500) &&
            Boolean(question.question.trim()) &&
            textList(question.options, 4, 240) &&
            question.options.length >= 2 &&
            question.options.every((option) => Boolean(option.trim()))) &&
        new Set(value.map(question => question.id)).size === value.length);
}
function isDocumentWritingContext(value) {
    if (!value || typeof value !== 'object')
        return false;
    const context = value;
    return (isDocumentWritingBrief(context.brief) &&
        isDocumentWritingQuestions(context.questions) &&
        typeof context.useDefaults === 'boolean' &&
        Array.isArray(context.answers) &&
        context.answers.length <= context.questions.length &&
        context.answers.every(answer => answer &&
            context.questions.some(question => question.id === answer.questionId) &&
            text(answer.value, 2000)) &&
        new Set(context.answers.map(answer => answer.questionId)).size === context.answers.length);
}
//# sourceMappingURL=document-writing.js.map