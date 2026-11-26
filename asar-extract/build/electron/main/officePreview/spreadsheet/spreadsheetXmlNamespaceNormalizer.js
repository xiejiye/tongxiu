"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DRAWING_NAMESPACE_URIS = exports.PACKAGE_RELATIONSHIP_NAMESPACE_URIS = exports.SPREADSHEET_ML_NAMESPACE_URIS = void 0;
exports.decodeXmlAttribute = decodeXmlAttribute;
exports.readXmlAttribute = readXmlAttribute;
exports.normalizeSpreadsheetMlNamespaceText = normalizeSpreadsheetMlNamespaceText;
exports.normalizeSpreadsheetMlNamespacePrefix = normalizeSpreadsheetMlNamespacePrefix;
exports.normalizeSpreadsheetMlNamespaceStream = normalizeSpreadsheetMlNamespaceStream;
const stream_1 = require("stream");
const string_decoder_1 = require("string_decoder");
exports.SPREADSHEET_ML_NAMESPACE_URIS = new Set([
    'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
    'http://purl.oclc.org/ooxml/spreadsheetml/main',
]);
exports.PACKAGE_RELATIONSHIP_NAMESPACE_URIS = new Set([
    'http://schemas.openxmlformats.org/package/2006/relationships',
    'http://purl.oclc.org/ooxml/package/relationships',
]);
const RELATIONSHIP_ATTRIBUTE_URIS = new Set([
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    'http://purl.oclc.org/ooxml/officeDocument/relationships',
]);
exports.DRAWING_NAMESPACE_URIS = new Set([
    ...exports.SPREADSHEET_ML_NAMESPACE_URIS,
    'http://schemas.openxmlformats.org/drawingml/2006/main',
    'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing',
    'http://schemas.openxmlformats.org/drawingml/2006/chart',
    'http://purl.oclc.org/ooxml/drawingml/main',
    'http://purl.oclc.org/ooxml/drawingml/spreadsheetDrawing',
    'http://purl.oclc.org/ooxml/drawingml/chart',
]);
const MAX_PENDING_MARKUP_CHARS = 1024 * 1024;
const XML_NAME = `[^\\s:/<>"'=]+`;
const QUALIFIED_XML_NAME = `${XML_NAME}(?::${XML_NAME})?`;
const START_TAG_NAME = new RegExp(`^<\\s*(${QUALIFIED_XML_NAME})`, 'u');
const END_TAG_NAME = new RegExp(`^<\\/\\s*(${QUALIFIED_XML_NAME})`, 'u');
function decodeXmlAttribute(value) {
    return value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (reference, hex, decimal, named) => {
        if (named)
            return ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[named] ??
                reference);
        const point = Number.parseInt(hex || decimal, hex ? 16 : 10);
        return point === 9 ||
            point === 10 ||
            point === 13 ||
            (point >= 32 && point <= 0xd7ff) ||
            (point >= 0xe000 && point <= 0xfffd) ||
            (point >= 0x10000 && point <= 0x10ffff)
            ? String.fromCodePoint(point)
            : reference;
    });
}
function parseAttributes(markup) {
    const declarations = [];
    let index = 1;
    const skipWhitespace = () => {
        while (/\s/u.test(markup[index] || ''))
            index += 1;
    };
    skipWhitespace();
    while (index < markup.length && !/[\s/>]/u.test(markup[index]))
        index += 1;
    while (index < markup.length) {
        skipWhitespace();
        if (markup[index] === '>' || markup.startsWith('/>', index))
            break;
        const nameStart = index;
        while (index < markup.length && !/[\s=/>]/u.test(markup[index]))
            index += 1;
        const attributeName = markup.slice(nameStart, index);
        skipWhitespace();
        if (markup[index] !== '=') {
            while (index < markup.length && !/[\s>]/u.test(markup[index]))
                index += 1;
            continue;
        }
        index += 1;
        skipWhitespace();
        const quote = markup[index];
        if (quote !== '"' && quote !== "'") {
            while (index < markup.length && !/[\s>]/u.test(markup[index]))
                index += 1;
            continue;
        }
        const valueStart = (index += 1);
        const valueEnd = markup.indexOf(quote, valueStart);
        if (valueEnd < 0)
            break;
        const rawValue = markup.slice(valueStart, valueEnd);
        const value = /[&\t\r\n]/.test(rawValue)
            ? decodeXmlAttribute(rawValue.replace(/\r\n/g, '\n').replace(/[\t\r\n]/g, ' '))
            : rawValue;
        declarations.push({
            name: attributeName,
            // XML attribute normalization precedes entity decoding: literal whitespace
            // becomes spaces, while references such as &#9; retain their character.
            value,
            start: nameStart,
            end: nameStart + attributeName.length,
            fullEnd: valueEnd + 1,
            canonical: markup[nameStart + attributeName.length] === '=' &&
                markup[nameStart + attributeName.length + 1] === '"' &&
                quote === '"' &&
                !/[&'<>\t\r\n]/.test(rawValue),
        });
        index = valueEnd + 1;
    }
    return declarations;
}
function readXmlAttribute(xml, name) {
    const tag = xml.trimStart().startsWith('<') ? xml : '<entry ' + xml + '/>';
    return parseAttributes(tag).find(attribute => attribute.name === name)?.value;
}
function escapeXmlAttribute(value) {
    return value
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\r/g, '&#13;')
        .replace(/\n/g, '&#10;')
        .replace(/\t/g, '&#9;');
}
function replaceMatchedName(markup, match, replacement) {
    const name = match[1];
    if (name === replacement)
        return markup;
    const nameOffset = match[0].lastIndexOf(name);
    return `${markup.slice(0, nameOffset)}${replacement}${markup.slice(nameOffset + name.length)}`;
}
function findQuotedMarkupEnd(markup) {
    let quote = '';
    let internalSubsetDepth = 0;
    for (let index = 1; index < markup.length; index += 1) {
        const character = markup[index];
        if (quote) {
            if (character === quote)
                quote = '';
            continue;
        }
        if (character === '"' || character === "'") {
            quote = character;
            continue;
        }
        if (markup.startsWith('<!DOCTYPE', 0)) {
            if (character === '[')
                internalSubsetDepth += 1;
            if (character === ']')
                internalSubsetDepth = Math.max(0, internalSubsetDepth - 1);
        }
        if (character === '>' && internalSubsetDepth === 0)
            return index + 1;
    }
    return -1;
}
function findMarkupEnd(markup) {
    if (markup.startsWith('<!--')) {
        const index = markup.indexOf('-->');
        return index < 0 ? -1 : index + 3;
    }
    if (markup.startsWith('<![CDATA[')) {
        const index = markup.indexOf(']]>');
        return index < 0 ? -1 : index + 3;
    }
    if (markup.startsWith('<?')) {
        const index = markup.indexOf('?>');
        return index < 0 ? -1 : index + 2;
    }
    return findQuotedMarkupEnd(markup);
}
class SpreadsheetMlNamespaceNormalizer {
    options;
    namespaceScopes = [new Map()];
    outputDefaults = [undefined];
    pending = '';
    namespaceAwareDocument;
    constructor(options = {}) {
        this.options = options;
    }
    normalizeName(name, namespaces) {
        const separator = name.indexOf(':');
        const prefix = separator < 0 ? '' : name.slice(0, separator);
        const localName = separator < 0 ? name : name.slice(separator + 1);
        const uri = namespaces.get(prefix);
        const accepted = this.options.namespaceUris || exports.SPREADSHEET_ML_NAMESPACE_URIS;
        if (accepted.has(uri || ''))
            return localName;
        if (this.options.maskForeignNamespaceElements &&
            (namespaces.has(prefix) || this.namespaceAwareDocument)) {
            return `__foreign_namespace__${localName}`;
        }
        return name;
    }
    normalizeMarkup(markup) {
        // Regex consumers must never interpret markup inside comments/CDATA as real elements.
        if (markup.startsWith('<!--'))
            return '';
        if (markup.startsWith('<?'))
            return /^<\?xml\s/.test(markup) ? markup : '';
        if (markup.startsWith('<![CDATA[')) {
            const text = markup
                .slice(9, -3)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
            if (this.options.onToken)
                this.options.onToken({ kind: 'text', text });
            return text;
        }
        if (markup.startsWith('<!'))
            throw new Error('Spreadsheet XML declarations are unsupported');
        const endTag = markup[1] === '/' ? markup.match(END_TAG_NAME) : null;
        if (endTag) {
            const namespaces = this.namespaceScopes.at(-1);
            const normalizedName = this.normalizeName(endTag[1], namespaces);
            if (this.namespaceScopes.length > 1)
                this.namespaceScopes.pop();
            if (this.outputDefaults.length > 1)
                this.outputDefaults.pop();
            this.options.onToken?.({ kind: 'close', name: normalizedName });
            return replaceMatchedName(markup, endTag, normalizedName);
        }
        const startTag = markup.match(START_TAG_NAME);
        if (!startTag)
            return markup;
        const attributes = parseAttributes(markup);
        let namespaces = this.namespaceScopes.at(-1);
        const declarations = attributes.filter(a => a.name === 'xmlns' || a.name.startsWith('xmlns:'));
        if (declarations.length) {
            namespaces = new Map(namespaces);
            for (const a of declarations) {
                namespaces.set(a.name === 'xmlns' ? '' : a.name.slice(6), a.value);
            }
            this.namespaceAwareDocument = true;
        }
        const normalizedName = this.normalizeName(startTag[1], namespaces);
        let outputDefault = declarations.find(a => a.name === 'xmlns')?.value ?? this.outputDefaults.at(-1);
        if (!/\/\s*>$/.test(markup))
            this.namespaceScopes.push(namespaces);
        // Attributes have no default namespace. Canonicalize only relationship attributes;
        // mask foreign qualified attributes so r:id bound to a foreign URI cannot be consumed.
        let relationshipAttribute = false;
        const edits = [];
        const attributeNames = new Set();
        const tokenAttributes = this.options.onToken
            ? Object.create(null)
            : undefined;
        for (const a of attributes) {
            let name = a.name;
            let value = a.value;
            if (normalizedName === 'Relationship' && name === 'Type') {
                value = value.replace('http://purl.oclc.org/ooxml/officeDocument/relationships/', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/');
            }
            const colon = name.indexOf(':');
            if (colon >= 0 && !name.startsWith('xmlns:') && !name.startsWith('xml:')) {
                const uri = namespaces.get(name.slice(0, colon)) || '';
                const local = name.slice(colon + 1);
                const isRelationship = RELATIONSHIP_ATTRIBUTE_URIS.has(uri);
                relationshipAttribute ||= isRelationship;
                name = isRelationship
                    ? 'r:' + local
                    : name.startsWith('r:')
                        ? '__foreign_attribute__' + local
                        : name;
            }
            if (attributeNames.has(name))
                throw new Error('Duplicate normalized XML attribute');
            attributeNames.add(name);
            if (tokenAttributes)
                tokenAttributes[name] = value;
            // Canonical quoting also protects legacy tag consumers from literal > or opposite quotes.
            if (!name.startsWith('xmlns') && !(a.canonical && name === a.name && value === a.value))
                edits.push({
                    start: a.start,
                    end: a.fullEnd,
                    value: name + '="' + escapeXmlAttribute(value) + '"',
                });
        }
        // Keep the transient XML namespace-correct and normalization idempotent.
        const originalName = startTag[1];
        const colon = originalName.indexOf(':');
        const uri = namespaces.get(colon < 0 ? '' : originalName.slice(0, colon));
        if (uri &&
            uri !== outputDefault &&
            normalizedName === (colon < 0 ? originalName : originalName.slice(colon + 1))) {
            const declaration = declarations.find(a => a.name === 'xmlns');
            if (declaration)
                edits.push({ start: declaration.start, end: declaration.fullEnd, value: '' });
            markup = markup.replace(/(\/?>)$/, ` xmlns="${uri}"$1`);
            outputDefault = uri;
        }
        if (!/\/\s*>$/.test(markup))
            this.outputDefaults.push(outputDefault);
        if (relationshipAttribute &&
            namespaces.get('r') !== 'http://schemas.openxmlformats.org/officeDocument/2006/relationships') {
            const declaration = declarations.find(a => a.name === 'xmlns:r');
            if (declaration)
                edits.push({ start: declaration.start, end: declaration.fullEnd, value: '' });
            markup = markup.replace(/(\/?>)$/, ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"$1');
        }
        for (const edit of edits.sort((a, b) => b.start - a.start)) {
            markup = markup.slice(0, edit.start) + edit.value + markup.slice(edit.end);
        }
        if (this.options.onToken && tokenAttributes) {
            const selfClosing = /\/\s*>$/.test(markup);
            this.options.onToken({
                kind: 'open',
                name: normalizedName,
                attributes: tokenAttributes,
                selfClosing,
            });
            if (selfClosing)
                this.options.onToken({ kind: 'close', name: normalizedName });
        }
        return replaceMatchedName(markup, startTag, normalizedName);
    }
    write(chunk, final) {
        this.pending += chunk;
        let output = '';
        while (this.pending) {
            const markupStart = this.pending.indexOf('<');
            if (markupStart < 0) {
                this.options.onToken?.({ kind: 'text', text: this.pending });
                output += this.pending;
                this.pending = '';
                break;
            }
            if (markupStart)
                this.options.onToken?.({ kind: 'text', text: this.pending.slice(0, markupStart) });
            output += this.pending.slice(0, markupStart);
            this.pending = this.pending.slice(markupStart);
            const markupEnd = findMarkupEnd(this.pending);
            if (markupEnd < 0) {
                if (final)
                    throw new Error('Spreadsheet XML contains incomplete markup');
                if (this.pending.length > MAX_PENDING_MARKUP_CHARS) {
                    throw new Error('Spreadsheet XML markup exceeds the normalization limit');
                }
                break;
            }
            if (markupEnd > MAX_PENDING_MARKUP_CHARS)
                throw new Error('Spreadsheet XML markup exceeds the normalization limit');
            const normalizedMarkup = this.normalizeMarkup(this.pending.slice(0, markupEnd));
            output += normalizedMarkup;
            this.pending = this.pending.slice(markupEnd);
        }
        return output;
    }
}
class SpreadsheetMlNamespaceNormalizingStream extends stream_1.Transform {
    decoder = new string_decoder_1.StringDecoder('utf8');
    normalizer;
    constructor(options = {}) {
        super();
        this.normalizer = new SpreadsheetMlNamespaceNormalizer(options);
    }
    _transform(chunk, _encoding, callback) {
        try {
            const output = this.normalizer.write(typeof chunk === 'string' ? chunk : this.decoder.write(chunk), false);
            if (output)
                this.push(output);
            callback();
        }
        catch (error) {
            callback(error);
        }
    }
    _flush(callback) {
        try {
            const output = this.normalizer.write(this.decoder.end(), true);
            if (output)
                this.push(output);
            callback();
        }
        catch (error) {
            callback(error);
        }
    }
}
function normalizeSpreadsheetMlNamespaceText(xml, options = {}) {
    return new SpreadsheetMlNamespaceNormalizer(options).write(xml, true);
}
function normalizeSpreadsheetMlNamespacePrefix(xml, options = {}) {
    return new SpreadsheetMlNamespaceNormalizer(options).write(xml, false);
}
function normalizeSpreadsheetMlNamespaceStream(stream, options = {}) {
    const normalized = new SpreadsheetMlNamespaceNormalizingStream(options);
    const onError = (error) => normalized.destroy(error);
    stream.once('error', onError);
    normalized.once('close', () => {
        stream.removeListener('error', onError);
        stream.destroy();
    });
    return stream.pipe(normalized);
}
//# sourceMappingURL=spreadsheetXmlNamespaceNormalizer.js.map