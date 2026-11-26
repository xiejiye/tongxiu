"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CONTENT_TYPES_XML = exports.PACKAGE_REL_XML = exports.OFFICE_REL_XML = exports.DRAWING_XML = exports.WORD_XML = void 0;
exports.decodeDocumentXml = decodeDocumentXml;
exports.transformXmlElements = transformXmlElements;
exports.documentTextInfo = documentTextInfo;
exports.visitXml = visitXml;
exports.parseDocumentXml = parseDocumentXml;
exports.serializeDocumentXml = serializeDocumentXml;
exports.xmlRoot = xmlRoot;
exports.getXmlAttribute = getXmlAttribute;
exports.setXmlAttribute = setXmlAttribute;
exports.appendXmlChild = appendXmlChild;
exports.removeXmlChildren = removeXmlChildren;
exports.hasXmlChild = hasXmlChild;
const saxes_1 = require("saxes");
exports.WORD_XML = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
exports.DRAWING_XML = 'http://schemas.openxmlformats.org/drawingml/2006/main';
exports.OFFICE_REL_XML = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
exports.PACKAGE_REL_XML = 'http://schemas.openxmlformats.org/package/2006/relationships';
exports.CONTENT_TYPES_XML = 'http://schemas.openxmlformats.org/package/2006/content-types';
const STRICT_WORD_XML = 'http://purl.oclc.org/ooxml/wordprocessingml/main';
const STRICT_OFFICE_REL_XML = 'http://purl.oclc.org/ooxml/officeDocument/relationships';
const NAMESPACES = new Map([
    [STRICT_WORD_XML, exports.WORD_XML],
    ['http://purl.oclc.org/ooxml/drawingml/main', exports.DRAWING_XML],
    [STRICT_OFFICE_REL_XML, exports.OFFICE_REL_XML],
]);
const canonical = (uri = '') => NAMESPACES.get(uri) || uri;
function element(node, inherited) {
    const namespaces = new Map(inherited);
    for (const [name, value] of Object.entries(node.attributes || {})) {
        if (name === 'xmlns')
            namespaces.set('', value);
        else if (name.startsWith('xmlns:'))
            namespaces.set(name.slice(6), value);
    }
    const parts = (node.name || '').split(':');
    return {
        node,
        namespaces,
        local: parts.at(-1),
        uri: canonical(namespaces.get(parts.length > 1 ? parts[0] : '')),
    };
}
function parser() {
    const result = new saxes_1.SaxesParser({ xmlns: true });
    result.on('doctype', () => {
        throw new Error('Document XML declarations are unsupported');
    });
    return result;
}
function tagNode(tag) {
    return {
        type: 'element',
        name: tag.name,
        attributes: Object.fromEntries(Object.values(tag.attributes).map(attribute => [attribute.name, attribute.value])),
        elements: [],
    };
}
function decodeDocumentXml(bytes) {
    const le = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0x3c && bytes[1] === 0);
    const be = (bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] === 0x3c);
    const xml = new TextDecoder(le ? 'utf-16le' : be ? 'utf-16be' : 'utf-8', { fatal: true }).decode(bytes);
    return xml.replace(/^(\s*<\?xml\b[^?]*\bencoding\s*=\s*)(['"])[^'"]*\2/i, '$1"UTF-8"');
}
// Large body/styles parts are scanned and patched without retaining a DOM.
function transformXmlElements(xml, transform) {
    const sax = parser();
    const scopes = [new Map()];
    const output = [];
    let start = 0;
    let copied = 0;
    sax.on('opentagstart', () => {
        start = xml.lastIndexOf('<', sax.position - 1);
    });
    sax.on('opentag', tag => {
        if (scopes.length > 256)
            throw new Error('Document XML nesting is too deep');
        const entry = element(tagNode(tag), scopes.at(-1));
        if (transform(entry)) {
            output.push(xml.slice(copied, start), openingTag(entry.node, tag.isSelfClosing));
            copied = sax.position;
        }
        if (!tag.isSelfClosing)
            scopes.push(entry.namespaces);
    });
    sax.on('closetag', tag => {
        if (!tag.isSelfClosing)
            scopes.pop();
    });
    sax.write(xml).close();
    return copied ? output.join('') + xml.slice(copied) : xml;
}
function documentTextInfo(xml) {
    const sax = parser();
    const text = [];
    const targets = [];
    let wordNamespace = exports.WORD_XML;
    sax.on('opentag', tag => {
        if (targets.length > 256)
            throw new Error('Document XML nesting is too deep');
        if (!targets.length && canonical(tag.uri) === exports.WORD_XML)
            wordNamespace = tag.uri;
        targets.push(canonical(tag.uri) === exports.WORD_XML && ['t', 'delText'].includes(tag.local));
    });
    const capture = (value) => {
        if (targets.at(-1))
            text.push(value);
    };
    sax.on('text', capture);
    sax.on('cdata', capture);
    sax.on('closetag', () => {
        targets.pop();
    });
    sax.write(xml).close();
    return { text: text.join(''), wordNamespace };
}
function visitXml(document, visitor) {
    const walk = (node, namespaces, depth) => {
        if (depth > 256)
            throw new Error('Document XML nesting is too deep');
        const current = node.type === 'element' ? element(node, namespaces) : null;
        if (current)
            visitor(current);
        for (const child of node.elements || [])
            walk(child, current?.namespaces || namespaces, depth + 1);
    };
    walk(document, new Map(), 0);
}
// Only small package metadata (font table/relationships/content types) needs a tree.
function parseDocumentXml(xml) {
    const sax = parser();
    const document = { elements: [] };
    const stack = [document];
    let nodes = 0;
    const append = (node) => {
        if (++nodes > 32_000)
            throw new Error('Document font metadata has too many nodes');
        (stack.at(-1).elements ||= []).push(node);
    };
    sax.on('opentag', tag => {
        if (stack.length > 256)
            throw new Error('Document XML nesting is too deep');
        const node = tagNode(tag);
        append(node);
        stack.push(node);
    });
    sax.on('closetag', () => {
        stack.pop();
    });
    sax.on('text', text => append({ type: 'text', text }));
    sax.on('cdata', text => append({ type: 'cdata', text }));
    sax.on('comment', text => append({ type: 'comment', text }));
    sax.on('processinginstruction', value => append({ type: 'instruction', name: value.target, text: value.body }));
    sax.write(xml).close();
    return document;
}
function escape(value) {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/\r/g, '&#13;')
        .replace(/\n/g, '&#10;')
        .replace(/\t/g, '&#9;');
}
function openingTag(node, selfClosing) {
    return `<${node.name}${Object.entries(node.attributes || {})
        .map(([name, value]) => ` ${name}="${escape(value)}"`)
        .join('')}${selfClosing ? '/>' : '>'}`;
}
function serializeDocumentXml(document) {
    if (document.type === 'text')
        return (document.text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (document.type === 'cdata')
        return `<![CDATA[${document.text}]]>`;
    if (document.type === 'comment')
        return `<!--${document.text}-->`;
    if (document.type === 'instruction')
        return `<?${document.name} ${document.text}?>`;
    const children = (document.elements || []).map(serializeDocumentXml).join('');
    return document.type === 'element'
        ? openingTag(document, !document.elements?.length) +
            (document.elements?.length ? children + `</${document.name}>` : '')
        : children;
}
function xmlRoot(document, uri, local) {
    const root = document.elements?.find(node => node.type === 'element');
    if (!root)
        throw new Error(`Missing document XML root: ${local}`);
    const entry = element(root, new Map());
    if (entry.uri !== uri || entry.local !== local)
        throw new Error(`Invalid document XML root: ${local}`);
    return entry;
}
function getXmlAttribute(entry, local, uri = '') {
    for (const [name, value] of Object.entries(entry.node.attributes || {})) {
        const parts = name.split(':');
        if (parts.at(-1) === local &&
            canonical(parts.length > 1 ? entry.namespaces.get(parts[0]) : '') === uri)
            return value;
    }
    return undefined;
}
function setXmlAttribute(entry, local, value, uri = '') {
    const attributes = (entry.node.attributes ||= {});
    let existing;
    for (const name of Object.keys(attributes)) {
        const parts = name.split(':');
        if (parts.at(-1) === local &&
            canonical(parts.length > 1 ? entry.namespaces.get(parts[0]) : '') === uri) {
            existing = name;
            if (value === undefined)
                delete attributes[name];
        }
    }
    if (value === undefined)
        return;
    if (existing) {
        attributes[existing] = value;
        return;
    }
    if (!uri) {
        attributes[local] = value;
        return;
    }
    let prefix = [...entry.namespaces].find(([name, ns]) => name && canonical(ns) === uri)?.[0];
    if (!prefix) {
        prefix = 'rp';
        while (entry.namespaces.has(prefix))
            prefix += 'x';
        const actual = uri === exports.OFFICE_REL_XML && [...entry.namespaces.values()].includes(STRICT_WORD_XML)
            ? STRICT_OFFICE_REL_XML
            : uri;
        attributes[`xmlns:${prefix}`] = actual;
        entry.namespaces.set(prefix, actual);
    }
    attributes[`${prefix}:${local}`] = value;
}
function appendXmlChild(parent, local) {
    const name = parent.node.name.includes(':')
        ? `${parent.node.name.split(':')[0]}:${local}`
        : local;
    const node = { type: 'element', name, attributes: {}, elements: [] };
    (parent.node.elements ||= []).push(node);
    return element(node, parent.namespaces);
}
function removeXmlChildren(parent, local, attribute, value, attributeUri = '') {
    parent.node.elements = parent.node.elements?.filter(node => {
        if (node.type !== 'element')
            return true;
        const child = element(node, parent.namespaces);
        return (child.uri !== parent.uri ||
            child.local !== local ||
            getXmlAttribute(child, attribute, attributeUri) !== value);
    });
}
function hasXmlChild(parent, local, attribute, value) {
    return (parent.node.elements?.some(node => {
        if (node.type !== 'element')
            return false;
        const child = element(node, parent.namespaces);
        const actual = getXmlAttribute(child, attribute);
        return (child.uri === parent.uri &&
            child.local === local &&
            (attribute === 'Type' ? actual?.replace(STRICT_OFFICE_REL_XML, exports.OFFICE_REL_XML) : actual) ===
                value);
    }) || false);
}
//# sourceMappingURL=documentPreviewXml.js.map